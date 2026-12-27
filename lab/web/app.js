import {icon as I} from './icons.js';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
const num=v=>Number(v).toLocaleString('en-US'),secs=v=>(v/1000).toFixed(2),dt=t=>new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const labs={none:'正常预约',editor:'编辑器关闭',commit:'回执丢失'},schedules={parallel:'双屏并行',left:'左组先行',right:'右组先行'};
const tabs=[['desk','screen','双屏实验'],['ablate','lab','消融对比'],['records','history','实验记录'],['method','book','方法说明']];
const short=['打开申请','选会议室','填姓名','选时段','提交'];
const notes={A:'每步请求动作，再判断进度',B:'每步请求动作，本地推进',C:'表单关闭后重建已填字段',D:'推进前核对已存在的预约',E:'只对选房请求语义判断',R:'按关键词匹配，忽略否定'};
const presets=[
 ['A','E','none','完整方案','5 步都要询问模型吗？','比较总请求与预约正确数',1],
 ['A','B','none','本地推进','动作不变，只把进度更新交给程序。','额外流程决策',3],
 ['B','C','editor','状态同步','填写姓名后关闭编辑器，对照能否恢复草稿。','正确预约数',1],
 ['C','D','commit','提交核对','首次提交后不给控制器回执，对照是否重提。','重复提交次数',1],
 ['D','E','none','动作分流','固定字段直接填写，保留会议室语义匹配。','动作决策次数',3],
 ['R','E','none','关键词基线','对照简单关键词与能区分否定需求的选房策略。','房间匹配结果',3]
];
const empty=opts=>({opts,status:'ready',lanes:[opts.left,opts.right].map(code=>({code,index:0,pc:0,status:'ready',done:0,events:[],records:[],phase:'准备就绪',metrics:{actions:0,steps:0,calls:0,input:0,output:0,usageKnown:true,correct:0,duplicates:0,actionDecisions:0,controlDecisions:0,localActions:0,localControls:0,elapsed:0,recovered:0}}))});
const def={left:'A',right:'E',count:1,driver:'offline',fault:'none',pace:550,schedule:'parallel'};
let meta,modes,history=[],state=empty(def),active=false,locked=false,page='desk',selected='overview',view='all',lastId,fullReport,player=null,raf,timer,toastTimer,watch,settings={...def};
const btn=(id,title,icon,cls='')=>'<button data-do="'+id+'" class="'+cls+'">'+(icon?I(icon):'')+title+'</button>';
const badge=(s,cls='')=>'<span class="tag '+cls+'">'+s+'</span>';
const heading=(ic,t,side='')=>'<div class="boxhead"><h2>'+I(ic,19)+t+'</h2>'+side+'</div>';
const set=(q,v)=>{if($(q).innerHTML!==v)$(q).innerHTML=v};
async function api(route,body){
 const r=await fetch('/'+route,body?{method:'POST',headers:{'Content-Type':'application/json','X-Lab':meta.csrf},body:JSON.stringify(body)}:{});
 const d=await r.json();if(!r.ok)throw Error(d.error||'获取失败');return d;
}
function warn(text){$('#message').hidden=!text;$('#message').textContent=text||''}
function toast(text){clearTimeout(toastTimer);$('#toast').hidden=false;$('#toast').textContent=text;toastTimer=setTimeout(()=>$('#toast').hidden=true,2800)}
function popup(title,body,cls=''){
 const d=$('#modal');d.className=cls;$('#pop').innerHTML='<div class="boxhead"><h2>'+title+'</h2><button class="icon" aria-label="关闭" data-do="close">'+I('close',21)+'</button></div>'+body;
 if(!d.open)d.showModal()
}
function showAPI(){
 const a=meta.gateway;
 popup('模型接口','<div class="apirow"><b>'+esc(a.model||'无可用配置')+'</b>'+badge(a.ready?'已配置':'未配置',a.ready?'green':'warn')+'</div><p>后端配置来源：'+esc(a.source)+'。密钥不会发往演示页面。</p><p>'+esc(a.reason||'仅在你确认真实实验或测试连接时请求模型。每次测试会发送一个简短问题，消耗少量模型额度。')+'</p><p>如需更换，在 code-win/.env 同时填写 LLM_BASE_URL、LLM_MODEL、LLM_API_KEY，然后刷新页面。</p><div id="probe"></div><div class="actions">'+(a.ready?btn('probe','测试连接 · 1 次请求','chip','blue'):'')+'</div>')
}
function init(){
 $('nav').innerHTML=tabs.map(([id,ic,title])=>'<a href="#'+id+'">'+I(ic,17)+title+'</a>').join('');
 $('#api').innerHTML='<em class="dot '+(meta.gateway.ready?'':'off')+'"></em>'+esc(meta.gateway.model||'接口设置')+I('down',14);
 $('#full').innerHTML=I('expand',19);
 $('#screens').innerHTML=[0,1].map(i=>'<article class="lane box c'+i+'"><div class="lanehead"></div><div class="visual"><button data-do="zoom:'+i+'" aria-label="查看'+(i?'右':'左')+'组截图"><img src="/preview.png" alt="会议室预约执行浏览器"><span>'+I('zoom',20)+'</span></button></div><div class="progress"><div></div></div><div class="numbers"></div></article>').join('');
 $('#api').onclick=showAPI;
 $('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>toast('请按 F11 进入全屏'));
 $('#modal').onclick=e=>{if(e.target===$('#modal'))$('#modal').close()};
 window.onhashchange=route;
}
function route(){
 page=tabs.find(t=>t[0]===location.hash.slice(1))?.[0]||'desk';
 for(const [id] of tabs){$('#'+id).hidden=page!==id;$('nav a[href="#'+id+'"]').classList.toggle('current',page===id)}
 if(player&&page!=='desk')finishReplay();
 if(page==='desk')render();if(page==='ablate')ablate();if(page==='records')records();if(page==='method')methods();
 window.scrollTo({top:0});
}
function toDesk(){if(location.hash!=='#desk')location.hash='desk';else route()}
const driverBadge=(o,report=false)=>badge((o.driver==='live'?'真实模型':'离线规则')+(report?'实录':''),o.driver==='live'?'blueish':'gray');
const details=o=>[o.driver==='live'?esc(o.model):'不调用 API',o.count+' 条申请',labs[o.fault],schedules[o.schedule]].map(v=>'<span>'+v+'</span>').join('');
function toolbar(){
 const o=state.opts, ready=!state.id,report=!active&&!ready;
 const line=driverBadge(o,report)+details(o)+(state.startedAt&&!active?'<span>'+dt(state.startedAt)+'</span>':'');
 set('#meta',line);
 let controls='';
 if(active){
  controls=btn('stop','停止','stop','stop')+(state.paused?(state.canStep?btn('step','单步','step'):'<button disabled>等待本步完成</button>')+btn('resume','继续','play','blue'):btn('pause','暂停','pause','blue'));
 }else if(!player){
  if(report)controls=btn('replay','回放实录','play')+btn('new','新建实验','plus','blue');
  else controls=btn('new','实验设置','settings')+btn('single','单步','step')+btn('go','开始对照','play','blue')
 }else controls=btn('new','新建实验','plus','blue');
 set('#actions',controls);
 $('#scrub').hidden=!player;
}
function render(){
 toolbar();const s=state,o=s.opts,offline=o.driver==='offline';
 if(s.error)warn(s.error);
 s.lanes.forEach((l,i)=>{
  const sel='.c'+i+' .',m=l.metrics,code=l.code,done=l.status==='done',bad=l.status==='error'||(done&&m.correct!==o.count);
  const status=bad?l.status==='error'?'执行中断':'结果有偏差':done?'全部通过':l.status==='ready'?'待运行':l.status==='stopped'?'已停止':s.paused?'暂停中':l.status==='waiting'?'等待中':l.status==='starting'?'准备中':'执行中';
  const sub=(active||player||bad)?l.phase:notes[code];
  set(sel+'lanehead','<b class="letter">'+code+'</b><div class="lanetext"><h2>'+modes[code].name+'</h2><small title="'+esc(sub)+'">'+esc(sub)+'</small></div><span class="status '+(bad?'bad':done?'success':'')+'">'+(bad?I('info',15):done?I('ok',15):'<i class="dot"></i>')+status+'</span>');
  const img=$(sel+'visual img'),url=l.snap?'/'+s.id+'/'+l.snap:'/preview.png';
  if(img.getAttribute('src')!==url)img.setAttribute('src',url);
  $(sel+'progress div').style.width=(m.steps/(o.count*5)*100)+'%';
  const metrics=[[offline?'决策器调用':'模型请求',offline?m.actionDecisions+m.controlDecisions:m.calls,'次'],[offline?'额外流程决策':'总 Token',offline?m.controlDecisions:m.usageKnown?num(m.input+m.output):'—',offline?'次':''],['执行耗时',secs(m.elapsed),'s'],['正确预约',m.correct,' / '+o.count]];
  set(sel+'numbers',metrics.map(([name,v,u])=>'<div><small>'+name+'</small><strong>'+v+'<small>'+u+'</small></strong></div>').join(''));
 });
 allocation();gains();dataPanel();
}
function allocation(){
 const o=state.opts,off=o.driver==='offline', [a,b]=state.lanes;
 const rows=state.lanes.map((l,i)=>{
  const m=l.metrics,events=l.events,done=l.status==='done',current=l.index||0;
  const fields=short.map((label,k)=>{
   const ev=events.filter(e=>e.index===current&&e.pc===k),decision=ev.find(e=>['local','action'].includes(e.kind)),control=ev.find(e=>['advance','control'].includes(e.kind));
   const planned=!decision;
   const external=decision?decision.kind==='action':l.code!=='R'&&(l.code!=='E'||k===1);
   const extra=control?control.kind==='control':l.code==='A';
   const text=external?(off?'规则':'模型'):'本地';
   return '<div class="cell '+(planned?'planned':'')+'"><span class="'+(external?'model':'local')+'">'+(l.code==='R'&&k===1?'关键词':text)+'</span><span class="'+(extra?'model':'local')+' '+(!control?'planned':'')+'">'+(extra?(off?'规则':'模型'):'本地')+'</span></div>'
  }).join('');
  return '<div class="flow c'+i+'"><div class="rowname"><b>'+l.code+'</b><div>动作<br>推进</div></div>'+fields+'</div>';
 }).join('');
 let lead='';
 if(o.left==='A'&&o.right==='E')lead=(off?'离线用规则代替模型。':'')+'混合组仅在选房时调用'+(off?'决策器':'模型')+'，其余动作与流程推进由本地程序完成。';
 else lead=presets.find(p=>p[0]===o.left&&p[1]===o.right&&p[2]===o.fault)?.[4]||notes[o.left]+'；'+notes[o.right]+'。';
 set('#allocation',heading('branch','决策分工','<small>浅色表示待执行</small>')+'<div class="matrix"><div class="titles"><span></span>'+short.map(x=>'<span>'+x+'</span>').join('')+'</div>'+rows+'</div><div class="note">'+I('info',16)+'<span>'+lead+'</span></div>');
}
function gains(){
 const s=state,o=s.opts,off=o.driver==='offline',[a,b]=s.lanes.map(l=>l.metrics),complete=s.lanes.every(l=>l.status==='done'&&l.metrics.correct===o.count);
 const rows=off?[
 ['动作决策',a.actionDecisions,b.actionDecisions],['流程决策',a.controlDecisions,b.controlDecisions],['浏览器操作',a.actions,b.actions],['重复提交',a.duplicates,b.duplicates]
 ]:[['模型请求',a.calls,b.calls],['输入 Token',a.usageKnown?a.input:null,b.usageKnown?b.input:null],['输出 Token',a.usageKnown?a.output:null,b.usageKnown?b.output:null],['执行耗时',a.elapsed,b.elapsed]];
 const bar=(x,y,time)=>'<div class="bars">'+[x,y].map((v,i)=>'<div><div class="track"><b style="width:'+((v||0)/Math.max(1,x||0,y||0)*100)+'%"></b></div><strong>'+(v==null?'—':time?secs(v)+'s':num(v))+'</strong></div>').join('')+'</div>';
 const gain=(a,b)=>!complete||a===null||b===null||!a?'—':a===b?'相同':(a>b?'↓ ':'↑ ')+String((Math.abs((a-b)*100/a)).toFixed(1)).replace(/\.0$/,'')+'%';
 const table=rows.map(([name,x,y])=>'<div class="compare"><span>'+name+'</span>'+bar(x,y,name==='执行耗时')+'<b class="'+(complete&&x>y&&y!=null?'less':'')+'">'+gain(x,y)+'</b></div>').join('');
 set('#gains',heading('bars','性能对照','<div class="legend"><em>'+o.left+' 组</em><em>'+o.right+' 组</em></div>')+'<div class="chart">'+table+'</div><div class="note">'+I('info',16)+'<span>'+(off?'本轮离线，模型请求为 0。规则决策次数不能换算为 Token。':!complete?'仅在两组全部正确完成后，计算相对左组的降幅。':'相对左组的本轮变化。耗时不含启动、截图、演示间隔和人工等待。')+'</span></div>');
}
const table=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const linkfile=id=>'<a class="plain" href="/'+id+'/report.json?download" download>'+I('download',16)+'导出 JSON</a>';
function dataPanel(){
 const s=state,o=s.opts;
 set('#detailtabs',[['overview','指标明细'],['receipts','预约核对'],['events','执行日志']].map(([id,name])=>btn('detail:'+id,name,null,'plain '+(selected===id?'selected':''))).join(''));
 set('#file',s.id&&!active?linkfile(s.id):'');
 let view='';
 if(selected==='overview'){
  view=table(['实验组','动作决策','流程决策','本地动作','本地推进','浏览器操作','API 请求','输入 / 输出 Token','恢复','重复提交'],s.lanes.map(({code,metrics:m})=>[code+' · '+modes[code].name,m.actionDecisions,m.controlDecisions,m.localActions,m.localControls,m.actions,m.calls,m.usageKnown?num(m.input)+' / '+num(m.output):'用量未知',m.recovered,m.duplicates]));
  view+='<p class="muted">动作决策与流程决策统计交给决策器的次数，离线时由规则代答。浏览器操作包含重建表单时的额外动作。</p>';
 }else if(selected==='receipts'){
  const room=k=>meta.rooms.find(r=>r.id===k)?.name||'—';
  view=table(['申请','需求原文','标注答案',o.left+' 组结果',o.right+' 组结果'],meta.cases.slice(0,o.count).map(c=>[c.id+' '+c.name,esc(c.text),room(c.gold),...s.lanes.map(l=>{const r=l.records.find(v=>v.id===c.id);return r?badge(room(r.room)+' · '+r.commits+' 次',r.correct?'green':'warn'):'未提交'})]));
  view+='<p class="muted">按满足到场人数和设备要求的最小容量评分。会议室、姓名、时段全部正确且仅提交一次才算通过。标注答案不发给模型。</p>'
 }else{
  const events=s.lanes.flatMap(l=>l.events.map(e=>({...e,code:l.code}))).sort((a,b)=>b.at-a.at);
  view=events.length?'<div class="log">'+table(['相对时间','组别','申请','步骤','事件','用量（输入 / 输出）'],events.map(e=>[secs(e.at)+'s',e.code,meta.cases[e.index]?.id||'-',short[e.pc],'<span class="ev '+e.kind+'">'+esc(e.text)+'</span>',e.kind==='api'?(e.inTokens??'—')+' / '+(e.outTokens??'—'):'—']))+'</div>':'<p class="muted">开始后显示动作、进度更新和浏览器回执。</p>';
 }
 set('#data',view)
}
function optsFor(p){return {...def,left:p[0],right:p[1],count:p[5],fault:p[2]}}
const option=(v,t,sel)=>'<option value="'+v+'" '+(v==sel?'selected':'')+'>'+t+'</option>';
const field=(id,label,data,sel,cn='')=>'<label class="'+cn+'">'+label+'<select name="'+id+'">'+Object.entries(data).map(([v,t])=>option(v,t,sel)).join('')+'</select></label>';
function budget(o){
 const n=c=>c==='R'?0:(c==='A'?10:c==='E'?1:5)*o.count+(o.fault==='commit'&&'ABC'.includes(c)?c==='A'?2:1:0);
 return o.driver==='offline'?0:n(o.left)+n(o.right)
}
function formData(){
 const d=Object.fromEntries(new FormData($('#cfg')));
 d.count=Number(d.count);d.pace=Number(d.pace);
 return d
}
function form(o={...settings,driver:'offline'}){
 if(active)return toast('当前实验结束后可新建实验');
 if(player)finishReplay();
 const opts=Object.fromEntries(Object.entries(modes).map(([id,m])=>[id,id+' · '+m.name]));
 const conf=meta.gateway;
 popup('新建对照实验','<form id="cfg"><div class="setgrid">'+
 field('left','左侧策略',opts,o.left,'left')+field('right','右侧策略',opts,o.right,'right')+
 field('driver','决策来源',{offline:'离线规则 · 不调用 API',live:'真实模型 · '+esc(conf.model||'未配置')},o.driver)+field('count','申请规模',{1:'1 条 · 快速演示',3:'3 条',6:'6 条',9:'9 条 · 全部案例'},o.count)+
 field('fault','异常注入',labs,o.fault)+field('schedule','执行顺序',schedules,o.schedule)+
 field('pace','步间停留',{0:'无停留',250:'250 毫秒',550:'550 毫秒',1050:'1.05 秒'},o.pace)+
 '<div class="fill"><span>同题对照</span><button type="button" data-do="swap" class="plain">'+I('switch')+'交换左右策略</button></div></div><div class="advice"></div><div class="actions">'+btn('savecfg','仅应用设置')+btn('s1','单步','step')+btn('s0','开始对照','play','blue')+'</div></form>','config');
 const refresh=()=>{
  const x=formData(),n=budget(x),warning=x.left===x.right?'请选择两种不同策略。':x.driver==='live'&&!conf.ready?'模型尚未配置。':n>100?'超过 100 次请求上限，请减少样本数。':'';
  $('#cfg .advice').innerHTML=warning?'<b>'+warning+'</b>':x.driver==='live'?'<b>预计最多 '+n+' 次付费请求</b> · 模型仅收到合成申请与当前页面，启动前再次确认。':'本轮不调用 API。'+x.left+' 组：'+notes[x.left]+'。'+x.right+' 组：'+notes[x.right]+'。';
  $$('#cfg .actions button').forEach(b=>b.disabled=!!warning)
 };
 $('#cfg').onsubmit=e=>e.preventDefault();$('#cfg').onchange=refresh;refresh()
}
async function launch(o,single){
 if(o.driver==='live'){
  const n=budget(o);
  popup('确认使用真实模型','<p>使用 <b>'+esc(meta.gateway.model)+'</b> 执行 '+o.left+' / '+o.right+' 两组、每组 '+o.count+' 条合成申请。整轮上限为 <b>'+n+' 次请求</b>，供应商可能计费。'+(single?'单步模式仍将在后续继续时使用同一预算。':'')+'</p><p>不会访问真实校园系统或更改真实预约。</p><div class="actions">'+btn('close','取消')+'<button id="approve" class="blue">确认并启动</button></div>');
  $('#approve').onclick=()=>protect(()=>start({...o,approve:n,model:meta.gateway.model},single))
 }else await start(o,single)
}
async function start(o,single){
 $('#modal').close();finishReplay();
 const d=await api('api/start',{...o,single});
 selected='overview';fullReport=null;lastId=d.id;active=true;state=d;settings={...o,driver:'offline'};toDesk();render();poll()
}
async function poll(){
 clearTimeout(watch);if(!active)return;
 const token=lastId;
 try{
  const d=await api('api/state');
  if(token!==lastId)return;
  if(!d||d.id!==lastId){active=false;warn('服务已重新启动或其他页面启动了新实验，请刷新。');return}
  state=d;
  if(!d.active){active=false;history=await api('api/history');if(page!=='desk')route()}
  if(page==='desk')render();
 }catch{warn('本地服务连接中断，请检查启动窗口。')}
 if(active)watch=setTimeout(poll,230);
}
async function control(what){
 const d=await api('api/'+what,{id:state.id});state=d;render();poll()
}
async function openReport(id,replay=false){
 if(active)return toast('请先结束正在运行的实验');
 finishReplay();
 const report=await api(id+'/report.json');fullReport=report;lastId=id;state=report;selected='overview';settings={...report.opts,driver:'offline'};
 toDesk();render();if(replay)await replayReport()
}
function seek(t){
 const {frames,lanes}=fullReport;const index=Math.max(0,frames.findLastIndex(f=>f.at<=t)),f=frames[index];
 $('#seek').value=t;$('#at').textContent=(t/1000).toFixed(1)+' / '+(fullReport.wall/1000).toFixed(1)+' s';
 if(player.index!==index){
  state={...fullReport,lanes:f.lanes.map((l,i)=>({...l,events:lanes[i].events.slice(0,l.n)}))};
  player.index=index;render()
 }
}
function pausePlayer(){cancelAnimationFrame(raf);player.playing=false;$('#play').innerHTML=I('play');$('#play').title='播放'}
function play(){
 if(player.playing)return pausePlayer();
 if(player.t>=fullReport.wall)player.t=0;
 player.playing=true;$('#play').innerHTML=I('pause');$('#play').title='暂停';
 let t=performance.now();
 const tick=now=>{
  if(!player?.playing)return;
  player.t=Math.min(fullReport.wall,player.t+(now-t)*Number($('#speed').value));t=now;seek(player.t);
  if(player.t>=fullReport.wall)pausePlayer();else raf=requestAnimationFrame(tick)
 };raf=requestAnimationFrame(tick)
}
function finishReplay(){
 if(!player)return;
 pausePlayer();player=null;state=fullReport;render()
}
async function replayReport(){
 if(!fullReport||fullReport.id!==state.id)fullReport=await api(state.id+'/report.json');
 player={t:0,index:-1,playing:false};$('#seek').max=fullReport.wall;$('#play').onclick=play;
 $('#seek').oninput=e=>{pausePlayer();player.t=Number(e.target.value);seek(player.t)};
 $('#leave').onclick=finishReplay;seek(0);play()
}
function header(title,sub,extra=''){return '<div class="hero"><div><h1>'+title+'</h1><p class="muted">'+sub+'</p></div>'+extra+'</div>'}
function ablate(){
 const dots=v=>v?'<span class="yes">'+I('check',17)+'</span>':'<span class="muted">—</span>';
 const configs=Object.entries(modes).map(([k,v])=>['<b>'+k+'　'+v.name+'</b>',dots(v.pc),dots(v.sync),dots(v.check),dots(v.route),k==='R'?'关键词匹配':'共用决策器']);
 $('#ablate').innerHTML=header('消融对比','逐项加入机制，在同一批申请上比较。回放不调用 API。',btn('new','自定义对照','plus','blue'))+
 '<section class="box setups">'+presets.map((p,i)=>{
  const prev=history.find(({opts:o,status})=>o.left===p[0]&&o.right===p[1]&&o.count===p[5]&&o.fault===p[2]&&(status==='finished'||(p[2]==='editor'&&status==='error'))&&(i===0?o.driver==='live':o.driver==='offline'));
  const value=prev?prev.lanes.map(({metrics:m})=>[m.calls,m.controlDecisions,m.correct+' / '+p[5],m.duplicates,m.actionDecisions,m.correct+' / '+p[5]][i]):[];
  return '<div class="preset"><span class="pair"><i>'+p[0]+'</i><span>vs</span><i>'+p[1]+'</i></span><div class="presetname"><h3>'+p[3]+'</h3><small>'+p[4]+'</small></div><div class="target"><small>'+['模型请求','流程决策','正确预约','重复提交','动作决策','正确预约'][i]+(prev?' · '+(i===0?'实测':'离线'):'')+'</small><b>'+(prev?'<span>'+value[0]+'</span>'+I('arrow',15)+'<span>'+value[1]+'</span>':'尚未运行')+'</b></div><div class="actions">'+(prev?btn('review:'+prev.id,'回放','play','plain'):'')+btn('preset:'+i,'配置对照','settings')+'</div></div>'
 }).join('')+'</section><section class="box text">'+heading('lab','策略构成')+table(['组别','本地推进','表单恢复','回执核对','机械动作分流','选房依据'],configs)+'<p class="muted">A / E 为整体比较，R / E 为补充基线。B / C、C / D 通过受控故障单独验证恢复机制。各行显示对应条件下最近一次结果，未合并不同实验。</p></section>'
}
function records(){
 const rows=history.filter(r=>view==='all'||r.opts.driver===view);
 $('#records').innerHTML=header('实验记录','本机保存的双屏截图、步骤事件与模型用量。点击记录查看详情。',btn('csv','导出列表','download'))+
 '<section class="box text"><div class="boxhead"><div class="tabs">'+[['all','全部'],['live','真实模型'],['offline','离线规则']].map(([k,n])=>btn('filter:'+k,n,null,'plain '+(view===k?'selected':''))).join('')+'</div><small>'+rows.length+' 轮</small></div>'+
 table(['实验时间','对照组','决策来源','任务','正确预约','API 请求','状态','操作'],rows.map(r=>{
  const o=r.opts;
  return [btn('open:'+r.id,dt(r.startedAt),null,'plain link'),'<b>'+o.left+' / '+o.right+'</b>',driverBadge(o),o.count+' 条 · '+labs[o.fault],r.lanes.map(l=>l.metrics.correct).join(' / '),r.lanes.map(l=>l.metrics.calls).join(' / '),r.status==='finished'?r.lanes.every(l=>l.metrics.correct===o.count)?badge('通过','green'):badge('有偏差','warn'):badge(r.status==='error'?'中断':'停止','warn'),'<div class="actions">'+btn('open:'+r.id,'详情',null,'plain')+btn('review:'+r.id,'回放','play','plain link')+'</div>']
 }))+(!rows.length?'<p>无符合条件的记录</p>':'')+'<p class="muted">数值按左组 / 右组列示。失败与异常注入记录也予以保留。</p></section>';
}
function csv(){
 const rows=[['id','time','side','strategy','driver','model','count','fault','schedule','status','correct','duplicates','action_decisions','control_decisions','local_actions','local_controls','ui_actions','calls','input_tokens','output_tokens','active_ms','model_ms']];
 for(const r of history.filter(x=>view==='all'||x.opts.driver===view))r.lanes.forEach(({code,status,metrics:m},i)=>{
  const o=r.opts;rows.push([r.id,r.startedAt,i?'right':'left',code,o.driver,o.model,o.count,o.fault,o.schedule,status,m.correct,m.duplicates,m.actionDecisions,m.controlDecisions,m.localActions,m.localControls,m.actions,m.calls,m.usageKnown?m.input:'',m.usageKnown?m.output:'',m.elapsed,m.modelMs])
 });
 const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(c=>String(c??'').replace(/^([=+@-])/,"'$1")).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'}));
 const a=document.createElement('a');a.href=url;a.download='agentprog-runs.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
function methods(){
 $('#method').innerHTML=header('方法说明','如何区分模型决策、本地动作与流程推进')+
 '<section class="box text guide">'+heading('task','这条申请，为什么选青禾厅？')+
 '<blockquote>“'+esc(meta.cases[0].text)+'”</blockquote><p>目标是选满足实际需求且容量最小的房间。否定词意味着不用视频设备。青禾厅能容纳 6 人且有白板，刚好满足要求。纯关键词组会同时匹配“视频”和“白板”，选到容量更大的星河厅。</p>'+
 table(['候选房间','座位','设备'],meta.rooms.map(r=>[r.id+' · '+r.name,r.capacity,r.devices.join('、')]))+
 '<h2>模型参与了哪一步？</h2><p>每条申请有 5 个动作，每个动作后还要判断是否推进。A 组把两类判断都交给决策器。B 组改由本地程序根据回执推进。E 组进一步把打开、填写姓名、选择时段、提交交给程序，只有选房需要语义判断。R 组连选房也用简单关键词规则。</p>'+
 '<p>离线模式下，决策器用手写规则代答，仍由 Playwright 点击两个隔离的 Edge 页面，不产生 API 请求。真实模式按请求计费。输入为合成申请、短历史、约束和 DOM 观察，不含人工标注答案。模型只能返回白名单 JSON，不执行任意生成代码。</p>'+
 '<h2>如何解读结果？</h2><p>正确预约要求房间、时段、姓名全对且只提交一次。编辑器关闭是表单级故障，状态同步从内存草稿还原，不能保证系统重启后恢复。丢失回执在业务写入后注入，C 组会重提，D 组查询已保存结果再推进。所有预约都在演示页中完成。</p><p>执行耗时是动作决策、界面操作、进度核对等有效步骤耗时之和。实录播放轴为实际墙钟时间，还包含启动、截图与等待。Token 来自接口 usage，不等于账单。并行执行会受到资源竞争、缓存、网络波动影响，建议多次交换顺序串行测量，再对照 CSV。</p>'+
 '<h2>与原论文的区别</h2><p>两组复用官方 AgentProg 的工作流解释器。A 组沿用官方动作生成与进度更新的交替调度，其他组覆盖进度更新。此处把申请展开为固定的五步计划，用网页工具、短上下文和受限动作替代原移动端接口。机械步骤通常只有一个合法选项。不能将本任务的降幅外推为论文基准的提升，也不能由一次选房判断模型优于所有规则。</p>'+
 '<div class="actions"><a target="_blank" rel="noopener" href="https://arxiv.org/html/2512.10371v2">AgentProg 论文 '+I('external',14)+'</a><a target="_blank" rel="noopener" href="https://github.com/MobileLLM/AgentProg/tree/ef5e2998ac2defa86e0dc4c13e7e00d595e1e7cf">官方执行核心 ef5e299 '+I('external',14)+'</a></div></section>'
}
async function protect(fn){
 if(locked)return;
 locked=true;
 try{warn('');await fn()}catch(e){toast(e.message);warn(e.message)}finally{locked=false}
}
async function dispatch(op){
 const [id,arg]=op.split(':');
 switch(id){
  case 'new':return form();
  case 'preset':return form(optsFor(presets[arg]));
  case 'close':return $('#modal').close();
  case 'swap':{const f=$('#cfg').elements;[f.left.value,f.right.value]=[f.right.value,f.left.value];$('#cfg').onchange();break}
  case 'savecfg':settings=formData();$('#modal').close();state=empty(settings);selected='overview';fullReport=null;toDesk();break;
  case 's0':case 's1':return launch(formData(),id==='s1');
  case 'single':case 'go':return launch(state.opts,id==='single');
  case 'step':case 'pause':case 'resume':case 'stop':return control(id);
  case 'zoom':{const l=state.lanes[arg];popup(l.code+' · '+modes[l.code].name,'<img class="big" src="'+$('.c'+arg+' .visual img').getAttribute('src')+'" alt="当前浏览器截图"><p>'+esc(l.phase)+'</p>','zoom');break}
  case 'detail':selected=arg;dataPanel();break;
  case 'filter':view=arg;records();break;
  case 'open':case 'review':return openReport(arg,id==='review');
  case 'csv':return csv();
  case 'replay':return replayReport();
  case 'probe':{
   const box=$('#probe');box.textContent='正在测试连接…';
   try{const r=await api('api/probe',{});box.textContent='连接成功，'+r.ms+' ms。用量：'+(r.inputTokens??'未知')+' 输入 / '+(r.outputTokens??'未知')+' 输出 Token。'}catch(e){box.textContent=e.message}break
  }
 }
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-do]');if(!button)return;
 e.preventDefault();protect(()=>dispatch(button.dataset.do))
});
async function boot(){
 [meta,history]=await Promise.all([api('api/meta'),api('api/history')]);modes=meta.modes;init();
 const live=await api('api/state');
 if(live?.active){state=live;lastId=live.id;active=true;poll()}
 else{
  const prior=history.find(t=>t.opts.driver==='live'&&t.opts.left==='A'&&t.opts.right==='E'&&t.status==='finished')||history[0];
  if(prior){fullReport=await api(prior.id+'/report.json');lastId=prior.id;state=fullReport}
 }
 route();
}
boot().catch(e=>warn('实验台初始化失败：'+e.message));

let rev;
setInterval(async()=>{try{
 const v=await api('api/version');
 if(rev&&rev[0]!==v[0])$('link[rel="stylesheet"]').href='/ui.css?v='+v[0];
 if(rev&&rev.slice(1).join()!==v.slice(1).join()&&!active&&!player&&!$('#modal').open)location.reload();
 rev=v;
}catch{}},1800);

