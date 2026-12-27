import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {Desk,cases,steps,rule,instruction} from './engine.mjs';
import {CoreBridge} from './bridge.mjs';
import {config,complete} from './gateway.mjs';
export const modes={
 A:{name:'AgentProg 适配基线',pc:false,sync:false,check:false,route:false},
 B:{name:'本地流程推进',pc:true,sync:false,check:false,route:false},
 C:{name:'加入状态同步',pc:true,sync:true,check:false,route:false},
 D:{name:'加入提交核对',pc:true,sync:true,check:true,route:false},
 E:{name:'混合执行',pc:true,sync:true,check:true,route:true},
 R:{name:'纯关键词规则',pc:true,sync:true,check:true,route:true}
};
export const storage=path.resolve(import.meta.dirname,'../.runtime/lab');
export function options(body){
 const {left='A',right='E',count=1,driver='offline',fault='none',schedule='parallel',pace=550}=body;
 if(![left,right].every(c=>typeof c==='string'&&Object.hasOwn(modes,c))||left===right||
    !['offline','live'].includes(driver)||!['none','editor','commit'].includes(fault)||
    !['parallel','left','right'].includes(schedule)||![0,250,550,1050].includes(pace)||
    ![1,3,6,9].includes(count)||count>cases.length)throw Error('实验参数错误，请重新选择两组不同策略。');
 const api=config();
 if(driver==='live'&&!api.ready)throw Error(api.reason);
 const need=code=>(code==='R'?0:code==='E'?1:code==='A'?10:5)*count+(fault==='commit'&&['A','B','C'].includes(code)?(code==='A'?2:1):0);
 const budget=driver==='live'?need(left)+need(right):0;
 if(budget>100)throw Error('本轮超过 100 次的请求上限，请减少样本数。');
 if(driver==='live'&&(body.approve!==budget||body.model!==api.model))throw Error('请核对模型与请求次数后再确认。');
 return {left,right,count,driver,fault,schedule,pace,budget,model:driver==='live'?api.model:null};
}
function lane(code){
 return {code,status:'waiting',index:0,pc:0,done:0,snap:'',phase:'等待执行',events:[],records:[],
  metrics:{actions:0,actionDecisions:0,controlDecisions:0,localActions:0,localControls:0,
    calls:0,input:0,output:0,usageKnown:true,elapsed:0,modelMs:0,recovered:0,correct:0,duplicates:0,steps:0}};
}
export class Trial{
 constructor(opts,browser){
  this.browser=browser;this.opts=opts;this.items=cases.slice(0,opts.count);
  this.s={id:randomUUID(),startedAt:new Date().toISOString(),opts,lanes:[lane(opts.left),lane(opts.right)],status:'launching',wall:0};
  this.dir=path.join(storage,this.s.id);this.controller=new AbortController();this.signal=this.controller.signal;
  this.frames=[];this.tick=0;this.active=false;this.paused=false;this.credits=[0,0];this.waiting=[false,false];
 }
 snapshot(){return {...this.s,paused:this.paused,canStep:this.paused&&this.waiting.some(Boolean)&&this.s.lanes.every((l,i)=>l.status!=='running'||this.waiting[i]),frameCount:this.frames.length}}
 saveFrame(){
  const t=Date.now()-this.startTime;this.s.wall=t;
  this.frames.push({at:t,lanes:this.s.lanes.map(({events,...l})=>({...structuredClone(l),n:events.length}))});
 }
 pause(){this.paused=true;this.credits=[0,0]}
 resume(){this.paused=false;this.credits=[0,0]}
 step(){this.paused=true;this.credits=[1,1]}
 stop(){this.controller.abort();this.resume()}
 async run(single=false){
  this.startTime=Date.now();this.active=true;
  try{
   await fs.mkdir(this.dir,{recursive:true});
   if(single)this.step();
   this.s.status='running';
   if(this.opts.schedule==='parallel')await Promise.all([this.arm(0),this.arm(1)]);
   else {const first=this.opts.schedule==='left'?0:1;await this.arm(first);await this.arm(1-first)}
   this.s.status=this.signal.aborted?'stopped':this.s.lanes.some(l=>l.status==='error')?'error':'finished';
  }catch(e){this.s.status='error';this.s.error=e.message}
  finally{
   this.resume();this.s.endAt=new Date().toISOString();this.saveFrame();
   try{
    await fs.writeFile(path.join(this.dir,'report.tmp'),JSON.stringify({...this.s,frames:this.frames,items:this.items}));
    await fs.rename(path.join(this.dir,'report.tmp'),path.join(this.dir,'report.json'));
   }catch{this.s.error='实验已结束，但无法保存本地记录。'}
   this.active=false;
  }
 }
 async arm(i){
  const {signal,opts,items,s}=this,l=s.lanes[i],m=l.metrics,mode=modes[l.code],desk=new Desk(this.browser,items);
  const real=opts.driver==='live',who=real?'模型':'规则';
  let t0,armed=true,elapsed=0,lastPace=0,stepStart=0;
  const begin=()=>{t0=performance.now()};
  const end=()=>{if(t0!=null){elapsed+=performance.now()-t0;t0=null;m.elapsed=Math.round(elapsed)}};
  const event=(kind,text,extra={})=>{l.phase=text;l.events.push({at:Date.now()-this.startTime,index:l.index,pc:l.pc,kind,text,...extra})};
  const screenshot=async()=>{
   const file=i+'-'+(++this.tick)+'.png';
   await desk.page.screenshot({path:path.join(this.dir,file),animations:'disabled',timeout:6000});
   l.snap=file;
  };
  const update=()=>{
   l.records=structuredClone(desk.records);
   m.correct=l.records.filter(r=>r.correct).length;
   m.duplicates=l.records.reduce((n,r)=>n+Math.max(0,r.commits-1),0);
  };
  const gate=async()=>{
   const from=performance.now();
   while(!signal.aborted){
    if(this.paused){this.waiting[i]=true;if(this.credits[i]>0){this.credits[i]--;break}}
    else if(performance.now()-from>=lastPace)break;
    await sleep(35);
   }
   this.waiting[i]=false;signal.throwIfAborted();
  };
  const query=async(kind,system,content)=>{
   signal.throwIfAborted();
   if(s.lanes[0].metrics.calls+s.lanes[1].metrics.calls>=opts.budget)throw Error('已达到确认的请求上限，实验停止。');
   const api=config();if(!api.ready||api.model!==opts.model)throw Error('运行中模型配置发生变化，已停止。');
   m.calls++;
   const t=performance.now();
   l.phase='等待模型 · '+(kind==='control'?'判断下一步':steps[l.pc]);
   let result;
   try{result=await complete({system,user:JSON.stringify(content),signal});return result.value}
   catch(e){result=e;throw e}
   finally{
    const ms=Math.round(performance.now()-t);m.modelMs+=ms;
    if(!Number.isInteger(result?.inputTokens)||!Number.isInteger(result?.outputTokens))m.usageKnown=false;
    m.input+=result?.inputTokens||0;m.output+=result?.outputTokens||0;
    event('api',(kind==='control'?'推进':'动作')+'请求 · '+ms+' ms',{kindOfRequest:kind,ms,inTokens:result?.inputTokens??null,outTokens:result?.outputTokens??null});
   }
  };
  try{
   signal.throwIfAborted();l.status='starting';l.phase='连接浏览器与执行核心';
   await desk.init();await screenshot();this.saveFrame();
   let attempt=0;
   const core=new CoreBridge({count:items.length,local:mode.pc,signal,
    onDecision:async({index,pc,context})=>{
     l.status='running';await gate();begin();
     if(++attempt>items.length*5+2)throw Error('超过安全步数，已停止。');
     l.index=index;l.pc=pc;stepStart=l.events.length;
     if(opts.fault==='editor'&&armed&&index===0&&pc===3){
      armed=false;await desk.hide();event('fault','填写后编辑器关闭，表单状态丢失');
      end();await screenshot();this.saveFrame();begin();
      if(mode.sync){await desk.reopen(index,pc);m.actions+=pc;m.recovered++;event('recover','用已记录的选择和姓名重建表单')}
     }
     const local=l.code==='R'||(mode.route&&pc!==1);
     l.source=local?'local':who;
     if(local)m.localActions++;else m.actionDecisions++;
     const choice=local||!real?rule(index,pc,items,l.code==='R'):
      await query('action',instruction,{...await desk.context(index,pc),workflow:context});
     event(local?'local':'action',(local?(l.code==='R'&&pc===1?'关键词':'本地规则'):who+'决策')+' · '+steps[pc]);
     return choice;
    },
    onExecute:async({index,pc,action})=>{
     signal.throwIfAborted();
     const text=await desk.act(index,pc,action);
     m.actions++;update();event('browser',text);
     end();await screenshot();this.saveFrame();begin();
     return text;
    },
    onControl:async({index,pc,context})=>{
     signal.throwIfAborted();
     const fault=opts.fault==='commit'&&armed&&pc===4&&index===0;
     if(fault){
      armed=false;event('fault','提交已写入，但回执丢失');this.saveFrame();
     }
     const confirmed=(!fault||mode.check)&&await desk.satisfied(index,pc);
     if(fault&&mode.check&&confirmed){event('recover','查到原预约，跳过再次提交');m.recovered++}
     let next=confirmed?'continue':'hold';
     if(mode.pc){m.localControls++}
     else{
      m.controlDecisions++;
      if(real){
       const result=await query('control','你是流程控制器。根据环境回执决定重复当前步骤还是推进下一步。提交响应丢失或未完成时只输出 {"next":"hold"}；本步结果确认成功时只输出 {"next":"continue"}。只输出JSON。',
        {line:context.line,steps,currentStep:pc+1,verified:!!confirmed,receipt:fault?'响应丢失':confirmed?'本步成功':'未完成'});
       if(!['continue','hold'].includes(result.next))throw Error('模型返回了未知的流程指令。');
       if(result.next==='continue'&&!confirmed)throw Error('无完成凭据，已拦截模型的跳步请求。');
       next=result.next;
      }
     }
     if(next==='hold'&&!fault)throw Error(confirmed?'模型要求重复已完成的操作，保护性停止。':'页面未通过完成核对。');
     const advance=next==='continue';
     if(advance){m.steps++;if(pc===4)l.done++}
     const nextText=advance?(pc===4?(index===items.length-1?'本批完成':'下一条申请'):steps[pc+1]):'无回执，重试提交';
     event(mode.pc?'advance':'control',(mode.pc?'本地推进':who+'判定')+' · '+nextText);
     end();
     l.last=l.events.slice(stepStart).filter(e=>e.kind!=='api');
     this.saveFrame();lastPace=opts.pace;
     return next;
    }
   });
   l.core=await core.run();
   if(m.steps!==5*items.length)throw Error('执行步骤数与计划不符。');
   l.status='done';l.phase=m.correct===items.length?'全部通过':'已结束，结果有偏差';
  }catch(e){
   end();update();l.status=signal.aborted?'stopped':'error';
   const msg=signal.aborted?'已停止':opts.fault==='editor'&&!mode.sync&&!armed?'编辑器已关闭，未恢复表单，无法选择时段':String(e.message).split('\n')[0].slice(0,200);
   event('error',msg);
  }finally{
   this.waiting[i]=false;this.saveFrame();
   await desk.close().catch(()=>{});
  }
 }
}


