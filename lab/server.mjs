import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {launchBrowser} from '../src/browser.mjs';
import {Trial,storage,modes,options} from './experiment.mjs';
import {Desk,steps,cases,target,rooms} from './engine.mjs';
import {config,probe} from './gateway.mjs';
const port=Number(process.env.AGENTPROG_LAB_PORT||4175);
const idpat=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
await fs.mkdir(storage,{recursive:true});
const csrf=randomUUID();
let browser,preview,trial,task,busy=false,testing=false;
async function prepare(){
 if(!browser?.isConnected()){
  browser=await launchBrowser();
  const desk=new Desk(browser,cases.slice(0,1));
  try{await desk.init();preview=await desk.page.screenshot()}
  finally{await desk.close()}
 }
}
await prepare();
function summary(s){
 const {id,startedAt,status,wall,opts,lanes}=s;
 return {id,startedAt,status,wall,opts,lanes:lanes.map(({code,status,metrics,done})=>({code,status,metrics,done}))};
}
const history=new Map();
for(const id of await fs.readdir(storage)){
 if(!idpat.test(id))continue;
 try{const r=JSON.parse(await fs.readFile(path.join(storage,id,'report.json'),'utf8'));history.set(id,summary(r))}catch{}
}
const latest=()=>Array.from(history.values()).sort((a,b)=>b.startedAt.localeCompare(a.startedAt));
const server=createServer(async(req,res)=>{
 const send=(v,code=200,type='application/json; charset=utf-8',cache=false)=>{
  res.writeHead(code,{'Content-Type':type,'Cache-Control':cache?'private, max-age=86400':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
  res.end(Buffer.isBuffer(v)?v:JSON.stringify(v));
 };
 try{
  const host=req.headers.host;
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(host))return send({error:'仅限本机访问'},403);
  const url=new URL(req.url,'http://'+host),p=url.pathname;
  if(req.method==='POST'){
   if(req.headers.origin!=='http://'+host||req.headers['x-lab']!==csrf||!req.headers['content-type']?.startsWith('application/json'))return send({error:'请刷新演示页面重试'},403);
   let raw='';for await(const part of req){raw+=part;if(raw.length>4096)throw Error('请求超长')}
   const body=JSON.parse(raw||'{}');
   if(p==='/api/start'){
    if(busy||testing)throw Error('已有实验或连接测试正在进行');
    const opts=options(body);
    busy=true;
    try{
     await prepare();
     trial=new Trial(opts,browser);
     task=trial.run(body.single===true).finally(()=>{if(!trial.s.error)history.set(trial.s.id,summary(trial.s));busy=false});
     return send(trial.snapshot())
    }catch(e){busy=false;throw e}
   }
   if(p==='/api/probe'){
    if(busy||testing)throw Error('请等待当前操作完成。');
    testing=true;
    try{return send(await probe())}finally{testing=false}
   }
   if(!trial?.active||body.id!==trial.s.id)throw Error('当前实验已结束或已更换');
   if(p==='/api/pause')trial.pause();
   else if(p==='/api/resume')trial.resume();
   else if(p==='/api/step'&&trial.snapshot().canStep)trial.step();
   else if(p==='/api/stop')trial.stop();
   else throw Error('当前阶段暂不能执行该操作');
   return send(trial.snapshot())
  }
  if(req.method!=='GET')return send({},405);
  if(p==='/api/version')return send(await Promise.all(['ui.css','app.js','index.html','icons.js'].map(async f=>(await fs.stat(path.join(import.meta.dirname,'web',f))).mtimeMs)));
  if(p==='/api/meta')return send({modes,steps,rooms,cases:cases.map(c=>({...c,gold:target(c)})),gateway:config(),csrf});
  if(p==='/api/state')return send(trial?{...trial.snapshot(),active:busy}:null);
  if(p==='/api/history')return send(latest());
  if(p==='/preview.png')return send(preview,200,'image/png');
  const [,id,file]=p.split('/');
  if(idpat.test(id)&&p==='/'+id+'/'+file&&(/^[01]-\d+\.png$/.test(file)||file==='report.json')){
   if(url.searchParams.has('download'))res.setHeader('Content-Disposition','attachment; filename="AgentProg-'+id.slice(0,8)+'.json"');
   return send(await fs.readFile(path.join(storage,id,file)),200,file.endsWith('.png')?'image/png':'application/json; charset=utf-8',true);
  }
  const mime={'/':['index.html','text/html'],'/ui.css':['ui.css','text/css'],'/app.js':['app.js','text/javascript'],'/icons.js':['icons.js','text/javascript']};
  if(Object.hasOwn(mime,p))return send(await fs.readFile(path.join(import.meta.dirname,'web',mime[p][0])),200,mime[p][1]+'; charset=utf-8');
  return send({},404);
 }catch(e){return send({error:e.code==='ENOENT'?'文件暂不可用':e.message},400)}
});
server.on('error',async e=>{console.error(e.code==='EADDRINUSE'?'端口已占用，请使用已运行的实验台。':e.message);await browser.close();process.exit(1)});
server.listen(port,'127.0.0.1',()=>console.log('AgentProg Lab: http://127.0.0.1:'+port));
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{
 server.close();trial?.stop();await task;await browser.close();process.exit(0);
});


