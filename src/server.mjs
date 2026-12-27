import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {Engine} from './engine.mjs';
try{process.loadEnvFile()}catch{}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function serve({port=Number(process.env.PORT||4174),store=path.join(root,'.runtime')}={}){
 let engine;const server=http.createServer(async(req,res)=>{
  const send=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  try{const url=new URL(req.url,'http://localhost');
   if(req.method==='POST'){
    if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`)return send({error:'拒绝跨站请求'},403);
    let raw='';for await(const c of req){raw+=c;if(raw.length>100000)throw Error('请求过大')}const body=JSON.parse(raw||'{}');
    if(url.pathname==='/api/setup')await engine.setup(body);
    else if(url.pathname==='/api/start')await engine.start();
    else if(url.pathname==='/api/pause')engine.pause();
    else if(url.pathname==='/api/step')await engine.step();
    else if(url.pathname==='/api/fault-used'){engine.data.faultUsed=true;await engine.persist();}
    else if(url.pathname==='/api/save')return send(await engine.saveRecord(body));
    else return send({error:'未知接口'},404);return send({ok:true});
   }
   if(url.pathname==='/api/state')return send({run:engine.run,data:engine.data,busy:engine.busy,auto:engine.auto,modelConfigured:Boolean(process.env.LLM_API_KEY&&process.env.LLM_MODEL&&process.env.LLM_BASE_URL)});
   if(url.pathname==='/api/official-comparison')return send(JSON.parse(await fs.readFile(path.join(root,'reports/official-comparison.json'),'utf8')));
   if(url.pathname==='/api/comparison')return send(JSON.parse(await fs.readFile(path.join(root,'reports/comparison.json'),'utf8')));
   if(url.pathname==='/api/export'){res.setHeader('Content-Disposition','attachment; filename="agentprog-run.json"');return send({run:engine.run,data:engine.data})}
   const name=url.pathname==='/'?'index.html':url.pathname==='/workspace'?'workspace.html':url.pathname==='/style.css'?'style.css':url.pathname==='/app.js'?'app.js':null;
   if(url.pathname==='/screen.png'){const b=await fs.readFile(path.join(store,'screen.png'));res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});return res.end(b)}
   if(!name)return send({error:'Not found'},404);
   res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css':'text/javascript','Cache-Control':'no-store'});res.end(await fs.readFile(path.join(root,'public',name)));
  }catch(e){send({error:e.message},400)}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)});
 const actual=server.address().port;engine=new Engine(store,`http://127.0.0.1:${actual}`);await engine.init();
 return{engine,port:actual,close:async()=>{await engine.close();await new Promise(r=>server.close(r))}};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const app=await serve();console.log(`AgentProg Browser Lab: http://127.0.0.1:${app.port}`);for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await app.close();process.exit()});
}
