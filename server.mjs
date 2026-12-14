import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.APP_ORIGIN || 'http://localhost:'+port).origin;
const secure = origin.startsWith('https://');
const user = process.env.STUDIO_USER || 'admin';
const pw = process.env.STUDIO_PASSWORD || '';
if (pw.length < 14) throw Error('Set STUDIO_PASSWORD to a unique password of at least 14 characters.');
if (process.env.NODE_ENV === 'production' && !secure) throw Error('Production requires an HTTPS APP_ORIGIN.');
const salt = randomBytes(32);
const passwordHash = scryptSync(pw,salt,64);
delete process.env.STUDIO_PASSWORD;
const key = process.env.KIE_API_KEY || '';
const dir = resolve(process.env.DATA_DIR || './data');
mkdirSync(dir,{recursive:true,mode:0o700});
const statePath = resolve(dir,'studio.json');
let state = {jobs:[],prompts:[]};
try {state=JSON.parse(readFileSync(statePath,'utf8'));} catch(e){if(e.code!=='ENOENT') throw e;}
function save(){writeFileSync(statePath+'.tmp',JSON.stringify(state),{mode:0o600});renameSync(statePath+'.tmp',statePath);}
const sessions = new Map();
let attempts = [];
let generating = false;
const rates = {flash:{'480p':.0925,'720p':.205},standard:{'480p':.14,'720p':.315}};
const videoRates = {flash:{'480p':.0575,'720p':.1275},standard:{'480p':.085,'720p':.19}};
const terminal = new Set(['success','fail','submission_error','unknown']);
const mimeTypes = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/mp4':'m4a'};
const assets = new Map();
const cookieName = secure?'__Host-presela':'presela_local';
const hash = x=>createHash('sha256').update(x).digest('hex');
function sid(req){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);}
function session(req){const id=sid(req);if(!id)return null;const s=sessions.get(hash(id));if(!s||s.expires<Date.now()){sessions.delete(hash(id));return null;}return s;}
function makeCookie(val,age){return cookieName+'='+val+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age+(secure?'; Secure':'');}
function headers(res){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: blob: data:; media-src 'self' https: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
function fail(status,message){throw Object.assign(Error(message),{status});}
async function body(req,max=100_000){let length=0, chunks=[];for await(const chunk of req){length+=chunk.length;if(length>max)fail(413,'Upload or request is too large.');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString());}catch{fail(400,'Invalid JSON request.');}}
function providerError(data){const msg=String(data?.msg||data?.message||'Provider rejected the request.');return key?msg.replaceAll(key,'[redacted]').slice(0,300):msg.slice(0,300);}
async function kie(url,options={}){if(!key)fail(503,'KIE_API_KEY has not been configured on the server.');let response;try{response=await fetch(url,{...options,headers:{Authorization:'Bearer '+key,...options.headers},redirect:'error',signal:AbortSignal.timeout(45_000)});}catch{fail(502,'Kie connection failed or timed out. Check provider logs before retrying a generation.');}let data;try{data=await response.json();}catch{fail(502,'Kie returned an unexpected response.');}if(!response.ok||data.code!==200||data.success===false)fail(502,providerError(data));return data.data;}
function api(path,options){return kie('https://api.kie.ai/api/v1/'+path,options);}
function validHttps(value){try{return new URL(value).protocol==='https:';}catch{return false;}}
function cleanJobs(){return state.jobs.map(({taskId,...job})=>job);}
function quote(b){const model=b.model,res=b.resolution;if(!rates[model]?.[res])fail(400,'Choose a supported model and resolution.');const duration=Number(b.duration),count=Number(b.count);if(!Number.isInteger(duration)||duration<4||duration>30||!Number.isInteger(count)||count<1||count>5)fail(400,'Choose 4–30 seconds and 1–5 variations.');const ratio=b.ratio;if(!['9:16','16:9','1:1','4:3','3:4','21:9','adaptive'].includes(ratio))fail(400,'Invalid aspect ratio.');
const prompt=String(b.prompt||'').trim();if(!prompt||prompt.length>4000)fail(400,'Enter a prompt of 1–4000 characters.');
const refs=Array.isArray(b.refs)?b.refs:[];if(refs.length>50)fail(400,'Too many references.');
const groups={image:[],video:[],audio:[]};let refSeconds=0;for(const id of refs){const a=assets.get(id);if(!a||a.expires<Date.now())fail(400,'A reference expired. Upload it again.');groups[a.kind].push(a.url);if(a.kind==='video')refSeconds+=a.seconds;}
const limits=model==='flash'?[10,5,5]:[30,10,10];if(Object.values(groups).some((v,i)=>v.length>limits[i]))fail(400,'Too many references for this model.');
if(refSeconds>30)fail(400,'Reference video duration must total no more than 30 seconds.');
const estimate=groups.video.length?(duration+refSeconds)*videoRates[model][res]:duration*rates[model][res];
return {model,res,duration,count,ratio,prompt,groups,estimate,audio:b.audio===true};}
async function refreshJobs(){
const active=state.jobs.filter(j=>j.taskId&&!terminal.has(j.status));let changed=false;
await Promise.all(active.slice(0,20).map(async j=>{try{const d=await api('jobs/recordInfo?taskId='+encodeURIComponent(j.taskId));if(!d)return;const status=String(d.state||j.status);j.status=['waiting','queuing','generating','success','fail'].includes(status)?status:j.status;
if(Number.isFinite(d.progress))j.progress=Math.max(0,Math.min(100,d.progress));
if(j.status==='success'){try{const result=JSON.parse(d.resultJson||'{}');j.urls=(result.resultUrls||[]).filter(validHttps);}catch{j.urls=[];}if(!j.urls.length)j.note='Provider marked this complete but no output URL was returned.';}
if(j.status==='fail')j.note=String(d.failMsg||'Generation failed.').slice(0,300);
if(Number.isFinite(d.creditsConsumed))j.credits=d.creditsConsumed;changed=true;
}catch{/* Keep existing task status during temporary provider outages. */}}));if(changed)save();}
let refreshing=null;
async function route(req,res){
headers(res);const url=new URL(req.url,origin);const path=url.pathname;
if(req.method==='GET'&&['/','/app.js','/style.css'].includes(path)){const file=path==='/'?'index.html':path.slice(1);res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8'});return res.end(readFileSync(resolve(root,'public',file)));}
if(!path.startsWith('/api/'))return json(res,404,{error:'Not found.'});
if(req.method!=='GET'){if(req.headers.origin!==origin||req.headers['x-studio-request']!=='1'||!String(req.headers['content-type']||'').startsWith('application/json'))fail(403,'Untrusted request origin.');}
if(path==='/api/login'&&req.method==='POST'){attempts=attempts.filter(t=>Date.now()-t<15*60_000);if(attempts.length>=10)fail(429,'Too many attempts. Try again in 15 minutes.');attempts.push(Date.now());const b=await body(req,4096);const provided=String(b.password||'');if(provided.length>1024)fail(401,'Invalid login.');const candidate=scryptSync(provided,salt,64);if(!timingSafeEqual(candidate,passwordHash)||b.username!==user)fail(401,'Invalid username or password.');attempts=[];const old=sid(req);if(old)sessions.delete(hash(old));const token=randomBytes(32).toString('hex');sessions.set(hash(token),{expires:Date.now()+8*3600_000});for(const [id,s]of sessions)if(s.expires<Date.now())sessions.delete(id);res.setHeader('Set-Cookie',makeCookie(token,28800));return json(res,200,{ok:true});}
const s=session(req);if(!s)fail(401,'Sign in to continue.');
if(path==='/api/logout'&&req.method==='POST'){sessions.delete(hash(sid(req)));res.setHeader('Set-Cookie',makeCookie('',0));return json(res,200,{ok:true});}
if(path==='/api/session'&&req.method==='GET')return json(res,200,{user,configured:!!key});
if(path==='/api/state'&&req.method==='GET')return json(res,200,{jobs:cleanJobs(),prompts:state.prompts});
if(path==='/api/balance'&&req.method==='GET')return json(res,200,{credits:await api('chat/credit')});
if(path==='/api/refresh'&&req.method==='POST'){if(!refreshing)refreshing=refreshJobs().finally(()=>refreshing=null);await refreshing;return json(res,200,{jobs:cleanJobs()});}
if(path==='/api/prompts'&&req.method==='POST'){const b=await body(req);if(b.remove){state.prompts=state.prompts.filter(p=>p.id!==b.remove);}else{const name=String(b.name||'').trim().slice(0,80),prompt=String(b.prompt||'').trim().slice(0,4000);if(!name||!prompt)fail(400,'Enter a name and prompt.');if(state.prompts.length>=100)fail(400,'You have 100 saved prompts.');state.prompts.unshift({id:randomBytes(12).toString('hex'),name,prompt});}save();return json(res,200,{prompts:state.prompts});}
if(path==='/api/upload'&&req.method==='POST'){const b=await body(req,14_100_000);const ext=mimeTypes[b.type];if(!ext||typeof b.data!=='string')fail(400,'Unsupported media file.');const bytes=Buffer.from(b.data,'base64');if(!bytes.length||bytes.length>10_000_000)fail(400,'Files must be 10 MB or smaller.');const kind=b.type.split('/')[0],seconds=Number(b.seconds||0);if(kind==='video'&&(!Number.isFinite(seconds)||seconds<=0||seconds>30))fail(400,'Video reference must be 30 seconds or shorter.');const id=randomBytes(16).toString('hex');const form=new FormData();form.append('file',new Blob([bytes],{type:b.type}),id+'.'+ext);form.append('uploadPath','presela-studio/'+kind);form.append('fileName',id+'.'+ext);const d=await kie('https://kieai.redpandaai.co/api/file-stream-upload',{method:'POST',body:form});if(!validHttps(d?.downloadUrl))fail(502,'Upload returned an invalid URL.');for(const [a,v]of assets)if(v.expires<Date.now())assets.delete(a);assets.set(id,{url:d.downloadUrl,kind,seconds,expires:Date.now()+23*3600_000});return json(res,200,{id,kind,seconds,name:String(b.name||'Reference').slice(0,100)});}
if(path==='/api/generate'&&req.method==='POST'){if(generating)fail(409,'A batch is being submitted. Please wait.');if(!key)fail(503,'KIE_API_KEY is missing.');const b=await body(req),q=quote(b);if(b.confirm!==true)fail(400,'Confirm the estimated charge before generating.');if(state.jobs.filter(j=>!terminal.has(j.status)).length+q.count>20)fail(429,'Maximum 20 active tasks. Refresh and try again.');if(state.jobs.length+q.count>2000)fail(400,'History limit reached. Back up your history before starting another batch.');generating=true;try{const jobs=Array.from({length:q.count},()=>({id:randomBytes(12).toString('hex'),created:new Date().toISOString(),prompt:q.prompt,model:q.model,resolution:q.res,duration:q.duration,ratio:q.ratio,audio:q.audio,status:'submitting',estimate:q.estimate,urls:[]}));state.jobs.unshift(...jobs);save();await Promise.all(jobs.map(async j=>{try{const input={prompt:q.prompt,resolution:q.res,aspect_ratio:q.ratio,duration:q.duration,generate_audio:q.audio};if(Object.values(q.groups).some(v=>v.length)){input.omni_reference_task_type='reference';for(const [kind,arr]of Object.entries(q.groups))if(arr.length)input['reference_'+kind+'_urls']=arr;}const d=await api('jobs/createTask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:q.model==='flash'?'bytedance/seedance-2-5-flash':'bytedance/seedance-2-5',input})});if(!d?.taskId)throw Error('No task ID returned; verify Kie logs before retrying.');j.taskId=d.taskId;j.status='waiting';}catch(e){j.status='submission_error';j.note=e.message+' Check Kie logs before attempting again.';}}));save();return json(res,200,{jobs:cleanJobs()});}finally{generating=false;}}
return json(res,404,{error:'Unknown endpoint.'});}
for(const j of state.jobs)if(j.status==='submitting'){j.status='unknown';j.note='Server restarted while submitting. Check Kie logs before retrying.';}save();
const server=http.createServer((req,res)=>route(req,res).catch(e=>{if(!res.headersSent)json(res,e.status||500,{error:e.status?e.message:'Internal server error.'});else res.end();}));
server.requestTimeout=120_000;
server.listen(port,process.env.HOST||'0.0.0.0',()=>console.log('Presela Studio listening on '+port));
