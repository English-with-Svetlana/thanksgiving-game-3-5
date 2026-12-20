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
export function decodeImage(image,src,{timeout=8000,retries=1}={}){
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
export function loadImage(src,priority='auto'){
 if(!images.has(src)){
  const image=new Image();image.fetchPriority=priority;
  const promise=decodeImage(image,src).catch(error=>{if(images.get(src)===promise)images.delete(src);throw error;});
  images.set(src,promise);
 }
 return images.get(src);
}
