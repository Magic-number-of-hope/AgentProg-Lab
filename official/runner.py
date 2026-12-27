"""Run the unchanged upstream execution core with browser tools over local RPC."""
import ast,json,os,sys,types,urllib.request,traceback,time,logging
from pathlib import Path
from types import SimpleNamespace
ROOT=Path(__file__).resolve().parents[1];VENDOR=ROOT/'vendor/agentprog-official'
# Skip the upstream package's eager Android pipeline import. Core files stay unchanged.
pkg=types.ModuleType('agentprog');pkg.__path__=[str(VENDOR/'agentprog')];sys.modules['agentprog']=pkg
for name,attr in [('agentprog.all_utils.fm','FoundationModel'),('agentprog.all_utils.mobile_utils','MobileAPI'),('agentprog.plan.tui.dashboard','AgentLogVisualizer')]:
 m=types.ModuleType(name);setattr(m,attr,type(attr,(),{}));sys.modules[name]=m
from agentprog.plan.code_exec.workflow.core import agentprog as upstream
from agentprog.plan.workflow_utils import WorkflowNodeType as Node,WorkflowProgramCounterOperation as Op,LLMQueryMode,grab_similar_nodes
from agentprog.plan.agentprog_utils import _parse_script_w_belief_state
from agentprog.plan.code_exec.workflow.workflow_prompts.workflow_prompt_set import StandardWorkflowPromptSet
from agentprog.plan.code_exec.workflow.workflow_prompts.core_prompts.cot_core_prompt_w_belief_state import get_cot_core_prompt_w_belief_state
from agentprog.plan.code_exec.workflow.workflow_prompts.additional_info_prompts import get_additional_info_for_code_generation_mobile,get_additional_info_for_workflow_status_update_mobile
logging.getLogger().setLevel(logging.ERROR)
BASE=os.environ['AGENTPROG_RPC_URL'];TOKEN=os.environ['AGENTPROG_RPC_TOKEN'];MODE=os.environ.get('AGENTPROG_VARIANT','official');DRIVER=os.environ.get('AGENTPROG_DRIVER','llm');started=time.monotonic();trace=[];active=None;MAX_CALLS=int(os.environ.get('AGENTPROG_MAX_CALLS','150'))
def rpc(route,data=None):
 req=urllib.request.Request(BASE+route,data=json.dumps(data or {},ensure_ascii=False).encode(),headers={'Content-Type':'application/json','X-AgentProg-Token':TOKEN})
 with urllib.request.urlopen(req,timeout=70) as r: return json.load(r)
class Browser:
 def __init__(self,items):self.items=items;self.index=-1
 def next_item(self):
  self.index+=1
  if self.index>=len(self.items):raise StopIteration()
  return self.items[self.index]
 def act(self,kind,target,value=''):
  return rpc('/act',{'type':kind,'target':target,'value':value})
ui=Browser(rpc('/items')['items'])
PLAN='''for each item in items:
    if item is enabled:
        open current item in browser
        fill current item owner
        select priority from current item urgency
        save current item and confirm result'''
FRAMEWORK='''Browser tools: ui.next_item() returns the next item, raises StopIteration at end. At the loop step assign item = ui.next_item(). At the condition step assign judge = item['enabled']. Each item has id, owner, urgent, enabled. ui.act(type, target, value='') executes one browser action. type is click/fill/select; target must be a visible observation element ID. Return executable code only under the prescribed Action field. Use only assignments to item, judge, result, iterator and calls to ui.next_item or ui.act. No imports, filesystem, networking, function/class definitions or arbitrary attributes. Handle a visible dismiss popup before continuing the requested step. Use the observed page as factual baseline. StopIteration means loop end, select break. Goal: enabled items only, correct owner and high priority for urgent, normal otherwise, save exactly once. Keep each narrative output section within 15 words. Do not repeat the task, variable list or browser observation. Keep the Plan short. The Action field must still contain all required code or one progress operation.'''
def validate_code(code):
 tree=ast.parse(code)
 for n in ast.walk(tree):
  if isinstance(n,(ast.Import,ast.ImportFrom,ast.For,ast.While,ast.If,ast.FunctionDef,ast.ClassDef,ast.With,ast.Try,ast.Raise,ast.Lambda,ast.Delete,ast.AugAssign,ast.NamedExpr,ast.ListComp,ast.GeneratorExp)):raise ValueError('Unsupported generated code construct')
  if isinstance(n,ast.Name) and n.id.startswith('_'):raise ValueError('Private names are unavailable')
  if isinstance(n,ast.Assign) and any(not isinstance(t,ast.Name) or t.id not in ['item','judge','result','iterator'] for t in n.targets):raise ValueError('Unsupported assignment target')
  if isinstance(n,ast.Attribute) and not (isinstance(n.value,ast.Name) and n.value.id=='ui' and n.attr in ['act','next_item']):raise ValueError('Unsupported attribute access')
  if isinstance(n,ast.Call) and not(isinstance(n.func,ast.Attribute) and isinstance(n.func.value,ast.Name) and n.func.value.id=='ui' and n.func.attr in ['act','next_item']):raise ValueError('Unsupported function call')
def parsed(raw):
 ans=_parse_script_w_belief_state(raw)
 if raw.mode==LLMQueryMode.CodeGeneration:validate_code(ans.script)
 if trace and trace[-1]['event']=='query':trace[-1]['action']=ans.script
 return ans
def additional(ctx,similar=None):
 global active
 active=ctx
 original=get_additional_info_for_code_generation_mobile(ctx,similar) if ctx.llm_query_mode==LLMQueryMode.CodeGeneration else get_additional_info_for_workflow_status_update_mobile(ctx)
 # Preserve upstream step retrieval, history and belief prompt, replacing only environment observations.
 original=original.replace('mobile.check','the observed page check')
 return original+'\nCurrent browser observation:\n'+json.dumps(rpc('/observe'),ensure_ascii=False)
def fixture_answer():
 # Deterministic test double for integration checks. NEVER a model performance result.
 c=active.workflow_context;line=c.description;v=c.global_vars;action='';kind=active.llm_query_mode
 if kind==LLMQueryMode.WorkflowStatusUpdate:
  last=c.exec_res_history[-1];action='break' if isinstance(last.error,StopIteration) else 'hold' if not last.is_exec_success else 'continue'
  if c.workflow_node_type==Node.CONDITION:action='continue' if v.get('judge') else 'break'
 else:
  obs=rpc('/observe');item=v.get('item',{})
  if 'dismiss' in [e['id'] for e in obs['elements']]:action="result = ui.act('click', 'dismiss')"
  elif c.workflow_node_type==Node.LOOP_FOR:action='item = ui.next_item()'
  elif c.workflow_node_type==Node.CONDITION:action="judge = item['enabled']"
  elif line.startswith('open'):action="result = ui.act('click', 'open-' + item['id'])"
  elif line.startswith('fill'):action="result = ui.act('fill', 'owner', item['owner'])"
  elif line.startswith('select'):action="result = ui.act('select', 'priority', 'high' if item['urgent'] else 'normal')"
  elif line.startswith('save'):action="result = ui.act('click', 'save')"
 return '\n'.join(['--- Observation ---','fixture','--- Thought ---','integration test double','--- Updated Belief State ---','fixture','--- Judgement ---','fixture','--- Plan ---','finish current step','--- Action ---',action])
attempts=0
def query(messages):
 global attempts
 attempts+=1
 if attempts>MAX_CALLS:raise SystemExit('Model call limit reached')
 begin=time.monotonic();mode=active.llm_query_mode.name
 if DRIVER=='fixture':answer=fixture_answer();usage=None
 else:
  res=rpc('/query',{'messages':messages});answer=res['text'];usage=res.get('usage')
 trace.append({'event':'query','mode':mode,'line':active.current_line,'inputBytes':len(json.dumps(messages,ensure_ascii=False).encode()),'elapsedMs':(time.monotonic()-begin)*1000,'usage':usage})
 return answer
prompt=StandardWorkflowPromptSet(get_core_prompt=get_cot_core_prompt_w_belief_state,get_framework_prompt=lambda:FRAMEWORK,get_example_prompt=lambda:'',response_parser=parsed,get_images=lambda _:[],get_additional_info_for_code_generation=additional,get_additional_info_for_workflow_status_update=additional)
class LocalControl(upstream.AgentProgCore):
 def workflow_status_update(self,c,executor):
  last=c.exec_res_history[-1];trace.append({'event':'localControl','line':c.description})
  def confirmed(op):
   # Counter advance must also invalidate a stale model recovery plan.
   self.belief_state.belief_state_str=json.dumps({'lastVerifiedStep':c.description,'status':'confirmed','instruction':'Follow the CURRENT workflow line. No pending recovery from the previous step.'})
   self.belief_state.plan='Execute only the current workflow line, using the latest browser observation.'
   return op
  if c.workflow_node_type==Node.LOOP_FOR:
   if isinstance(last.error,StopIteration):return confirmed(Op.BREAK)
   item=c.global_vars.get('item',{})
   valid=last.is_exec_success and 0<=ui.index<len(ui.items) and item==ui.items[ui.index] and ui.index==c.duplicate_context_id
   return confirmed(Op.CONTINUE) if valid else Op.HOLD
  if not last.is_exec_success:return Op.HOLD
  if c.workflow_node_type==Node.CONDITION:return confirmed(Op.CONTINUE if c.global_vars.get('item',{}).get('enabled') else Op.BREAK)
  item=c.global_vars.get('item');ok=rpc('/verify',{'line':c.description,'item':item})['ok']
  return confirmed(Op.CONTINUE) if ok else Op.HOLD
if MODE=='local':upstream.AgentProgCore=LocalControl
status='completed';error=None
try:
 config=SimpleNamespace(cache_mode=False,use_belief_state=True,show_dashboard=False)
 upstream.run_workflow(config,query,'Process all enabled work items: open, fill owner, choose urgent priority, save exactly once.',PLAN,prompt,inject_global_vars={'items':ui.items,'ui':ui})
except BaseException as e:status='error';error=str(e)
finally:
 if attempts>MAX_CALLS:status='error';error='Model call limit reached'
 result={'variant':MODE,'driver':DRIVER,'status':status,'error':error,'wallMs':(time.monotonic()-started)*1000,'trace':trace,'upstreamCommit':json.loads((VENDOR/'UPSTREAM.json').read_text())['commit']}
 Path(os.environ['AGENTPROG_RESULT_PATH']).write_text(json.dumps(result,ensure_ascii=False,indent=2))
