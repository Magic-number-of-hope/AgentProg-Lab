import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import http from 'node:http';import {spawn} from 'node:child_process';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';import {serve} from '../src/server.mjs';import{observe,perform}from'../src/browser.mjs';
const root=path.resolve(import.meta.dirname,'..'),fixture=process.argv.includes('--fixture');
if(!fixture&&!(process.env.LLM_BASE_URL&&process.env.LLM_API_KEY&&process.env.LLM_MODEL))throw Error('请先在 code/.env 配置同一个真实模型的 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL；fixture 仅验证接线，不能作为论文结果。');
if(!fixture){let endpoint;try{endpoint=new URL(process.env.LLM_BASE_URL)}catch{throw Error('LLM_BASE_URL 必须为有效接口地址')}if(!['http:','https:'].includes(endpoint.protocol)||endpoint.hostname.endsWith('.example'))throw Error('LLM_BASE_URL 仍是占位符，请填写密钥所属服务的真实 Base URL');}
const counts=(process.env.OFFICIAL_COUNTS??'6').split(',').map(Number),repeats=Number(process.env.OFFICIAL_REPEATS??'1'),maxCalls=Number(process.env.OFFICIAL_MAX_CALLS??(fixture?1000:150)),results=[];
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'agentprog-official-'));const maxTotalCalls=Number(process.env.OFFICIAL_MAX_TOTAL_CALLS??200);let spentCalls=0;
if(counts.some(n=>!Number.isInteger(n)||n<1||n>100)||!Number.isInteger(repeats)||repeats<1||repeats>10||!Number.isInteger(maxCalls)||maxCalls<1||maxCalls>2000)throw Error('测试参数不在支持范围内');
try{for(const count of counts)for(let repeat=0;repeat<repeats;repeat++)for(const variant of ((repeat+counts.indexOf(count))%2?['local','official']:['official','local'])){
 const app=await serve({port:0,store:path.join(tmp,`${count}-${repeat}-${variant}`)});let rpc,child,actions=0,requests=0;const token=randomUUID(),file=path.join(tmp,`${count}-${repeat}-${variant}.json`);
 try{await app.engine.setup({count});await app.engine.pageReady();
 const started=performance.now();rpc=http.createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');try{
 if(req.headers['x-agentprog-token']!==token){res.statusCode=403;return res.end('{}')}
 let body='';for await(const chunk of req){body+=chunk;if(body.length>2e6)throw Error('Request limit')};const b=JSON.parse(body||'{}');let result;
 if(req.url==='/items')result={items:app.engine.run.items};
 else if(req.url==='/observe')result=await observe(app.engine.page);
 else if(req.url==='/act'){await perform(app.engine.page,b);await app.engine.page.waitForTimeout(100);actions++;result=await observe(app.engine.page)}
 else if(req.url==='/verify'){
 const {line,item}=b;let ok=false;if(item){if(line.startsWith('open'))ok=await app.engine.page.locator(`[data-editing="${item.id}"]`).count()>0;
 if(line.startsWith('fill'))ok=await app.engine.page.locator('[data-agent="owner"]').inputValue()===item.owner;
 if(line.startsWith('select'))ok=await app.engine.page.locator('[data-agent="priority"]').inputValue()===(item.urgent?'high':'normal');
 if(line.startsWith('save')){const v=app.engine.data.records[item.id];ok=Boolean(v&&v.owner===item.owner&&v.priority===(item.urgent?'high':'normal'))}}
 result={ok};}
 else if(req.url==='/query'){
 if(fixture)throw Error('Fixture must not call model gateway');if(requests>=maxCalls||spentCalls>=maxTotalCalls)throw Error('Model call budget reached');requests++;spentCalls++;console.log(JSON.stringify({event:'request',count,repeat:repeat+1,variant,request:requests,total:spentCalls}));
 const response=await fetch(process.env.LLM_BASE_URL.replace(/\/$/,'')+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+process.env.LLM_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.LLM_MODEL,messages:b.messages,temperature:0,max_tokens:Number(process.env.OFFICIAL_MAX_OUTPUT_TOKENS??2048)}),signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error('模型接口 HTTP '+response.status);const data=await response.json();console.log(JSON.stringify({event:'response',variant,request:requests,usage:data.usage??null,finishReason:data.choices?.[0]?.finish_reason}));const text=data.choices?.[0]?.message?.content;if(typeof text!=='string')throw Error('模型输出缺少文本');result={text,usage:data.usage??null};}
 else throw Error('Unknown route');res.end(JSON.stringify(result));
 }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.message}))}});
 await new Promise(r=>rpc.listen(0,'127.0.0.1',r));
 const py=process.env.AGENTPROG_PYTHON??path.join(root,'.venv-official',process.platform==='win32'?'Scripts/python.exe':'bin/python');let stderr='';
 await new Promise((resolve,reject)=>{child=spawn(py,[path.join(root,'official/runner.py')],{cwd:root,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1',AGENTPROG_RPC_URL:`http://127.0.0.1:${rpc.address().port}`,AGENTPROG_RPC_TOKEN:token,AGENTPROG_VARIANT:variant,AGENTPROG_DRIVER:fixture?'fixture':'llm',AGENTPROG_RESULT_PATH:file,AGENTPROG_MAX_CALLS:String(maxCalls)},stdio:['ignore','ignore','pipe']});child.stderr.on('data',s=>{stderr=(stderr+s).slice(-10000)});const timer=setTimeout(()=>{child.kill('SIGTERM');reject(Error('官方核心运行超时'))},Number(process.env.OFFICIAL_TIMEOUT_MS??600000));child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('官方核心启动失败：'+stderr))})});
 const result=JSON.parse(await fs.readFile(file,'utf8'));const items=app.engine.run.items,records=app.engine.data.records;const passed=items.every(i=>!i.enabled?!records[i.id]:records[i.id]?.owner===i.owner&&records[i.id]?.priority===(i.urgent?'high':'normal')&&records[i.id]?.commits===1);const trace=result.trace;
 results.push({...result,count,repeat:repeat+1,actions,passed:passed&&result.status==='completed',completed:Object.keys(records).length,totalWallMs:performance.now()-started,modelCalls:requests,usageKnown:!fixture&&trace.filter(t=>t.event==='query').every(t=>t.usage)&&trace.filter(t=>t.event==='query').length===requests,inputTokens:trace.reduce((n,t)=>n+(t.usage?.prompt_tokens??0),0),outputTokens:trace.reduce((n,t)=>n+(t.usage?.completion_tokens??0),0),actionQueries:trace.filter(t=>t.mode==='CodeGeneration').length,controlQueries:trace.filter(t=>t.mode==='WorkflowStatusUpdate').length,records});console.log(count,variant,passed?'PASS':'FAIL',fixture?'TEST DOUBLE':'REAL MODEL');
 if(fixture){assert.ok(passed&&result.status==='completed','官方核心集成检查未完成全部工单：'+result.status);if(variant==='official')assert.ok(trace.some(t=>t.mode==='WorkflowStatusUpdate'));else assert.ok(!trace.some(t=>t.mode==='WorkflowStatusUpdate'));}
 }catch(e){if(!(results.at(-1)?.count===count&&results.at(-1)?.repeat===repeat+1&&results.at(-1)?.variant===variant))results.push({count,repeat:repeat+1,variant,passed:false,error:e.message,modelCalls:requests});if(fixture)throw e;}finally{child?.kill();if(rpc)await new Promise(r=>rpc.close(r));await app.close()}
 }
}finally{
 await fs.mkdir(path.join(root,'reports'),{recursive:true});await fs.writeFile(path.join(root,'reports',process.env.OFFICIAL_REPORT_NAME??(fixture?'official-integration.json':'official-windows-'+Date.now()+'.json')),JSON.stringify({generatedAt:new Date().toISOString(),kind:fixture?'integration-only-test-double':'real-model-same-task-comparison',scope:'Unmodified official execution core, shared fixed STP, browser DOM adapter and constrained script toolset. Local variant changes only status update. Excludes STP generation, mobile environment, vision and grounding models. Not full original benchmark reproduction.',model:fixture?null:process.env.LLM_MODEL,parameters:{temperature:0,maxOutputTokens:Number(process.env.OFFICIAL_MAX_OUTPUT_TOKENS??2048),thinking:'provider default',counts,repeats,maxCalls,maxTotalCalls},totalModelCalls:spentCalls,results},null,2));await fs.rm(tmp,{recursive:true,force:true});
}
