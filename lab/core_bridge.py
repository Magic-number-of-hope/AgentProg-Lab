"""One isolated AgentProg interpreter per arm.

Upstream compiles the fixed STP and executes its nodes. Only "browser_step()"
can be returned as a script. The JS parent owns the action, credentials,
browser and model protocol. This is a tool adapter, not an Android benchmark.
"""
import hashlib
import json
import logging
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

wire = sys.stdout
sys.stdout = sys.stderr  # reserve original stdout exclusively for JSONL
vendor = Path(__file__).resolve().parents[1] / "vendor" / "agentprog-official"
manifest = json.loads((vendor / "UPSTREAM.json").read_text(encoding="utf-8"))
for filename, expected in manifest["files"].items():
    if hashlib.sha256((vendor / filename).read_bytes()).hexdigest() != expected:
        raise SystemExit(12)

# Same bootstrap as official/runner.py: skip Android and terminal UI imports.
pkg = ModuleType("agentprog")
pkg.__path__ = [str(vendor / "agentprog")]
sys.modules["agentprog"] = pkg
for name, attr in [("agentprog.all_utils.fm", "FoundationModel"),
                   ("agentprog.all_utils.mobile_utils", "MobileAPI"),
                   ("agentprog.plan.tui.dashboard", "AgentLogVisualizer")]:
    stub = ModuleType(name)
    setattr(stub, attr, type(attr, (), {}))
    sys.modules[name] = stub

from agentprog.plan.code_exec.workflow.core import agentprog as upstream
from agentprog.plan.code_exec.workflow.workflow_prompts.workflow_prompt_set import StandardWorkflowPromptSet
from agentprog.plan.agentprog_utils import AgentProgParsedResponse
from agentprog.plan.workflow_utils import LLMQueryMode, WorkflowProgramCounterOperation as Op

logging.disable(logging.CRITICAL)
STEPS = ("打开申请", "匹配会议室", "填写申请人", "选择时段", "提交预约")
OPS = {"continue": Op.CONTINUE, "hold": Op.HOLD}
count = int(sys.argv[1])
local = sys.argv[2] == "local"
if not 1 <= count <= 100:
    raise SystemExit(13)
lines = [f"申请 {i+1}：{step}" for i in range(count) for step in STEPS]
history = ""
position = 0
pending = False
stats = {"codeGeneration": 0, "workflowStatusUpdate": 0, "localUpdate": 0}


def emit(data):
    wire.write(json.dumps(data, ensure_ascii=False) + "\n")
    wire.flush()


def ask(kind):
    index, pc = divmod(position, len(STEPS))
    emit({"kind": kind, "index": index, "pc": pc,
          "context": {"line": lines[position], "history": history}})
    raw = sys.stdin.readline()
    if not raw:
        raise SystemExit(14)
    return json.loads(raw)["result"]


def check_line(c):
    # Never advance if the interpreter silently exhausts HOLD retries.
    if c.workflow_context_lineno != position + 1 or c.description != lines[position]:
        raise SystemExit(15)


def prompt(agent_prog_context, **_):
    """Structured workflow pointer; the parent adds the current DOM observation."""
    ctx = agent_prog_context
    check_line(ctx.workflow_context)
    return json.dumps({"mode": ctx.llm_query_mode.name, "line": ctx.current_line})


def browser_step():
    global pending, history
    if not pending:
        raise SystemExit(16)
    pending = False
    summary = ask("execute")
    # Summary is data only. It is never interpolated into STP or Python code.
    history = (history + lines[position] + "：" + summary + "\n")[-400:]


def control():
    global position
    if pending:
        raise SystemExit(16)
    result = ask("control")
    if result not in OPS:
        raise SystemExit(17)
    if result == "continue":
        position += 1
    return result


def query(messages):
    global pending
    spec = json.loads(messages[0]["content"][0]["text"])
    if spec["line"] != lines[position]:
        raise SystemExit(15)
    if spec["mode"] == LLMQueryMode.CodeGeneration.name:
        stats["codeGeneration"] += 1
        if pending or ask("decision") != "ready":
            raise SystemExit(16)
        pending = True
        return "ready"
    if spec["mode"] != LLMQueryMode.WorkflowStatusUpdate.name or local:
        raise SystemExit(17)
    stats["workflowStatusUpdate"] += 1
    return control()


def parse(raw):
    if raw.mode == LLMQueryMode.CodeGeneration and raw.content == "ready":
        return AgentProgParsedResponse(mode=raw.mode, script="browser_step()", belief_state=history)
    if raw.mode == LLMQueryMode.WorkflowStatusUpdate and raw.content in OPS:
        return AgentProgParsedResponse(mode=raw.mode, wpc_op=OPS[raw.content], belief_state=history)
    raise SystemExit(18)


class LocalControl(upstream.AgentProgCore):
    def workflow_status_update(self, workflow_context, executor):
        check_line(workflow_context)
        if not workflow_context.exec_res_history[-1].is_exec_success:
            raise SystemExit(19)
        stats["localUpdate"] += 1
        self.belief_state.belief_state_str = history
        return OPS[control()]


if local:
    upstream.AgentProgCore = LocalControl

prompts = StandardWorkflowPromptSet(
    get_core_prompt=prompt,
    get_additional_info_for_code_generation=lambda *_: "",
    get_additional_info_for_workflow_status_update=lambda *_: "",
    get_images=lambda _: [], get_example_prompt=lambda: "",
    get_framework_prompt=lambda: "", response_parser=parse,
)
upstream.run_workflow(
    SimpleNamespace(cache_mode=False, use_belief_state=True, show_dashboard=False),
    query, "按申请要求预约校园会议室", "\n".join(lines), prompts,
    inject_global_vars={"browser_step": browser_step},
)
if position != len(lines) or pending:
    raise SystemExit(20)
emit({"kind": "done", "commit": manifest["commit"], **stats})
