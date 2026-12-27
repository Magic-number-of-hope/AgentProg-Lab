import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launchBrowser} from '../src/browser.mjs';
import {Desk, cases, steps, rule, target, rooms} from './engine.mjs';

let browser;
before(async()=>{browser=await launchBrowser()});
after(async()=>{await browser?.close()});
async function page(t,items=cases){
  const d=new Desk(browser,items);
  t.after(()=>d.close());
  return d.init();
}
const step=(desk,i,k,weak=false)=>desk.act(i,k,rule(i,k,desk.items,weak));

test('九条合成申请：逐步 DOM 验证，选择判定与人工标注分离',async t=>{
  const d=await page(t);
  assert.deepEqual(d.page.viewportSize(),{width:840,height:380});
  const refs=[];
  for(let i=0;i<cases.length;i++){
    for(let k=0;k<steps.length;k++){
      const c=await d.context(i,k);
      assert.deepEqual(c.request,cases[i]);
      assert.deepEqual(c.rooms,rooms);
      if(k===1){
        assert.equal(c.selected.room,'');
        assert.deepEqual(c.allowed,{op:'room',values:['A','B','C']});
        assert.ok(!JSON.stringify(c).includes('correct'));
        assert.ok(!JSON.stringify(c).includes('target'));
        refs.push(rule(i,k,cases,true).value);
      }
      assert.equal(await d.satisfied(i,k),false);
      await step(d,i,k);
      assert.equal(await d.satisfied(i,k),true);
    }
  }
  assert.equal(d.records.length,cases.length);
  assert.ok(d.records.every(r=>r.commits===1 && r.correct));
  assert.deepEqual(d.records.map(r=>r.room),cases.map(target));
  assert.equal(refs.filter((room,i)=>room===target(cases[i])).length,3);
  // Change the semantics, keeping the request ID. The rule must not use the rubric.
  assert.equal(rule(0,1,[{...cases[0],text:'6 人到场，要视频连线。'}]).value,'B');
  assert.equal(rule(0,1,[{...cases[0],text:'6 人到场，要视频连线和白板。'}]).value,'C');
});

test('中断后重放草稿而不是参考答案，关闭的编辑器不能直接操作',async t=>{
  const d=await page(t);
  for(let k=0;k<3;k++) await step(d,0,k,true);
  await d.hide();
  assert.equal(await d.satisfied(0,2),false);
  await assert.rejects(step(d,0,3),/编辑器已关闭/);
  await d.reopen(0,3);
  const c=await d.context(0,3);
  assert.equal(c.selected.name,cases[0].name);
  assert.equal(c.selected.room,'C');
  await step(d,0,3);
  await step(d,0,4);
  assert.equal(d.records[0].correct,false);
  assert.equal(d.records[0].room,'C');
  assert.equal(await d.satisfied(0,4),true);
});

test('隔离双浏览器，未核对重复提交计数，已核对只提交一次',async t=>{
  const [l,r]=await Promise.all([page(t),page(t)]);
  for(let k=0;k<5;k++) await Promise.all([step(l,0,k),step(r,0,k)]);
  if(!await r.satisfied(0,4))await step(r,0,4);
  await step(l,0,4);
  assert.deepEqual(l.records.map(v=>[v.commits,v.correct]),[[2,false]]);
  assert.deepEqual(r.records.map(v=>[v.commits,v.correct]),[[1,true]]);
});

test('页面只接受给定步骤的合法参数',async t=>{
  const d=await page(t);
  await assert.rejects(d.act(0,0,{op:'open',value:'R02'}),/动作与页面/);
  await step(d,0,0);
  await assert.rejects(d.act(0,1,{op:'name',value:'A'}),/动作与页面/);
  await assert.rejects(d.act(0,1,{op:'room',value:'D'}),/动作与页面/);
  await assert.rejects(step(d,0,4),/请先核对/);
  assert.deepEqual(d.records,[]);
});
