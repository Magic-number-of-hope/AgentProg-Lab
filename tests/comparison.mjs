import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {serve} from '../src/server.mjs';
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'agentprog-compare-')),results=[];
try{
 for(const count of [6,12,24])for(let repeat=0;repeat<3;repeat++)for(const strategy of (repeat%2?['paperlike','hybrid']:['hybrid','paperlike'])){
 const app=await serve({port:0,store:path.join(tmp,`${count}-${repeat}-${strategy}`)});
 try{await app.engine.setup({count,strategy,driver:'offline'});let limit=count*8+20;const start=performance.now();while(app.engine.run.status!=='completed'&&limit-->0){await app.engine.step();assert.notEqual(app.engine.run.events.at(-1)?.type,'error')}
 const wallMs=performance.now()-start,r=app.engine.run;assert.ok(limit>0);assert.equal(r.completed.length,r.items.filter(i=>i.enabled).length);
 for(const i of r.items){const v=app.engine.data.records[i.id];if(!i.enabled){assert.equal(v,undefined);continue}assert.equal(v.owner,i.owner);assert.equal(v.priority,i.urgent?'high':'normal');assert.equal(v.commits,1)}
 results.push({count,repeat:repeat+1,strategy,passed:true,completed:r.completed.length,wallMs,...r.metrics});console.log(count,repeat+1,strategy,'passed');
 }finally{await app.close()}}
 const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)],summary=[];
 for(const count of [6,12,24])for(const strategy of ['paperlike','hybrid']){const a=results.filter(r=>r.count===count&&r.strategy===strategy);summary.push({count,strategy,runs:a.length,passed:a.filter(x=>x.passed).length,completed:a[0].completed,...Object.fromEntries(['actions','policyDecisions','controlDecisions','promptBytes','elapsedMs','wallMs','modelCalls'].map(k=>[k,median(a.map(x=>x[k]))]))})}
 await fs.writeFile(new URL('../reports/comparison.json',import.meta.url),JSON.stringify({generatedAt:new Date().toISOString(),scope:'Mechanism-level reference, not full AgentProg reproduction. Same compact context builder and rule action driver, actual browser. No real LLM calls. Three repeats per configuration, alternating order. Medians. wallMs includes screenshot and checkpoint writes, excludes configured automatic UI delays.',environment:{cpu:os.cpus()[0]?.model,node:process.version},summary,results},null,2));
}finally{await fs.rm(tmp,{recursive:true,force:true})}
