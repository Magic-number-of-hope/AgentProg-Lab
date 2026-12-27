import{spawn}from'node:child_process';import{existsSync}from'node:fs';import path from'node:path';
const root=path.resolve(import.meta.dirname,'..'),py=process.env.AGENTPROG_SETUP_PYTHON??(process.platform==='win32'?'python':'python3');
const run=(cmd,args)=>new Promise((resolve,reject)=>{const p=spawn(cmd,args,{cwd:root,stdio:'inherit'});p.on('error',reject);p.on('close',n=>n===0?resolve():reject(Error('依赖安装失败，退出码 '+n)))});
await run(py,['-m','venv',path.join(root,'.venv-official')]);await run(path.join(root,'.venv-official',process.platform==='win32'?'Scripts/python.exe':'bin/python'),['-m','pip','install','-r',path.join(root,'official/requirements.txt')]);console.log('官方核心独立运行环境已准备好。');
