import {spawn} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
const url='http://127.0.0.1:4175/';
const server=spawn(process.execPath,['lab/server.mjs'],{stdio:'inherit'});
server.on('exit',code=>process.exit(code||0));
for(let i=0;i<80;i++){
 try{
  const data=await (await fetch(url+'api/meta',{signal:AbortSignal.timeout(1000)})).json();
  if(data.modes?.E){spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).unref();break}
 }catch{}
 await sleep(250)
}
