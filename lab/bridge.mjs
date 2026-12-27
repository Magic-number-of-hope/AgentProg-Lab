import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const python = process.env.AGENTPROG_PYTHON ?? path.join(root, '.venv-official',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const script = path.join(import.meta.dirname, 'core_bridge.py');

// No inheritance of model credentials or Python startup options by the interpreter.
function pythonEnv(){
  const names = ['PATH','SystemRoot','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE',
    'APPDATA','LOCALAPPDATA','LANG','LC_ALL'];
  return Object.fromEntries(names.filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
}

function coreError(code) {
  if (code === 12) return Error('官方核心文件和 UPSTREAM.json 校验值不符，请恢复 vendor。');
  if (code === 15) return Error('官方核心执行位置不一致或重试次数超限，已停止。');
  if (code === 1) return Error('官方核心启动或运行失败，请在 code-win 执行 npm.cmd run setup:official 检查 Python 依赖。');
  return Error('官方核心未完成全部步骤（退出码 '+code+'）。');
}

/**
 * One child per arm. Decision payloads stay inside JS, never enter Python.
 * The child's control result drives the official WorkflowSystem, including HOLD.
 */
export class CoreBridge {
  constructor({count, local, onDecision, onExecute, onControl, signal}) {
    if (!Number.isInteger(count) || count < 1 || count > 100) throw Error('申请条数应为 1 到 100。');
    if (typeof local !== 'boolean' || [onDecision,onExecute,onControl].some(f=>typeof f!=='function'))
      throw Error('官方核心参数不完整。');
    Object.assign(this,{count,local,onDecision,onExecute,onControl,signal});
  }
  async run() {
    const {count,local,onDecision,onExecute,onControl,signal} = this;
    signal?.throwIfAborted();
    if (this.started) throw Error('同一执行器不可重复启动。');
    this.started = true;
    const child = spawn(python,['-I','-B','-u','-X','utf8',script,String(count),local?'local':'official'],{
      cwd:root, windowsHide:true, env:pythonEnv(), stdio:['pipe','pipe','ignore']
    });
    return new Promise((resolve,reject)=>{
      const input = createInterface({input:child.stdout,crlfDelay:Infinity});
      let stopped=false, busy=false, result, action, n=0, expected='decision', steps=0;
      const abort=()=>fail(signal.reason ?? new DOMException('实验已取消','AbortError'));
      function cleanup() {
        stopped=true;
        signal?.removeEventListener('abort',abort);
        input.close();
        child.stdin.destroy(); // also terminates a venv launcher's child on EOF
      }
      function fail(err) {
        if (stopped) return;
        cleanup();
        if (child.exitCode===null && child.pid) child.kill();
        reject(err);
      }
      signal?.addEventListener('abort',abort,{once:true});
      child.on('error',()=>fail(Error('找不到官方核心的 Python 环境，请在 code-win 执行 npm.cmd run setup:official。')));
      child.stdin.on('error',()=>fail(Error('官方核心输入通道已关闭。')));
      child.stdout.on('error',()=>fail(Error('官方核心输出通道已关闭。')));
      child.once('close',code=>{
        if (stopped) return;
        if (code!==0 || !result) return fail(coreError(code));
        cleanup();
        resolve(result);
      });
      input.on('line',async line=>{
        if (stopped) return;
        try {
          if (busy || result) throw Error('官方核心返回了无序事件。');
          busy=true;
          const {kind,index,pc,context,...meta}=JSON.parse(line);
          if (kind==='done') {
            if (expected!=='decision' || n!==count*5 || meta.codeGeneration!==steps ||
                meta.workflowStatusUpdate!==(local?0:steps) || meta.localUpdate!==(local?steps:0))
              throw Error('官方核心进度或计数不一致。');
            result=meta;
            return;
          }
          if (kind!==expected || index!==Math.floor(n/5) || pc!==n%5 || n>=count*5)
            throw Error('官方核心执行位置异常，已停止。');
          let reply;
          if (kind==='decision') {
            action=await onDecision({index,pc,context});
            expected='execute';
            reply='ready';
          } else if (kind==='execute') {
            const summary=await onExecute({index,pc,action});
            action=undefined;
            if (typeof summary!=='string') throw Error('执行器未返回动作摘要。');
            reply=summary.slice(0,400);
            expected='control';
          } else {
            reply=await onControl({index,pc,context});
            if (reply!=='continue' && reply!=='hold') throw Error('流程控制只允许 continue / hold。');
            if (reply==='continue') n++;
            steps++;
            expected='decision';
          }
          if (!stopped) child.stdin.write(JSON.stringify({result:reply})+'\n');
        } catch (err) {
          fail(err);
        } finally {
          busy=false;
        }
      });
    });
  }
}
