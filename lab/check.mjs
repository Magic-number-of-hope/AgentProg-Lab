import {launchBrowser} from '../src/browser.mjs';
import {Trial,options} from './experiment.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const browser=await launchBrowser();
const check=async(left,right,count,fault='none',schedule='parallel',manual=false)=>{
 const trial=new Trial(options({left,right,count,fault,schedule,pace:0}),browser);
 const done=trial.run(manual);
 if(manual){
  for(let k=0;k<300&&!trial.snapshot().canStep&&trial.active;k++)await wait(40);
  assert.ok(trial.snapshot().canStep);assert.deepEqual(trial.s.lanes.map(l=>l.metrics.actions),[1,1]);
  trial.resume();
 }
 await done;
 const report=JSON.parse(await fs.readFile(path.join(trial.dir,'report.json')));
 console.log(report.id,left,right,count,fault,schedule);
 for (const l of report.lanes){
  const m=l.metrics;
  console.log(l.code,l.status,l.phase,'steps/actions/decision/control/correct/duplicates/recovery',m.steps,m.actions,m.actionDecisions,m.controlDecisions,m.correct,m.duplicates,m.recovered);
  assert.equal(m.calls,0);assert.equal(m.input,0);assert.equal(m.output,0);
  if(l.code==='B'&&fault==='editor'){assert.equal(l.status,'error');assert.equal(m.steps,3);continue}
  assert.equal(l.status,'done');assert.ok(l.core.commit);assert.equal(m.steps,count*5);
  if(l.code==='R'){assert.ok(m.correct<count);continue}
  const dup=l.code==='C'&&fault==='commit'?1:0;
  assert.equal(m.duplicates,dup);assert.equal(m.correct,count-dup);
  assert.equal(m.controlDecisions,l.code==='A'?count*5:0);assert.equal(m.actionDecisions,l.code==='E'?count:count*5+dup);
 }
 for(const f of report.frames)for(const l of f.lanes)if(l.snap)await fs.access(path.join(trial.dir,l.snap));
};
try{
 await check('A','E',1,'none','parallel',true);
 await check('A','B',3,'none','left');
 await check('B','C',1,'editor');
 await check('C','D',1,'commit');
 await check('D','E',3,'none','right');
 await check('R','E',3);
 await check('A','E',3);
 console.log('PASS, offline, no API requests');
}finally{await browser.close()}
