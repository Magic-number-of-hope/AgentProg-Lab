// Server-only. Never merge a credential from one source with a URL from another.
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';

const files = ['code-win/.env', 'code/.env'];
const paths = [new URL('../.env', import.meta.url), new URL('../../code/.env', import.meta.url)];
const fields = ['LLM_MODEL','LLM_API_KEY','LLM_BASE_URL'];
const placeholder = /^(?:your[-_ ].*|<.*>|\$\{.*\}|(?:sk-)?(?:api[-_ ]?key|placeholder|test|example|x{3,}|change[-_ ]?me|replace[-_ ]?me))$|请填|替换|占位/i;

function settings() {
  let data = process.env;
  let source = '环境变量';
  const invalid = reason => ({info:{ready:false, model:'', source, reason}});
  for (let i=0; !fields.some(k => Object.hasOwn(data,k)); i++) {
    if (i >= files.length) {
      source = '未配置';
      return invalid('请在 code-win/.env 中配置 LLM_BASE_URL、LLM_MODEL、LLM_API_KEY。');
    }
    source = files[i];
    try { data = parseEnv(readFileSync(paths[i], 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') return invalid('无法读取模型配置，请检查文件格式与权限。');
      data = {};
    }
  }
  const [model, key, base] = fields.map(name => (data[name] || '').trim());
  if (!model || !key || !base || [model,key].some(s => placeholder.test(s))) {
    return invalid('模型配置为空或仍为示例值。请在同一配置源填写完整参数。');
  }
  if (!/^[\w./:@+-]{1,128}$/.test(model) || model.includes(key) || /^sk-/i.test(model) ||
      !/^[\x21-\x7E]+$/.test(key)) return invalid('模型名称或密钥格式不正确。');
  let url;
  try { url = new URL(base); }
  catch { return invalid('模型接口地址格式不正确。'); }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    return invalid('外部模型接口仅允许使用 HTTPS。');
  }
  if (url.username || url.password || url.search || url.hash || /[?#]/.test(base) ||
      /(^|\.)(?:example(?:\.(?:net|com|org))?|invalid|test)\.?$/i.test(url.hostname) ||
      /(?:^|\.)your[-_]/i.test(url.hostname)) {
    return invalid('请填写无凭据、参数或占位符的模型服务地址。');
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  if (!url.pathname.endsWith('/chat/completions')) {
    url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  }
  return {info:{ready:true,model,source,reason:''}, url, key};
}

export function config() { return settings().info; }

function failure(message, inputTokens=null, outputTokens=null) {
  return Object.assign(new Error(message), {inputTokens, outputTokens});
}
function tokens(n) { return Number.isSafeInteger(n) && n>=0 ? n : null; }
function statusMessage(status) {
  const info = {
    400:'请检查模型名称及请求参数', 401:'密钥无效或已过期',
    402:'账户额度不足', 403:'请检查模型访问权限', 404:'模型或接口路径不存在',
    429:'请检查配额或稍后再试'
  };
  return '模型接口 HTTP '+status+'，'+(info[status] || '请检查接口状态与配置')+'。';
}

export async function complete({system, user, signal}) {
  const {info, url, key} = settings();
  if (!info.ready) throw failure(info.reason);
  if (typeof system !== 'string' || typeof user !== 'string') throw failure('模型请求参数格式错误。');
  const body = {
    model:info.model, temperature:0, max_tokens:512, stream:false,
    messages:[{role:'system', content:system},{role:'user', content:user}]
  };
  // Provider-specific fields are not portable to arbitrary compatible APIs.
  if (/\.aliyuncs\.com$/i.test(url.hostname) && /^(?:qwen[34]|deepseek-v[34])/i.test(info.model)) {
    body.enable_thinking = false;
  } else if (url.hostname === 'api.deepseek.com' && /^deepseek-v4/i.test(info.model)) {
    body.thinking = {type:'disabled'};
  }
  const timeout = AbortSignal.timeout(45_000);
  const cancel = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const start = performance.now();
  let response, data;
  try {
    response = await fetch(url, {
      method:'POST', signal:cancel, redirect:'error',
      headers:{'Content-Type':'application/json', Authorization:'Bearer '+key},
      body:JSON.stringify(body)
    });
    if (response.ok) data = await response.json();
    else await response.body?.cancel();
  } catch {
    if (signal?.aborted) throw failure('模型请求已取消。');
    if (timeout.aborted) throw failure('模型响应超过 45 秒，已停止请求。');
    throw failure(response ? '模型响应格式异常或连接中断。' : '无法连接模型服务，请检查网络及接口配置。');
  }
  if (!response.ok) throw failure(statusMessage(response.status));
  const inputTokens = tokens(data?.usage?.prompt_tokens);
  const outputTokens = tokens(data?.usage?.completion_tokens);
  const choice = data?.choices?.[0];
  const raw = choice?.message?.content;
  let value;
  try {
    if (choice?.finish_reason === 'length' || typeof raw !== 'string') throw Error();
    const content = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
    value = JSON.parse(content);
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        JSON.stringify(value).includes(key) || JSON.stringify(value).includes(url.origin)) throw Error();
  } catch {
    throw failure('模型未返回有效的 JSON 对象，已停止本次决策。',inputTokens,outputTokens);
  }
  return {value,inputTokens,outputTokens,ms:Math.round(performance.now()-start)};
}

export async function probe() {
  const out = await complete({
    system:'仅返回 JSON 对象 {"ok":true}，不得包含其他内容。',
    user:'{"message":"hello"}'
  });
  if (out.value.ok !== true) throw failure('模型连通，但返回格式不符合测试要求。',out.inputTokens,out.outputTokens);
  // Never pass arbitrary probe response fields through to the browser.
  return {...out,value:{ok:true}};
}
