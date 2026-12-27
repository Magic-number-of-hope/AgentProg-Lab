import fs from 'node:fs/promises';
import path from 'node:path';
import {steps,freshRun,contextFor,nextPC} from './core.mjs';
import {Decision} from './decision.mjs';
import {launchBrowser,observe,perform} from './browser.mjs';
export class Engine{
 constructor(store,base){this.store=store;this.base=base;this.run=null;this.busy=false;this.auto=false;this.decision=new Decision();this.data={records:{},fault:null,faultUsed:false};}
 async init(){await fs.mkdir(this.store,{recursive:true});try{const saved=JSON.parse(await fs.readFile(path.join(this.store,'state.json'),'utf8'));this.run=saved.run;this.data=saved.data;if(this.run&&this.run.status==='running')this.run.status='paused';}catch(e){if(e.code!=='ENOENT')throw e}}
 async persist(){const contents=JSON.stringify({run:this.run,data:this.data});this.persistTail=(this.persistTail??Promise.resolve()).then(async()=>{const p=path.join(this.store,'state.json');await fs.writeFile(p+'.tmp',contents);await fs.rename(p+'.tmp',p)});return this.persistTail}
 event(type,result){const r=this.run;r.events.push({time:new Date().toISOString(),type,index:r.index,pc:r.pc,step:steps[r.pc]?.id,result});}
 async setup(opts){if(this.busy||this.auto)throw Error('请先暂停并等待当前步骤结束');if(opts.driver==='llm'&&!(process.env.LLM_BASE_URL&&process.env.LLM_API_KEY&&process.env.LLM_MODEL))throw Error('请先在 .env 配置真实模型接口');this.run=freshRun(opts);this.data={records:{},fault:opts.fault||null,faultUsed:false};await this.persist();await this.closeBrowser();}
 async pageReady(){if(!this.page||this.page.isClosed()){this.browser=await launchBrowser();this.page=await this.browser.newPage({viewport:{width:1100,height:750}});this.page.setDefaultTimeout(2500);await this.page.goto(this.base+'/workspace');await this.page.locator('[data-agent^="open-"]').first().waitFor({state:'visible',timeout:5000});}}
 async verified(){const r=this.run,item=r.items[r.index];if(!item)return true;
  if(r.pc===3)return await this.page.locator(`[data-record="${item.id}"][data-owner="${item.owner}"][data-priority="${item.urgent?'high':'normal'}"]`).count()>0;
  if(r.pc===0)return await this.page.locator(`[data-editing="${item.id}"]`).count()>0;
  if(r.pc===1)return await this.page.locator('[data-agent="owner"]').count()>0&&await this.page.locator('[data-agent="owner"]').inputValue()===item.owner;
  return await this.page.locator('[data-agent="priority"]').count()>0&&await this.page.locator('[data-agent="priority"]').inputValue()===(item.urgent?'high':'normal');
 }
 async advance(){const r=this.run;let expected=nextPC(r);
  if(['reference','paperlike'].includes(r.strategy)){
   const actual=await this.decision.call(r,{...contextFor(r,await observe(this.page)),currentIndex:r.index,currentPC:r.pc},'control');
   if(actual.index!==expected.index||actual.pc!==expected.pc)throw Error('参考控制器给出非法执行位置，已阻止跳过步骤');
  }
  if(r.pc===3&&!r.completed.includes(r.items[r.index].id))r.completed.push(r.items[r.index].id);
  Object.assign(r,expected);r.retries=0;
 }
 async step(){if(this.busy)throw Error('正在执行当前步骤');if(!this.run)throw Error('请先创建任务');if(this.run.status==='completed')return;
  this.busy=true;const r=this.run;const start=performance.now();
  try{r.status='running';await this.pageReady();
   while(r.index<r.items.length&&!r.items[r.index].enabled){this.event('skip','条件分支：此工单停用，跳过');r.index++;r.pc=0;}
   if(r.index>=r.items.length){r.status='completed';this.auto=false;return;}
   // 恢复前先核对GUI结果，避免提交已生效但尚未记入检查点的操作。
   if(await this.verified()){this.event('reconcile','页面已满足完成条件，直接对齐进度');await this.advance();}
   else{
    const ctx=contextFor(r,await observe(this.page));
    if(r.driver==='llm'&&process.env.LLM_VISION==='true')ctx.screenshot='data:image/png;base64,'+(await this.page.screenshot()).toString('base64');
    const action=await this.decision.call(r,ctx);await perform(this.page,action);r.metrics.actions++;if(this.interruptAfterCommit){this.interruptAfterCommit=false;throw Error('提交已生效但响应中断，暂停等待重新核对');}
    if(action.target==='dismiss'){r.metrics.recoveries++;this.event('recovery','关闭当前页面弹窗，继续原步骤');}
    else{await this.page.waitForTimeout(60);if(!await this.verified())throw Error('页面完成条件尚未满足');this.event('success',`${steps[r.pc].label}已确认`);await this.advance();}
   }
   if(r.index>=r.items.length){r.status='completed';this.auto=false;}else r.status=this.auto?'running':'paused';
  }catch(e){r.retries++;r.metrics.recoveries++;this.event('error',e.message);if(r.retries>=3){r.status='needs_help';this.auto=false;}else{r.status='paused';this.auto=false;} // 保存后由用户继续，避免无限重试。
  }finally{r.metrics.elapsedMs+=performance.now()-start;await this.persist();if(this.page)await this.page.screenshot({path:path.join(this.store,'screen.png')}).catch(()=>{});this.busy=false;}
 }
 async start(){if(this.auto||this.busy)throw Error('任务正在执行');if(!this.run)throw Error('请先创建任务');if(this.run.status==='completed')return;if(this.loopPromise)await this.loopPromise;this.auto=true;this.loopPromise=this.loop().catch(e=>{this.auto=false;console.error(e.message)}).finally(()=>{this.loopPromise=null});}
 async loop(){while(this.auto){await this.step();if(this.auto)await new Promise(r=>setTimeout(r,Number(process.env.STEP_DELAY_MS??350)));}}
 pause(){this.auto=false;if(this.run&&this.run.status==='running')this.run.status='paused'}
 async saveRecord(record){if(!this.run?.items.some(i=>i.id===record.id))throw Error('不存在的工单');
  const old=this.data.records[record.id];this.data.records[record.id]={...record,commits:(old?.commits??0)+1};
  const fail=this.data.fault==='commit'&&!this.data.faultUsed;
  if(fail){this.data.faultUsed=true;this.interruptAfterCommit=true;}await this.persist();return{fail};
 }
 async closeBrowser(){if(this.browser)await this.browser.close();this.browser=null;this.page=null;}
 async close(){this.pause();if(this.loopPromise)await this.loopPromise;while(this.busy)await new Promise(r=>setTimeout(r,20));await this.persist();await this.closeBrowser();}
}
