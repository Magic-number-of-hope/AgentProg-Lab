export const steps=[{id:'open',label:'打开当前工单'},{id:'owner',label:'填写负责人'},{id:'priority',label:'根据紧急程度选择优先级'},{id:'save',label:'提交并确认结果'}];
export function makeItems(n=6){return Array.from({length:n},(_,i)=>({id:`T${String(i+1).padStart(3,'0')}`,title:['登录异常','报表更新','采购审批'][i%3]+` #${i+1}`,owner:['尹同学','王同学','潘同学'][i%3],urgent:i%3===0,enabled:i%5!==4}));}
export function nextPC(run){let index=run.index,pc=run.pc+1;if(pc===steps.length){index++;pc=0}return{index,pc}}
export function contextFor(run,observation){
 const item=run.items[run.index];
 const base={goal:'依次处理启用工单，按输入填写负责人，紧急工单设高优先级，其余设普通，保存后确认。',current:steps[run.pc],variables:{item},observation};
 if(run.strategy==='reference')return{...base,plan:steps,allItems:run.items,history:run.events};
 return{...base,history:run.events.filter(e=>e.index===run.index).slice(-2),sameStepReference:run.events.filter(e=>e.pc===run.pc&&e.type==='success').slice(-1).map(e=>({step:e.step,result:e.result}))};
}
export function ruleAction(ctx){
 const {current,variables:{item},observation:o}=ctx;
 if(o.elements.some(e=>e.id==='dismiss'))return{type:'click',target:'dismiss'};
 switch(current.id){case'open':return{type:'click',target:'open-'+item.id};case'owner':return{type:'fill',target:'owner',value:item.owner};case'priority':return{type:'select',target:'priority',value:item.urgent?'high':'normal'};case'save':return{type:'click',target:'save'};default:throw Error('未知步骤')}
}
export function freshRun(options={}){const n=Number(options.count??6);if(!Number.isInteger(n)||n<1||n>100)throw Error('工单数量必须为1到100');if(!['hybrid','paperlike','reference'].includes(options.strategy??'hybrid'))throw Error('未知执行策略');if(!['offline','llm'].includes(options.driver??'offline'))throw Error('未知决策模式');return{id:crypto.randomUUID(),strategy:options.strategy??'hybrid',driver:options.driver??'offline',items:makeItems(n),index:0,pc:0,status:'ready',events:[],startedAt:Date.now(),completed:[],metrics:{actions:0,policyDecisions:0,controlDecisions:0,modelCalls:0,promptBytes:0,maxPromptBytes:0,inputTokens:0,outputTokens:0,usageKnown:true,recoveries:0,elapsedMs:0},retries:0};}
