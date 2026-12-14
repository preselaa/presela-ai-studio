const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../docs/index.html'),'utf8'),script=fs.readFileSync(path.join(__dirname,'../docs/preview.js'),'utf8');
let clicks=[];
class Node{
 constructor(tag='div',id=''){this.tag=tag;this.id=id;this.children=[];this.dataset={};this.hidden=false;this.value='';this.checked=false;this.attrs={};this.textContent='';this.events={};this.style={};this.classList={toggle(){},add(){},remove(){}};}
 append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
 replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
 insertBefore(node,before){node.remove();node.parent=this;const i=this.children.indexOf(before);if(i<0)this.children.push(node);else this.children.splice(i,0,node);}
 remove(){if(this.parent){const i=this.parent.children.indexOf(this);if(i>=0)this.parent.children.splice(i,1);this.parent=null;}}
 setAttribute(k,v){this.attrs[k]=v;}removeAttribute(k){delete this.attrs[k];if(k==='value')this.value=undefined;}
 addEventListener(k,f){this.events[k]=f;}showModal(){this.open=true;}close(){this.open=false;this.events.close?.();}focus(){}scrollIntoView(){}querySelector(){return new Node('button');}click(){if(this.tag==='a')clicks.push(this.download);return this.onclick?.();}
}
const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Node('div',m[1])]));
const $=id=>nodes.get(id);
for(const [k,v]of Object.entries({resolution:'480p',ratio:'9:16',duration:'10',count:'1',filter:'all','status-filter':'all','sort-history':'newest'}))$(k).value=v;
$('audio').checked=true;
const model={flash:new Node('input'),standard:new Node('input')};model.flash.value='flash';model.standard.value='standard';model.flash.checked=true;
const modes=['text','image','reference'].map(mode=>Object.assign(new Node('button'),{dataset:{mode}})),nav=['create','history','prompts'].map(view=>Object.assign(new Node('button'),{dataset:{view}})),pages=['create','history','prompts'].map(v=>$('view-'+v));
const document={body:new Node('body'),getElementById:$,createElement:t=>new Node(t),querySelectorAll:s=>s==='.page'?pages:s==='.nav'?nav:s==='.mode'?modes:[],querySelector:s=>s==='[name=model]:checked'?(model.standard.checked?model.standard:model.flash):model[s.includes('standard')?'standard':'flash'],addEventListener(){}};
const loc={hash:''},hist={pushState(a,b,h){loc.hash=h}},storage=new Map();
let jobs=[],requests=[],step=0;
const row=(status,progress,urls=[])=>({id:'12345678-1234-4123-8123-123456789abc',model_id:'flash-480p',mode:'text',prompt:'Product video',resolution:'480p',aspect_ratio:'9:16',duration_seconds:10,generate_audio:true,reference_asset_ids:[],estimated_usd:.925,status,provider_progress:progress,result_urls:urls,created_at:new Date().toISOString()});
const fetch=async(url,options={})=>{if(url.includes('/auth/v1/token'))return new Response(JSON.stringify({access_token:'test',refresh_token:'test',expires_in:3600,user:{id:'test'}}));if(url.includes('/auth/v1/logout'))return new Response(null);if(url==='https://example.test/download.mp4')return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'video/mp4'}});const b=JSON.parse(options.body);requests.push(b);let d={};switch(b.action){case 'status':d={connected:true};break;case 'state':d={generations:jobs,prompts:[],assets:[]};break;case 'generate':jobs=[row('waiting',null)];d={generations:jobs};break;case 'refresh':step++;jobs=[step===1?row('generating',52):row('success',100,['https://example.test/video.mp4'])];d={generations:jobs};break;case 'download':assert.equal(b.id,jobs[0].id);d={url:'https://example.test/download.mp4'};break;case 'save_prompt':d={prompt:{id:'p',name:b.name,prompt:b.prompt}};break;default:throw Error('Unexpected '+b.action);}return new Response(JSON.stringify(d));};
const ctx={document,location:loc,history:hist,window:{scrollTo(){},addEventListener(){},setInterval(){}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},crypto:require('node:crypto').webcrypto,Intl,URL,fetch,FormData,File,AbortSignal,WeakMap,setTimeout:(fn)=>{queueMicrotask(fn);return 1;},clearTimeout(){},console,navigator:{clipboard:{writeText:async()=>{}}}};
vm.createContext(ctx);vm.runInContext(script,ctx);
const run=s=>vm.runInContext(s,ctx);
const ev={preventDefault(){}};function find(node,pred){if(pred(node))return node;for(const child of node.children){const hit=find(child,pred);if(hit)return hit;}}
(async()=>{
 assert.equal($('connection-label').textContent,'Guest preview');
 await $('try-demo').onclick();assert.equal(requests.length,0);assert.ok(find($('latest-list'),n=>n.tag==='video'));await find($('latest-list'),n=>n.textContent==='↓ Download video').onclick();assert.ok(clicks.includes('presela-sample.mp4'));$('clear-demo').onclick();
 $('prompt').value='Draft';$('generate-form').onsubmit(ev);await $('approve-confirm').onclick();assert.equal($('nav-count').textContent,1);
 $('login-preview').onclick();$('username').value='test@example.com';$('password').value='mock';await $('login-form').onsubmit({preventDefault(){},target:$('login-form')});assert.equal($('connection-label').textContent,'Kie connected');
 $('prompt').value='Product video';$('generate-form').onsubmit(ev);assert.equal($('approve-confirm').textContent,'Confirm paid generation');await $('approve-confirm').onclick();assert.ok(find($('latest-list'),n=>n.textContent==='Waiting for provider'));
 $('new-brief').onclick();assert.equal($('prompt').value,'');$('prompt').value='Another prompt';await $('refresh').onclick();assert.ok(find($('latest-list'),n=>n.textContent==='52%'));assert.equal($('prompt').value,'Another prompt');await $('refresh').onclick();assert.ok(find($('latest-list'),n=>n.tag==='video'));await find($('latest-list'),n=>n.textContent==='↓ Download video').onclick();assert.ok(clicks.includes('presela-12345678-1.mp4'));
 $('status-filter').value='success';$('status-filter').onchange();assert.equal($('history-list').children.length,1);find($('history-list'),n=>n.textContent==='Edit & reuse ↗').onclick();assert.equal($('prompt').value,'Product video');
 $('prompt-name').value='Test';$('prompt-text').value='Product video';await $('prompt-form').onsubmit({preventDefault(){},target:$('prompt-form')});assert.ok(find($('saved-list'),n=>n.textContent==='Test'));
 assert.equal(requests.filter(x=>x.action==='generate').length,1);
 console.log('PASS — guest sample download, draft, mocked login, submission, provider progress, new prompt while generating, result download, filtering, reuse, cloud prompt save.');
})().catch(e=>{console.error(e);process.exitCode=1});
