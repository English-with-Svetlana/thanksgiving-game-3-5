import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {decodeImage,loadImage} from '../src/loading.js';
const settle=async()=>{for(let i=0;i<60;i++)await Promise.resolve();};
class Element{
 constructor(){this.children=[];this.attributes={};this.style={};this.hidden=true;this.complete=true;this.naturalWidth=940;this.disabled=false;this.decodeCount=0;this.classList={add(){},remove(){}};}
 set textContent(v){this.text=v;this.children=[];}get textContent(){return this.text||'';}
 addEventListener(name,fn){this.listeners=this.listeners||{};this.listeners[name]=fn;}append(e){this.children.push(e);}replaceChildren(){this.children=[];}setAttribute(k,v){this.attributes[k]=v;}focus(){}
 decode(){this.decodeCount++;return Promise.resolve();}
}
function clock(){let now=0,id=0;const timers=new Map();return {timers,setTimeout(fn,ms){timers.set(++id,{fn,at:now+ms,ms});return id;},clearTimeout(id){timers.delete(id);},tick(ms){now+=ms;for(const [id,t]of [...timers])if(t.at<=now){timers.delete(id);t.fn();}}};}
function gameContext(code,{pendingIcons=false,network=false}={}){
 const ids=new Map(),events=new Map(),requests=[],all=[],fetched=new Set();const c=clock();
 class Image extends Element{constructor(){super();all.push(this);}set src(value){this._src=value;requests.push(value);if(network){this.complete=false;this.naturalWidth=0;const cold=!fetched.has(value);fetched.add(value);c.setTimeout(()=>{this.complete=true;this.naturalWidth=940;this.onload?.();},cold?40:0);}}get src(){return this._src;}decode(){this.decodeCount++;return network?new Promise(resolve=>c.setTimeout(resolve,8)):Promise.resolve();}}
 const document={getElementById(id){if(!ids.has(id))ids.set(id,new Image());return ids.get(id);},createElement(tag){const e=new Image();if(pendingIcons&&tag==='img'){e.complete=false;e.naturalWidth=0;}return e;}};
 const context={document,window:{},Image,innerWidth:960,innerHeight:540,addEventListener:(name,fn)=>{if(events.has(name))throw Error('Duplicate '+name);events.set(name,fn);},setTimeout:c.setTimeout,clearTimeout:c.clearTimeout,console};
 vm.createContext(context);vm.runInContext('(function(){'+code+'\n})();',context);return {context,ids,events,requests,all,fetched,clock:c};
}
const manifest=()=>JSON.parse(fs.readFileSync('candidate/build.json'));
const bundle=()=>fs.readFileSync('candidate/site/'+manifest().current_files.find(n=>n.endsWith('.js')),'utf8');

test('bounded transfer/decode retries, late callback isolation and failed cache eviction',async()=>{
 const c=clock(),oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout;
 globalThis.setTimeout=c.setTimeout;globalThis.clearTimeout=c.clearTimeout;
 try{
  const image=new Element();image.complete=false;image.naturalWidth=0;
  const promise=decodeImage(image,'stall.webp');let release;image.decode=()=>new Promise(resolve=>release=resolve);
  image.naturalWidth=20;image.onload();await settle();const late=image.onload;c.tick(8000);await settle();
  assert.match(image.src,/retry=/);release();await settle();let done=false;promise.then(()=>done=true);await settle();assert.equal(done,false);
  image.decode=()=>Promise.resolve();image.complete=true;image.onload();await promise;late();assert.equal(c.timers.size,0);
  const count=image.decodeCount;await decodeImage(image,'stall.webp');assert.equal(image.decodeCount,count);
  const images=[];globalThis.Image=class extends Element{constructor(){super();this.complete=false;this.naturalWidth=0;images.push(this);}};
  const p=loadImage('cache-fail.webp');const rejected=assert.rejects(p);images[0].onerror();await settle();images[0].onerror();await rejected;
  const recovered=loadImage('cache-fail.webp');assert.equal(images.length,2);images[1].naturalWidth=20;images[1].onload();await recovered;
  const stalled=new Element();stalled.complete=false;const timeout=decodeImage(stalled,'forever.webp');const timedOut=assert.rejects(timeout);c.tick(8000);await settle();c.tick(8000);await timedOut;assert.equal(c.timers.size,0);
 }finally{globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;}
});

test('actual displayed pumpkin failure, manual retry and state-preserving recovery',async()=>{
 const g=gameContext(bundle(),{pendingIcons:true});await settle();
 const icons=g.ids.get('lives').children;assert.equal(icons.length,4);assert.equal(g.ids.get('stage').attributes['aria-busy'],'true');
 for(const icon of icons){icon.complete=true;icon.naturalWidth=92;icon.onload();}await settle();
 const input=key=>g.events.get('keydown')({key,preventDefault(){}});
 const answer=g.ids.get('picture').src.match(/assets\/([a-z_]+)\./)[1].replace('_',' ').toUpperCase();
 input(answer[0]);input('X');const cells=()=>g.ids.get('letters').children.flatMap(x=>x.children).map(x=>x.textContent).join('');
 const accepted=cells(),picture=g.ids.get('picture');assert.equal(g.ids.get('lives').attributes['aria-label'],'3 lives remaining');
 // Revalidate the actual elements via recovery, without starting a new word.
 picture.complete=false;picture.naturalWidth=0;icons[0].complete=false;icons[0].naturalWidth=0;
 picture.listeners.error();await settle();picture.onerror();icons[0].onerror();await settle();picture.onerror();icons[0].onerror();await settle();
 assert.equal(g.ids.get('retry').hidden,false);input('X');assert.equal(g.ids.get('lives').attributes['aria-label'],'3 lives remaining');
 g.ids.get('retry').onclick();await settle();assert.equal(g.ids.get('retry').hidden,true);
 picture.complete=true;picture.naturalWidth=940;picture.onload();icons[0].complete=true;icons[0].naturalWidth=92;icons[0].onload();await settle();
 assert.equal(g.ids.get('stage').attributes['aria-busy'],'false');assert.equal(cells(),accepted);assert.equal(g.ids.get('lives').attributes['aria-label'],'3 lives remaining');assert.equal(g.ids.get('load-error').hidden,true);
 assert.equal(icons[0].decodeCount,2); // Initial displayed decode and recovered displayed decode.
 vm.runInContext('(function(){'+bundle()+'\n})();',g.context);assert.equal(g.ids.get('keyboard').children.length,3);assert.equal(g.ids.get('lives').children.length,4);
});

function startup(){
 const c=clock(),ids=new Map(),events={},requests=[],storage=new Map();let reloads=0;
 const document={visibilityState:'visible',getElementById(id){if(!ids.has(id))ids.set(id,new Element());return ids.get(id);},querySelector(){return {content:'old-release'};},addEventListener(name,fn){events[name]=fn;}};
 class XHR{open(method,url){this.url=url;}send(){requests.push(this);}}
 const context={document,window:{addEventListener(name,fn){events[name]=fn;},location:{href:'https://example.test/game/',reload(){reloads++;},replace(url){assert.match(url,/release=new-release/);reloads++;}}},URL,XMLHttpRequest:XHR,sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setTimeout:c.setTimeout,clearTimeout:c.clearTimeout,Date};
 vm.createContext(context);vm.runInContext(fs.readFileSync('src/bootstrap.js','utf8'),context);
 return {context,c,ids,events,requests,api:context.window.ThanksgivingRecovery,reloads:()=>reloads};
}
test('independent startup handles failed/stalled modules and explicit Retry',()=>{
 const stalled=startup();stalled.c.tick(7999);assert.equal(stalled.ids.get('startup-recovery').hidden,true);stalled.c.tick(1);assert.equal(stalled.ids.get('startup-recovery').hidden,false);stalled.ids.get('startup-retry').onclick();assert.equal(stalled.reloads(),1);
 const failed=startup();failed.events.error({target:failed.context.document.getElementById('game-module')});assert.equal(failed.ids.get('startup-recovery').hidden,false);
 const recovered=startup();recovered.c.tick(8000);recovered.api.started();recovered.api.ready();assert.equal(recovered.ids.get('startup-recovery').hidden,true);
 const api=recovered.api;vm.runInContext(fs.readFileSync('src/bootstrap.js','utf8'),recovered.context);assert.equal(recovered.context.window.ThanksgivingRecovery,api);
});
test('bounded release checks recover from timeout/malformed manifest; updates wait for Play again and cannot loop',()=>{
 const s=startup();s.api.started();s.api.ready();s.c.tick(1000);assert.equal(s.requests[0].timeout,4000);s.requests[0].ontimeout();s.c.tick(15000);assert.equal(s.requests.length,2);
 s.requests[1].status=200;s.requests[1].responseText='invalid';s.requests[1].onload();s.c.tick(15000);
 const r=s.requests[2];r.status=200;r.responseText='{"release":"new-release"}';r.onload();
 s.context.document.getElementById('results').hidden=true;assert.equal(s.api.applyUpdate(),false);s.c.tick(120000);assert.equal(s.reloads(),0);
 s.ids.get('results').hidden=false;assert.equal(s.api.applyUpdate(),true);assert.equal(s.reloads(),1);assert.equal(s.api.applyUpdate(),false);assert.equal(s.reloads(),1);
});
test('actual previous HTML references exact historical assets; current and retained inventories intact',()=>{
 for(const rev of ['bf61f24','8a3ef9e']){
  const html=execFileSync('git',['show',rev+':docs/index.html'],{encoding:'utf8'});
  const paths=new Set([...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(m=>m[1]));
  for(const path of paths){const actual=fs.readFileSync('candidate/site/'+path);assert.deepEqual(actual,execFileSync('git',['show',rev+':docs/'+path]));
   if(path.endsWith('.js')){const g=gameContext(actual.toString());assert.equal(g.ids.get('keyboard').children.length,3);}
   for(const match of actual.toString().matchAll(/assets\/[a-z_]+\.[a-f0-9]+\.webp/g))assert.ok(fs.existsSync('candidate/site/'+match[0]));
  }
 }
 const retention=JSON.parse(fs.readFileSync('candidate/retention.json'));assert.equal(retention.retention_days,30);assert.equal(retention.obsolete_cap_bytes,200*1024*1024);
});

test('equivalent cold startup and prefetched consecutive transitions: baseline/candidate comparison',async()=>{
 const baseline=execFileSync('git',['show','8a3ef9e:docs/assets/game.1efdd3ae55d3.js'],{encoding:'utf8'});
 const comparison=[];
 for(const [name,code]of [['baseline',baseline],['candidate',bundle()]]){
  const runs=[];
  for(let run=0;run<3;run++){
   const g=gameContext(code,{network:true});let elapsed=0;
   const step=async ms=>{for(let n=0;n<ms;n++){g.clock.tick(1);elapsed++;await settle();}};
   while(g.ids.get('stage').attributes['aria-busy']==='true'&&elapsed<200)await step(1);
   const startup=elapsed, initialDecodes=g.all.reduce((sum,e)=>sum+e.decodeCount,0);
   await step(60); // Both receive identical opportunity for the existing next-picture prefetch.
   const input=key=>g.events.get('keydown')({key,preventDefault(){}});
   const answer=g.ids.get('picture').src.match(/assets\/([a-z_]+)\./)[1].replace('_',' ').toUpperCase();
   for(const letter of answer.replace(/ /g,''))input(letter);
   const start=elapsed;await step(1299);assert.equal(g.ids.get('progress').textContent,'1 / 8');await step(1);assert.equal(g.ids.get('progress').textContent,'2 / 8');
   while(g.ids.get('stage').attributes['aria-busy']==='true')await step(1);
   const success=elapsed-start;await step(60);for(let n=0;n<4;n++)input('X');const failStart=elapsed;
   await step(1999);assert.equal(g.ids.get('progress').textContent,'2 / 8');await step(1);assert.equal(g.ids.get('progress').textContent,'3 / 8');while(g.ids.get('stage').attributes['aria-busy']==='true')await step(1);
   runs.push({startup_ms:startup,success_picture_ready_ms:success,failure_picture_ready_ms:elapsed-failStart,unique_image_urls:g.fetched.size,initial_decode_calls:initialDecodes});
  }
  comparison.push({name,runs});
 }
 assert.deepEqual(comparison[0].runs.map(({initial_decode_calls,...rest})=>rest),comparison[1].runs.map(({initial_decode_calls,...rest})=>rest));
 fs.writeFileSync('candidate/comparison.json',JSON.stringify({kind:'deterministic DOM/network/decode simulation; not rendered browser timing',transfer_ms:40,decode_ms:8,comparison},null,2)+'\n');
});
