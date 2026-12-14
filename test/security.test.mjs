import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
test('private studio routes, session and prompt persistence',async()=>{
 const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const base='http://127.0.0.1:'+port,dir=mkdtempSync(join(tmpdir(),'presela-test-'));
 const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',APP_ORIGIN:base,NODE_ENV:'test',STUDIO_USER:'owner',STUDIO_PASSWORD:'test-only-password-1234',KIE_API_KEY:'',DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 try{
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited');}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('server timeout')),5000);t.unref();})]);
 const send=(path,data,cookie='',origin=base)=>fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Request':'1',Origin:origin,Cookie:cookie},body:JSON.stringify(data)});
 let r=await fetch(base+'/');assert.equal(r.status,200);assert.match(await r.text(),/Presela Studio/);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 for(const p of ['session','state','balance'])assert.equal((await fetch(base+'/api/'+p)).status,401);
 r=await send('login',{username:'owner',password:'wrong'});assert.equal(r.status,401);
 r=await send('login',{username:'owner',password:'test-only-password-1234'},'','https://evil.example');assert.equal(r.status,403);
 r=await send('login',{username:'owner',password:'test-only-password-1234'});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);const token=cookie.split(';')[0];
 r=await fetch(base+'/api/session',{headers:{Cookie:token}});assert.deepEqual(await r.json(),{user:'owner',configured:false});
 r=await send('prompts',{name:'Demo',prompt:'Show the product'},token);assert.equal(r.status,200);assert.equal((await r.json()).prompts[0].name,'Demo');
 r=await fetch(base+'/api/state',{headers:{Cookie:token}});assert.equal((await r.json()).prompts.length,1);
 r=await send('prompts',{name:'Cross site',prompt:'No'},token,'https://evil.example');assert.equal(r.status,403);
 r=await send('generate',{confirm:true},token);assert.equal(r.status,503);
 r=await send('logout',{},token);assert.equal(r.status,200);
 assert.equal((await fetch(base+'/api/state',{headers:{Cookie:token}})).status,401);
 }finally{child.kill();await once(child,'exit');rmSync(dir,{recursive:true,force:true});}
});
test('fails closed without a long password',async()=>{const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,STUDIO_PASSWORD:'short'},stdio:'ignore'});const [code]=await once(child,'exit');assert.notEqual(code,0);});
