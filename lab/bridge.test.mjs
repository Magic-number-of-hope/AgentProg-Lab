import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CoreBridge} from './bridge.mjs';

const {commit}=JSON.parse(await readFile(new URL('../vendor/agentprog-official/UPSTREAM.json',import.meta.url),'utf8'));
const defaults={
  count:1,local:false,onDecision:()=>({op:'open',value:'R01'}),
  onExecute:()=> '已执行',onControl:()=> 'continue'
};

for(const local of [false,true]) {
  test((local?'local':'upstream')+' uses official STP traversal including HOLD and 2 items',async()=>{
    let last='', decisionCount=0, executionCount=0, controlCount=0;
    const order=[],sentinel={op:'name',value:'字符串数据，不能解释为代码',notSerializable:1n};
    const result=await new CoreBridge({
      count:2,local,
      async onDecision({index,pc,context}){
        assert.ok(context.line.startsWith('申请 '+(index+1)+'：'));
        assert.ok(context.history.endsWith(last));
        assert.ok(context.history.length<=400);
        assert.equal(executionCount,controlCount);
        order.push(index*5+pc);
        decisionCount++;
        return sentinel;
      },
      onExecute({index,pc,action}){
        assert.equal(action,sentinel); // not round-tripped through Python
        assert.equal(++executionCount,decisionCount);
        last='已执行 '+index+'/'+pc+' '+'测'.repeat(50)+'\n';
        return last.trimEnd();
      },
      onControl({index,pc,context}){
        assert.equal(++controlCount,executionCount);
        assert.equal(index*5+pc,order.at(-1));
        assert.ok(context.history.endsWith(last));
        assert.ok(context.history.length<=400);
        return controlCount===5?'hold':'continue';
      }
    }).run();
    assert.deepEqual(order,[0,1,2,3,4,4,5,6,7,8,9]);
    assert.deepEqual(result,{commit,codeGeneration:11,workflowStatusUpdate:local?0:11,localUpdate:local?11:0});
  });
}

test('callback error propagates exactly once; no hidden retransmission',async()=>{
  let calls=0;
  const bridge=new CoreBridge({...defaults,onExecute(){calls++;throw Error('页面与申请人不符')}});
  await assert.rejects(bridge.run(),/页面与申请人不符/);
  assert.equal(calls,1);
  await assert.rejects(bridge.run(),/重复启动/);
});

test('cancellation even while a decision is pending',async()=>{
  const controller=new AbortController();
  const bridge=new CoreBridge({...defaults,signal:controller.signal,onDecision(){
    setImmediate(()=>controller.abort());
    return new Promise(()=>{});
  }});
  await assert.rejects(bridge.run(),{name:'AbortError'});
});

test('control rejects unexpected instruction',async()=>{
  await assert.rejects(new CoreBridge({...defaults,onControl:()=> 'jump'}).run(),/continue/);
  assert.throws(()=>new CoreBridge({...defaults,count:0}),/条数/);
});
