import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtemp, mkdir, writeFile, copyFile, rm} from 'node:fs/promises';
import {config, complete, probe} from '../lab/gateway.mjs';

// All endpoints and keys below are fixtures; deny network even if a test fails.
const fake = {
  LLM_MODEL:'qwen4-max',
  LLM_API_KEY:'local-fixture-credential',
  LLM_BASE_URL:'https://fixture.aliyuncs.com/compatible-mode/v1/'
};
const request = {system:'Just JSON',user:'{"exercise":1}'};
function isolate(t, handler=() => { throw Error('Unexpected model call'); }) {
  const old = Object.fromEntries(Object.keys(fake).map(k => [k, process.env[k]]));
  Object.assign(process.env, fake);
  t.after(() => {
    for (const [k,v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  return t.mock.method(globalThis,'fetch',handler);
}
function reply(content, usage) {
  return Response.json({choices:[{message:{content},finish_reason:'stop'}], usage});
}

test('网关：配置按源隔离，缺字段不拼接，不覆盖进程环境', async t => {
  const fetch = isolate(t);
  const dir = await mkdtemp(path.join(tmpdir(),'agentprog-gateway-'));
  t.after(() => rm(dir,{recursive:true, force:true}));
  const lab = path.join(dir,'code-win','lab');
  await mkdir(lab,{recursive:true});
  await mkdir(path.join(dir,'code'));
  const module = path.join(lab,'gateway.mjs');
  await copyFile(new URL('../lab/gateway.mjs',import.meta.url),module);
  const fixture = await import(pathToFileURL(module).href);
  for (const name of Object.keys(fake)) delete process.env[name];
  const port = process.env.PORT;
  const line = obj => Object.entries(obj).map(([k,v])=>k+'='+v).join('\n');
  assert.equal(fixture.config().ready,false);
  await writeFile(path.join(dir,'code','.env'),line({...fake,PORT:57654}));
  assert.deepEqual(fixture.config(), {ready:true, source:'code/.env', model:fake.LLM_MODEL, reason:''});
  assert.equal(process.env.PORT,port);
  assert.equal(process.env.LLM_API_KEY,undefined);
  const local = path.join(dir,'code-win','.env');
  await writeFile(local,'LLM_MODEL=other');
  assert.equal(fixture.config().ready,false);
  await writeFile(local,line({...fake, LLM_MODEL:'other'}));
  assert.equal(fixture.config().model,'other');
  Object.assign(process.env,fake);
  assert.equal(fixture.config().model,fake.LLM_MODEL);
  assert.equal(fetch.mock.callCount(),0);
});

test('网关：禁止外部明文、占位符、URL 内凭据或参数',async t => {
  const fetch = isolate(t);
  for(const v of ['http://host.invalid','https://example.com/v1','https://name:pass@host','https://host/?key=hidden']) {
    process.env.LLM_BASE_URL=v;
    assert.equal(config().ready,false);
    await assert.rejects(complete(request));
  }
  process.env.LLM_BASE_URL='http://127.0.0.1:4100/v1';
  assert.equal(config().ready,true);
  process.env.LLM_API_KEY='sk-xxx';
  assert.equal(config().ready,false);
  assert.equal(fetch.mock.callCount(),0);
});

test('网关：Qwen 关闭思考，围栏 JSON 与真实用量，不暴露附加字段',async t => {
  const fetch = isolate(t, async()=>reply('```json\n{"ok":true,"note":"discard"}\n```',
    {prompt_tokens:22,completion_tokens:4}));
  const result = await probe();
  assert.deepEqual(result.value,{ok:true});
  assert.equal(result.inputTokens,22);
  assert.equal(result.outputTokens,4);
  assert.ok(result.ms>=0);
  assert.equal(fetch.mock.callCount(),1);
  const [url,opts] = fetch.mock.calls[0].arguments;
  assert.equal(url.pathname,'/compatible-mode/v1/chat/completions');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Authorization,'Bearer '+fake.LLM_API_KEY);
  const payload = JSON.parse(opts.body);
  assert.equal(payload.temperature,0);
  assert.equal(payload.enable_thinking,false);
  assert.ok(!opts.body.includes(fake.LLM_API_KEY));
});

test('网关：DeepSeek 请求兼容，缺失用量为 null',async t => {
  const fetch = isolate(t,async()=>reply('{"intent":"network"}'));
  process.env.LLM_MODEL='deepseek-v4-flash';
  process.env.LLM_BASE_URL='https://api.deepseek.com/v1/chat/completions';
  const result=await complete(request);
  assert.deepEqual(result.value,{intent:'network'});
  assert.equal(result.inputTokens,null);
  assert.equal(result.outputTokens,null);
  const [url,opts] = fetch.mock.calls[0].arguments;
  assert.equal(url.pathname,'/v1/chat/completions');
  assert.deepEqual(JSON.parse(opts.body).thinking,{type:'disabled'});
});

test('网关：非法输出保留已产生的用量，异常脱敏，禁用自动重试',async t => {
  const fetch=isolate(t,async()=>reply(JSON.stringify({echo:fake.LLM_API_KEY}),{prompt_tokens:13,completion_tokens:8}));
  const safe = e => !e.message.includes(fake.LLM_API_KEY) && !e.message.includes('fixture.aliyuncs.com');
  await assert.rejects(complete(request), e=>safe(e) && e.inputTokens===13 && e.outputTokens===8);
  fetch.mock.mockImplementation(async()=>new Response(fake.LLM_API_KEY,{status:401}));
  await assert.rejects(probe(),e=>safe(e) && e.message.includes('401') && e.inputTokens===null);
  fetch.mock.mockImplementation(async()=>{throw Error(fake.LLM_BASE_URL + fake.LLM_API_KEY)});
  await assert.rejects(probe(),safe);
  await assert.rejects(complete({...request,signal:AbortSignal.abort()}),e=>safe(e)&&e.message.includes('已取消'));
  assert.equal(fetch.mock.callCount(),4);
});
