// Independent classic-script recovery: no imports and no gameplay dependency.
(function () {
 'use strict';
 if (window.ThanksgivingRecovery) return;
 var panel=document.getElementById('startup-recovery'), message=document.getElementById('startup-message');
 var retry=document.getElementById('startup-retry'), started=false, ready=false, pending=null;
 var release=document.querySelector('meta[name="game-release"]').content;
 var watchdog=setTimeout(function(){if(!started)fail('The game is taking too long to start. Please try again.');},8000);
 function fail(text){message.textContent=text;panel.hidden=false;}
 retry.onclick=function(){window.location.reload();}; // Explicit recovery; never an automatic reload loop.
 window.addEventListener('error',function(event){
  if(!ready && (event.target===document.getElementById('game-module') || started))fail('The game could not start. Please try again.');
 },true);
 var timer=null, request=null;
 function schedule(delay){clearTimeout(timer);timer=setTimeout(check,delay);}
 function check(){
  if(document.visibilityState==='hidden'){schedule(120000);return;}
  if(request)return;
  var xhr=new XMLHttpRequest();request=xhr;
  xhr.open('GET','release.json?check='+Date.now(),true);xhr.timeout=4000;
  function finish(ok){if(request!==xhr)return;request=null;var delay=15000;
   if(ok){try{var data=JSON.parse(xhr.responseText);if(typeof data.release==='string' && /^[a-zA-Z0-9._-]{1,80}$/.test(data.release)){
    pending=data.release!==release?data.release:null;delay=120000;
   }}catch(ignore){}}
   schedule(delay);
  }
  xhr.onload=function(){finish(xhr.status===200);};xhr.onerror=xhr.ontimeout=function(){finish(false);};
  try{xhr.send();}catch(ignore){finish(false);}
 }
 document.addEventListener('visibilitychange',function(){if(document.visibilityState!=='hidden'&&ready&&!request)schedule(1000);});
 window.ThanksgivingRecovery={
  started:function(){started=true;clearTimeout(watchdog);panel.hidden=true;},
  ready:function(){if(ready)return;ready=true;panel.hidden=true;clearTimeout(watchdog);schedule(1000);},
  applyUpdate:function(){
   // Only the existing Play again action at results is an update boundary.
   if(!pending || document.getElementById('results').hidden)return false;
   try{
    var key='thanksgiving-update', last=JSON.parse(sessionStorage.getItem(key)||'null');
    if(last && (last.release===pending || Date.now()-last.time<60000))return false;
    sessionStorage.setItem(key,JSON.stringify({release:pending,time:Date.now()}));
   }catch(ignore){return false;}
   var target=new URL(window.location.href);target.searchParams.set('release',pending);
   window.location.replace(target.href);return true;
  }
 };
}());
