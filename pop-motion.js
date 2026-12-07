/* 操作に応える演出だけをまとめる。音・投票・シナリオの状態は変更しない。 */
(() => {
  'use strict';
  const root=document.documentElement;
  const media=window.matchMedia('(prefers-reduced-motion: reduce)');
  const timers=new Map();
  const reduced=()=>root.dataset.reduceMotion==='true'||media.matches;
  let screen='',frame=0;
  function cue(el,name,duration=500){
    if(!el||reduced())return;
    const key=el.id+':'+name;
    clearTimeout(timers.get(key));
    el.classList.remove(name);
    // 同じ話者が続けて話すときも1回だけ反応する。
    void el.offsetWidth;
    el.classList.add(name);
    timers.set(key,setTimeout(()=>{el.classList.remove(name);timers.delete(key)},duration));
  }
  function screenCue(name,force=false){
    if(name===screen&&!force)return;
    screen=name;cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(name==='title')cue(document.getElementById('stage'),'pop-title-enter',700);
      else if(name==='topics'||name==='result')cue(document.getElementById('board'),'pop-board-enter',550);
      else if(name==='choice')cue(document.getElementById('panel'),'pop-board-enter',550);
    });
  }
  document.addEventListener('whichlive:speech',e=>{
    const who=e.detail?.who;
    if(who==='C'||who==='S')cue(document.getElementById('message-'+who),'pop-speech-enter',420);
  });
  document.addEventListener('whichlive:screen',e=>screenCue(e.detail?.name,e.detail?.force));
  document.addEventListener('click',e=>{
    const choice=e.target.closest?.('.choice');
    if(choice&&!choice.disabled&&!document.querySelector('dialog[open]'))cue(choice,'pop-picked',350);
  },true);
  const icons={
    't-new':'M5 4h14v11H9l-4 4V4Zm4 4h6M9 11h4',
    't-cont':'m4 5 8 7-8 7V5Zm10 0 7 7-7 7V5Z',
    't-options':'m10 3 1 3 3 1 3-1 2 3-2 2v3l2 2-2 3-3-1-3 1-1 3H7l-1-3-3-1-2-3 2-2v-3L1 9l2-3 3 1 1-3 3-1Z',
  };
  function decorate(){
    for(const [id,path] of Object.entries(icons)){
      for(const el of [document.getElementById(id),document.getElementById(id.replace('t-','b-'))]){
        if(!el||el.querySelector('.menu-icon'))continue;
        const span=document.createElement('span');span.className='menu-icon';span.setAttribute('aria-hidden','true');
        span.innerHTML=`<svg viewBox="0 0 ${id==='t-cont'?'26':'24'} 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
        el.prepend(span);
      }
    }
  }
  decorate();
  const panel=document.getElementById('panel');
  if(panel)new MutationObserver(decorate).observe(panel,{childList:true});
  document.querySelectorAll('dialog.options').forEach(dialog=>{
    new MutationObserver(()=>{
      if(dialog.open)cue(dialog,'pop-board-enter',400);
      else dialog.classList.remove('pop-board-enter');
    }).observe(dialog,{attributes:true,attributeFilter:['open']});
  });
  const stop=()=>{
    if(!reduced())return;
    cancelAnimationFrame(frame);
    timers.forEach(clearTimeout);timers.clear();
    document.querySelectorAll('.pop-speech-enter,.pop-board-enter,.pop-title-enter,.pop-picked').forEach(el=>el.classList.remove('pop-speech-enter','pop-board-enter','pop-title-enter','pop-picked'));
  };
  new MutationObserver(stop).observe(root,{attributes:true,attributeFilter:['data-reduce-motion']});
  media.addEventListener?.('change',stop);
})();
