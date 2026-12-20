const vocabulary = Object.freeze([
 ['PUMPKIN','assets/pumpkin.116298e34397.webp'],['TURKEY','assets/turkey.8aedf025e9f2.webp'],['CORN','assets/corn.ba45e3023202.webp'],
 ['POTATOES','assets/potatoes.8524ae163c85.webp'],['PUMPKIN PIE','assets/pumpkin_pie.08ba71985260.webp'],
 ['PARADE','assets/parade.2d469cedad16.webp'],['CELEBRATE','assets/celebrate.904574d1f11b.webp'],['THANKFUL','assets/thankful.5bc5a554e5ed.webp']
].map(([answer,image]) => Object.freeze({answer,image})));
const assetVersion = '5fbabca978ce';
const backgroundImage = 'assets/background.0223f3566e07.webp';
const lifeImage = 'assets/life.569c90635307.webp';

function shuffle(items, random = Math.random) {
 const result = [...items];
 for (let i=result.length-1;i>0;i--) {const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}
 return result;
}
class Game {
 constructor(items, random=Math.random) {this.items=items;this.random=random;this.restart();}
 restart(){this.order=shuffle(this.items,this.random);this.index=0;this.correct=0;this.incorrect=0;this.newWord();}
 newWord(){this.revealed=new Set();this.lives=4;this.phase='playing';}
 get current(){return this.order[this.index];}
 type(letter){
  if(this.phase!=='playing'||typeof letter!=='string'||! /^[A-Z]$/i.test(letter))return null;
  letter=letter.toUpperCase();
  if(this.revealed.has(letter))return null;
  const target=this.current.answer.toUpperCase().split(' ').join('');
  const correct=target.includes(letter);
  if(correct){this.revealed.add(letter);if([...target].every(c=>this.revealed.has(c))){this.correct++;this.phase='completed';}}
  else {this.lives--;if(this.lives===0){this.incorrect++;this.phase='revealing';}}
  return {correct,phase:this.phase};
 }
 advance(){if(!['completed','revealing'].includes(this.phase))return false;if(++this.index===this.order.length)this.phase='results';else this.newWord();return true;}
}

class Sounds {
 constructor(){this.context=null;this.end=0;}
 unlock(){try{if(!this.context){this.context=new(window.AudioContext||window.webkitAudioContext)();this.master=this.context.createGain();this.master.gain.value=0.35;this.master.connect(this.context.destination);}if(this.context.state==='suspended')this.context.resume().catch(()=>{});}catch{}}
 play(name){
  try{const c=this.context;if(!c||c.state==='closed')return;
   const notes={click:[[380,.025]],correct:[[660,.11],[880,.13]],incorrect:[[220,.13],[175,.14]],completed:[[523,.12],[659,.12],[784,.22]],lost:[[330,.17],[262,.17],[196,.3]],victory:[[523,.12],[659,.12],[784,.12],[1047,.28],[784,.12],[1047,.35]]}[name];
   let t=Math.max(c.currentTime+.01,this.end);
   for(const [hz,duration]of notes){const o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(name==='click'?.07:.18,t+.009);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g);g.connect(this.master);o.start(t);o.stop(t+duration+.01);o.onended=()=>{o.disconnect();g.disconnect();};t+=duration+.025;}
   this.end=t;
  }catch{}
 }
}

// Bound both transfer and decode. Successful displayed images are reused.
const decoded=new WeakMap(), pending=new WeakMap(), images=new Map();
function attempt(image,src,timeout){
 return new Promise((resolve,reject)=>{
  let done=false,finishing=false;
  const cleanup=()=>{clearTimeout(timer);image.onload=image.onerror=null;};
  const fail=()=>{if(done)return;done=true;cleanup();reject(new Error('An essential game image could not load.'));};
  const finish=async()=>{if(done||finishing)return;finishing=true;try{
   if(typeof image.decode==='function')await image.decode();
   if(!image.naturalWidth)throw new Error('Empty image');
   if(done)return;done=true;cleanup();resolve(image);
  }catch{fail();}};
  const timer=setTimeout(fail,timeout);
  image.onload=finish;image.onerror=fail;image.src=src;
  if(image.complete){if(image.naturalWidth)finish();else fail();}
 });
}
function decodeImage(image,src,{timeout=8000,retries=1}={}){
 if(decoded.get(image)===src&&image.complete&&image.naturalWidth)return Promise.resolve(image);
 const current=pending.get(image);if(current&&current.src===src)return current.promise;
 const entry={src};
 entry.promise=(async()=>{
  for(let n=0;;n++){
   try{await attempt(image,n?src+(src.includes('?')?'&':'?')+'retry='+Date.now():src,timeout);decoded.set(image,src);return image;}
   catch(error){if(n>=retries)throw error;}
  }
 })().finally(()=>{if(pending.get(image)===entry)pending.delete(image);});
 pending.set(image,entry);return entry.promise;
}
function loadImage(src,priority='auto'){
 if(!images.has(src)){
  const image=new Image();image.fetchPriority=priority;
  const promise=decodeImage(image,src).catch(error=>{if(images.get(src)===promise)images.delete(src);throw error;});
  images.set(src,promise);
 }
 return images.get(src);
}

// A delayed/retried module must never install another game or listeners.
if(!window.__thanksgivingInitialized){
window.__thanksgivingInitialized=true;
window.ThanksgivingRecovery?.started();
const $=id=>document.getElementById(id),game=new Game(vocabulary),sounds=new Sounds();
const keys=new Map();let timer=null,generation=0,loadGeneration=0,ready=false;
const assetUrl=src=>`${encodeURI(src)}`;
const background=()=>loadImage(assetUrl(backgroundImage),'high');
function fit(){const scale=Math.min(innerWidth/1920,innerHeight/1080);$('stage').style.transform=`translate(-50%, -50%) scale(${scale})`;$('stage').setAttribute('data-fitted','');}
addEventListener('resize',fit);fit();
for(const row of ['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']){const container=document.createElement('div');container.className='key-row';for(const letter of row){const button=document.createElement('button');button.className='key';button.textContent=letter;button.setAttribute('aria-label',`Type ${letter}`);button.onclick=()=>type(letter);keys.set(letter,button);container.append(button);}$('keyboard').append(container);}
// Keep the existing editing-key footprint; accepted letters cannot be erased.
const backspaceKey=document.createElement('button');backspaceKey.className='key action-key';backspaceKey.textContent='⌫';backspaceKey.disabled=true;backspaceKey.setAttribute('aria-label','Accepted letters cannot be deleted');$('keyboard').children[2].append(backspaceKey);
for(let i=0;i<4;i++){const p=document.createElement('img');p.className='life-icon';p.alt='';$('lives').append(p);}
function drawLetters(){$('letters').textContent='';for(const word of game.current.answer.split(' ')){const group=document.createElement('div');group.className='word';for(const letter of word.toUpperCase()){const cell=document.createElement('span');cell.className='letter'+(game.phase==='revealing'?' revealed':game.revealed.has(letter)?' accepted':'');const value=game.phase==='revealing'?letter:(game.revealed.has(letter)?letter:'');cell.textContent=value;cell.setAttribute('aria-label',value||'empty letter');group.append(cell);}$('letters').append(group);}}
function render(){drawLetters();[...$('lives').children].forEach((p,i)=>p.style.visibility=i<game.lives?'visible':'hidden');$('lives').setAttribute('aria-label',`${game.lives} lives remaining`);for(const b of keys.values()){b.disabled=!ready||game.phase!=='playing';}}
function showWord(recover=false){
 const ticket=++loadGeneration;ready=false;$('stage').setAttribute('aria-busy','true');
 if(!recover){$('activity').classList.remove('victory');$('restart').hidden=true;$('results').hidden=true;$('message').textContent='';$('load-error').hidden=true;
 $('progress').textContent=`${game.index+1} / ${vocabulary.length}`;}render();$('picture').fetchPriority='high';
 Promise.all([background(),decodeImage($('picture'),assetUrl(game.current.image)),
  ...[...$('lives').children].map(icon=>decodeImage(icon,assetUrl(lifeImage)))]).then(()=>{
  if(ticket!==loadGeneration)return;
  $('retry').hidden=true;$('load-error').hidden=true;window.ThanksgivingRecovery?.ready();
  ready=true;$('stage').setAttribute('aria-busy','false');render();
  const next=game.order[game.index+1];if(next)loadImage(assetUrl(next.image),'low').catch(()=>{});
 }).catch(()=>{if(ticket!==loadGeneration)return;$('load-error').textContent='Pictures could not load. Please try again.';$('load-error').hidden=false;$('retry').hidden=false;});
}

function later(fn,delay){clearTimeout(timer);const token=generation;let fired=false;timer=setTimeout(()=>{if(token===generation&&!fired){fired=true;fn();}},delay);}
function restart(){generation++;clearTimeout(timer);game.restart();showWord();}
function nextPicture(){game.advance();if(game.phase==='results'){sounds.play('victory');$('activity').classList.add('victory');$('message').textContent='';$('results').hidden=false;$('results-title').textContent='Your Results';$('correct-total').textContent=`Correct: ${game.correct}`;$('incorrect-total').textContent=`Incorrect: ${game.incorrect}`;$('restart').hidden=false;$('restart').focus();}else showWord();}
function type(letter){if(!ready)return;const result=game.type(letter);if(!result)return;sounds.unlock();sounds.play('click');sounds.play(result.correct?'correct':'incorrect');render();if(result.phase==='revealing'){sounds.play('lost');$('message').textContent='Not quite! Look at the correct spelling.';later(nextPicture,2000);}else if(result.phase==='completed'){sounds.play('completed');$('message').textContent='Well done!';later(nextPicture,1300);}else{$('message').textContent=result.correct?'':'Try again!';}}
addEventListener('keydown',e=>{if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.target===$('restart')||e.target===$('retry'))return;if(/^[a-z]$/i.test(e.key)){e.preventDefault();type(e.key.toUpperCase());}});
for(const image of [$('picture'),...[...$('lives').children]]){
 if(image.addEventListener)image.addEventListener('error',()=>{if(ready&&game.phase==='playing')showWord(true);});
}
$('retry').onclick=()=>{if(!ready){$('retry').hidden=true;showWord(true);}};
$('restart').onclick=()=>{sounds.unlock();if(!window.ThanksgivingRecovery?.applyUpdate())restart();};showWord();
}
