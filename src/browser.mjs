import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
import path from 'node:path';
export function installedBrowser(){
 const env=process.env;
 if(env.BROWSER_PATH){
  if(!existsSync(env.BROWSER_PATH))throw Error('BROWSER_PATH 指向的浏览器不存在，请更正路径。');
  return env.BROWSER_PATH;
 }
 const roots=[env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean);
 const names=['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'];
 const choices=process.platform==='win32'?names.flatMap(n=>roots.map(r=>path.join(r,n))):
 ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge','/usr/bin/google-chrome','/usr/bin/chromium'];
 return choices.find(f=>existsSync(f));
}
export async function launchBrowser(){
 const executablePath=installedBrowser();
 return chromium.launch({headless:process.env.HEADLESS!=='false',...(executablePath?{executablePath}:{})});
}
export async function observe(page){
 return page.evaluate(()=>({url:location.pathname,text:document.body.innerText.slice(0,6500),elements:[...document.querySelectorAll('[data-agent]')].filter(e=>e.getClientRects().length).map(e=>({id:e.dataset.agent,tag:e.tagName,label:e.getAttribute('aria-label')||e.innerText,value:e.value||'',...(e.tagName==='SELECT'?{options:[...e.options].map(o=>({label:o.text,value:o.value}))}:{})}))}));
}
export async function perform(page,action){
 if(!action||!['click','fill','select','scroll'].includes(action.type))throw Error('动作类型不在白名单');
 if(action.type==='scroll'){await page.mouse.wheel(0,300);return}
 if(typeof action.target!=='string'||!/^[-a-zA-Z0-9_]+$/.test(action.target))throw Error('动作目标格式无效');
 const el=page.locator(`[data-agent="${action.target}"]`);
 if(await el.count()!==1)throw Error('目标不唯一或不存在：'+action.target);
 if(action.type==='click')await el.click({timeout:2500});
 if(action.type==='fill')await el.fill(String(action.value??''),{timeout:2500});
 if(action.type==='select')await el.selectOption(String(action.value),{timeout:2500});
}
