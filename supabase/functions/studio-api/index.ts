const ORIGIN = "https://preselaa.github.io";
const cors = {"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Vary":"Origin","Cache-Control":"no-store"};
const su = Deno.env.get("SUPABASE_URL") || "";
function keyFrom(name:string){try{return JSON.parse(Deno.env.get(name)||"{}").default||"";}catch{return "";}}
const adminKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||keyFrom("SUPABASE_SECRET_KEYS");
const publicKey=Deno.env.get("SUPABASE_ANON_KEY")||keyFrom("SUPABASE_PUBLISHABLE_KEYS");
const types:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","video/mp4":"mp4","video/quicktime":"mov","audio/mpeg":"mp3","audio/wav":"wav","audio/mp4":"m4a"};
const uuid=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const err=(status:number,message:string)=>Object.assign(new Error(message),{status});
function response(status:number,body:unknown){return new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});}
function adminHeaders(extra:Record<string,string>={}){return {apikey:adminKey,...(adminKey.startsWith("eyJ")?{Authorization:"Bearer "+adminKey}:{}),...extra};}
async function admin(path:string,init:RequestInit={},extra:Record<string,string>={}){
 const r=await fetch(su+path,{...init,headers:adminHeaders(extra),signal:AbortSignal.timeout(30_000)});
 if(!r.ok)throw err(502,"Private backend operation failed.");
 const t=await r.text();return t?JSON.parse(t):null;
}
const rest=(table:string,query="",method="GET",data?:unknown)=>admin("/rest/v1/"+table+(query?"?"+query:""),{method,...(data===undefined?{}:{body:JSON.stringify(data)})},{"Content-Type":"application/json","Prefer":"return=representation"});
async function authorize(req:Request){
 const bearer=req.headers.get("Authorization")||"";
 if(!bearer.startsWith("Bearer ")||!publicKey||!adminKey)throw err(401,"Sign in required.");
 const r=await fetch(su+"/auth/v1/user",{headers:{apikey:publicKey,Authorization:bearer},signal:AbortSignal.timeout(10_000)});
 if(!r.ok)throw err(401,"Sign in again.");
 const user=await r.json();
 if(!uuid(user.id)||!user.email||!user.email_confirmed_at||user.is_anonymous)throw err(403,"A verified approved email is required.");
 const rows=await rest("studio_members","email=eq."+encodeURIComponent(String(user.email).toLowerCase())+"&active=eq.true");
 if(!rows?.length)throw err(403,"This account is not approved for Presela Studio.");
 return {id:user.id,email:user.email,limit:Number(rows[0].daily_estimate_limit_usd)};
}
async function kie(path:string,init:RequestInit={}){
 const key=Deno.env.get("KIE_API_KEY");if(!key)throw err(503,"KIE_API_KEY is not configured.");
 const r=await fetch("https://api.kie.ai/api/v1/"+path,{...init,headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(20_000)});
 const d=await r.json().catch(()=>null);if(!r.ok||d?.code!==200)throw err(502,"Kie rejected the request or returned an unexpected response. Check provider logs before retrying.");return d.data;
}
const safeURL=(x:unknown)=>{try{return typeof x==="string"&&new URL(x).protocol==="https:";}catch{return false;}};
const own=(uid:string)=>"user_id=eq."+uid;
const states=["submitting","waiting","queuing","generating","success","fail","submission_error","unknown"];
const jobs=async(uid:string)=>rest("studio_generations",own(uid)+"&order=created_at.desc&limit=200");
async function signed(path:string){
 const d=await admin("/storage/v1/object/sign/studio-media/"+path,{method:"POST",body:JSON.stringify({expiresIn:86400})},{"Content-Type":"application/json"});
 const val=d?.signedURL??d?.signedUrl;
 if(typeof val!=="string")throw err(502,"Could not sign media.");
 const url=val.startsWith("/object/")?su+"/storage/v1"+val:new URL(val,su).href;
 if(new URL(url).origin!==new URL(su).origin||!safeURL(url))throw err(502,"Invalid storage URL.");
 return url;
}
function cleanText(v:unknown,max:number){return typeof v==="string"?v.trim().slice(0,max):"";}
async function upload(req:Request,uid:string){
 const declared=Number(req.headers.get("Content-Length")||0);if(declared>10_100_000)throw err(413,"File exceeds 10 MB.");
 const form=await req.formData();const file=form.get("file");
 if(!(file instanceof File)||!types[file.type]||file.size<1||file.size>10_000_000)throw err(400,"Use a supported media file up to 10 MB.");
 const kind=file.type.split("/")[0],seconds=kind==="image"?0:Number(form.get("seconds"));
 if(!Number.isFinite(seconds)||seconds<0||seconds>30||(kind==="video"&&seconds<2))throw err(400,"Media duration must be within the supported range.");
 const count=await rest("studio_assets",own(uid)+"&select=id&limit=1000");if(count.length>=1000)throw err(429,"Media library limit reached.");
 const id=crypto.randomUUID(),path=uid+"/"+id+"."+types[file.type];
 await admin("/storage/v1/object/studio-media/"+path,{method:"POST",body:file},{"Content-Type":file.type,"x-upsert":"false"});
 try {const rows=await rest("studio_assets","","POST",{id,user_id:uid,name:cleanText(file.name,150)||"Reference",kind,mime_type:file.type,size_bytes:file.size,duration_seconds:seconds,object_path:path});return rows[0];}catch(e){try{await admin("/storage/v1/object/studio-media/"+path,{method:"DELETE"});}catch{}throw e;}
}
async function generate(b:any,user:{id:string,limit:number}){
 if(!Deno.env.get("KIE_API_KEY"))throw err(503,"KIE_API_KEY is not configured.");
 if(b.confirm!==true||!uuid(b.batch_id))throw err(400,"Confirm the estimated generation cost.");
 const model=b.model,resolution=b.resolution,mode=b.mode,prompt=cleanText(b.prompt,4000),duration=Number(b.duration),count=Number(b.count);
 if(!["flash","standard"].includes(model)||!["480p","720p"].includes(resolution)||!["text","image","reference"].includes(mode)||!prompt||!Number.isInteger(duration)||duration<4||duration>30||!Number.isInteger(count)||count<1||count>5)throw err(400,"Invalid generation settings.");
 const ratio=b.ratio;if(!["9:16","16:9","1:1","4:3","3:4","21:9","adaptive"].includes(ratio))throw err(400,"Invalid aspect ratio.");
 const id=model+"-"+resolution;
 const models=await rest("studio_models","id=eq."+id+"&enabled=eq.true");if(!models.length)throw err(400,"Model unavailable.");
 const config=models[0],providers=await rest("studio_providers","id=eq.kie&enabled=eq.true");if(!providers.length)throw err(503,"Provider is disabled.");
 const ids=b.asset_ids||[];if(!Array.isArray(ids)||ids.length>50||!ids.every(uuid)||new Set(ids).size!==ids.length)throw err(400,"Invalid references.");
 let media:any[]=[];if(ids.length){const rows=await rest("studio_assets",own(user.id)+"&id=in.("+ids.join(",")+")");if(rows.length!==ids.length)throw err(403,"A reference is not owned by this account.");media=ids.map((v:string)=>rows.find((x:any)=>x.id===v));}
 if((mode==="text"&&media.length)||(mode==="image"&&(!media.length||media.length>2||media.some(x=>x.kind!=="image")))||(mode==="reference"&&!media.length))throw err(400,"References do not match generation mode.");
 const groups={image:media.filter(x=>x.kind==="image"),video:media.filter(x=>x.kind==="video"),audio:media.filter(x=>x.kind==="audio")};
 const limits=model==="flash"?[10,5,5]:[30,10,10];if(Object.values(groups).some((g,i)=>g.length>limits[i]))throw err(400,"Too many references for model.");
 const total=groups.video.reduce((sum,x)=>sum+Number(x.duration_seconds),0);
 if(total>30)throw err(400,"Video reference duration exceeds 30 seconds.");
 const rate=groups.video.length?Number(config.reference_usd_per_second):Number(config.output_usd_per_second);
 const estimate=Number((rate*(duration+total)).toFixed(6));
 // Client media metadata is not authoritative; reserve the full supported reference-video duration.
 const reserved=Number((rate*(duration+(groups.video.length?30:0))).toFixed(6));
 const input:Record<string,unknown>={prompt,resolution,duration,aspect_ratio:mode==="image"?"adaptive":ratio,generate_audio:b.audio===true};
 if(mode==="image"){input.first_frame_url=await signed(groups.image[0].object_path);if(groups.image[1])input.last_frame_url=await signed(groups.image[1].object_path);}
 if(mode==="reference"){input.omni_reference_task_type="reference";for(const [kind,items]of Object.entries(groups))if(items.length)input["reference_"+kind+"_urls"]=await Promise.all(items.map(x=>signed(x.object_path)));}
 let rows:any[];
 try{rows=await rest("rpc/studio_reserve_batch","","POST",{p_user:user.id,p_batch:b.batch_id,p_count:count,p_daily_limit:user.limit,p_payload:{model_id:id,mode,prompt,resolution,aspect_ratio:input.aspect_ratio,duration_seconds:duration,generate_audio:input.generate_audio,reference_asset_ids:ids,estimated_usd:estimate,reserved_usd:reserved}});}catch{throw err(409,"Batch already submitted or studio limit reached. Check history or your daily estimated budget.");}
 // Never automatically retry a paid request. A timeout can mean the provider accepted it.
 await Promise.all(rows.map(async j=>{
  let patch:Record<string,unknown>;
  try{const d=await kie("jobs/createTask",{method:"POST",body:JSON.stringify({model:config.provider_model_id,input})});if(typeof d?.taskId!=="string")throw err(502,"No task ID received.");patch={provider_task_id:d.taskId,status:"waiting"};}
  catch{patch={status:"unknown",error_message:"Submission uncertain. Check Kie logs before retrying; this may have been charged."};}
  await rest("studio_generations",own(user.id)+"&id=eq."+j.id,"PATCH",{...patch,updated_at:new Date().toISOString()});
 }));
 return jobs(user.id);
}
async function refresh(uid:string){
 const active=await rest("studio_generations",own(uid)+"&status=in.(waiting,queuing,generating)&provider_task_id=not.is.null&limit=20");
 if(!Deno.env.get("KIE_API_KEY"))return jobs(uid);
 await Promise.all(active.map(async(j:any)=>{if(Date.now()-Date.parse(j.updated_at)<10000)return;try{const d=await kie("jobs/recordInfo?taskId="+encodeURIComponent(j.provider_task_id));const patch:Record<string,unknown>={updated_at:new Date().toISOString()};if(states.includes(d?.state))patch.status=d.state;if(d?.state==="success")patch.provider_progress=100;else if(d?.state==="generating"&&typeof d.progress==="number"&&Number.isFinite(d.progress)&&d.progress>=0&&d.progress<100)patch.provider_progress=d.progress;else patch.provider_progress=null;if(d?.state==="success"){try{const parsed=JSON.parse(d.resultJson||"{}");patch.result_urls=Array.isArray(parsed.resultUrls)?parsed.resultUrls.filter(safeURL):[];}catch{patch.result_urls=[];}}if(d?.state==="fail")patch.error_message=cleanText(d.failMsg,300)||"Provider marked the task failed.";if(typeof d?.creditsConsumed==="number"&&Number.isFinite(d.creditsConsumed)&&d.creditsConsumed>=0)patch.credits_consumed=d.creditsConsumed;await rest("studio_generations",own(uid)+"&id=eq."+j.id,"PATCH",patch);}catch{/* Leave last known state untouched. */}}));
 return jobs(uid);
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return response(405,{error:"Use POST."});
 if(req.headers.get("Origin")&&req.headers.get("Origin")!==ORIGIN)return response(403,{error:"Untrusted origin."});
 try{
  const user=await authorize(req);
  if((req.headers.get("Content-Type")||"").startsWith("multipart/form-data"))return response(200,{asset:await upload(req,user.id)});
  if(Number(req.headers.get("Content-Length")||0)>100000)throw err(413,"Request too large.");
  const body=await req.json();const action=body.action;
  if(action==="status"){const p=await rest("studio_providers","id=eq.kie");return response(200,{connected:!!Deno.env.get("KIE_API_KEY")&&p[0]?.enabled===true,email:user.email,daily_estimate_limit_usd:user.limit});}
  if(action==="state"){const [generations,prompts,assets]=await Promise.all([jobs(user.id),rest("studio_prompts",own(user.id)+"&order=created_at.desc&limit=100"),rest("studio_assets",own(user.id)+"&order=created_at.desc&limit=100")]);return response(200,{generations,prompts,assets});}
  if(action==="balance")return response(200,{credits:await kie("chat/credit")});
  if(action==="generate")return response(200,{generations:await generate(body,user)});
  if(action==="refresh")return response(200,{generations:await refresh(user.id)});
  if(action==="download"){
   if(!uuid(body.id)||!Number.isInteger(body.index)||body.index<0)throw err(400,"Invalid video selection.");
   const rows=await rest("studio_generations",own(user.id)+"&id=eq."+body.id+"&status=eq.success&select=result_urls");
   const url=rows?.[0]?.result_urls?.[body.index];if(!safeURL(url))throw err(404,"Video result unavailable.");
   const link=await kie("common/download-url",{method:"POST",body:JSON.stringify({url})});
   if(!safeURL(link))throw err(502,"Provider did not return a valid download link.");
   return response(200,{url:link});
  }
  if(action==="save_prompt"){const name=cleanText(body.name,80),prompt=cleanText(body.prompt,4000);if(!name||!prompt)throw err(400,"Name and prompt are required.");const rows=await rest("studio_prompts",own(user.id)+"&select=id&limit=100");if(rows.length>=100)throw err(429,"Prompt library limit reached.");return response(200,{prompt:(await rest("studio_prompts","","POST",{user_id:user.id,name,prompt}))[0]});}
  if(action==="delete_prompt"&&uuid(body.id)){await rest("studio_prompts",own(user.id)+"&id=eq."+body.id,"DELETE");return response(200,{ok:true});}
  throw err(400,"Unsupported action.");
 }catch(e:any){return response(Number(e?.status)||500,{error:e?.status?String(e.message):"Private studio operation failed."});}
});
