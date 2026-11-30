/* Sideways between tabs: drag a finger left or right on a phone, or scroll sideways on a trackpad, and the tab
   follows the move, then glides out while the one beside it glides in. Let go early and it settles back.
   The tabs go in the order the bar shows them, skipping any switched off in Settings > Tabs; nothing wraps
   round at either end. Things that scroll sideways themselves (a table, the option cards, the tab bar) and
   boxes you type in keep their own drag. On a phone, Home's chat keeps its own swipe to the lists (home.js);
   from the lists a swipe left carries on to the next tab. */
'use strict';

const TAB_SLIDE_PAGES='main>.composer,main>[id$="View"]'; // what changes from tab to tab, so what moves

// the tab a sideways move lands on: dir 1 is the next one (the finger went left), -1 the one before; null at an end
function tabSlideNext(ids,active,dir){
  const i=ids.indexOf(active);
  return i<0?null:ids[i+dir]||null;
}
// is this move sideways (true), up and down (false), or too small to tell yet (null)
function tabSlideSideways(dx,dy){
  const ax=Math.abs(dx), ay=Math.abs(dy);
  if(ax<10&&ay<10)return null;
  return ax>ay*1.3;
}
// on letting go: far enough across, or a quick flick
function tabSlideCommits(dx,ms,width){
  const ax=Math.abs(dx);
  return ax>=Math.min(110,width*0.28)||(ax>=28&&ms>0&&ax/ms>=0.45);
}
if (typeof module !== 'undefined' && module.exports) module.exports = { tabSlideNext, tabSlideSideways, tabSlideCommits };

if (typeof document !== 'undefined') (function(){
  const GLIDE='cubic-bezier(.22,1,.36,1)';
  let busy=false, anims=[], at=0; // at: where the page sits now, in px off its place
  function calm(){ return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion:reduce)').matches; }
  function shown(){ return [].filter.call(document.querySelectorAll(TAB_SLIDE_PAGES),function(n){ return !n.hidden; }); }
  function tabBtns(){ return [].filter.call(document.querySelectorAll('.tabs .tab'),function(b){ return !b.hidden&&!b.classList.contains('tab-off'); }); }
  function fade(x){ return Math.max(.3,1-Math.abs(x)/Math.max(1,innerWidth)*1.1); }
  function homeChat(){ return state.activeTab==='home'&&homePhone()&&homePaneNow()==='chat'; }
  function homeLists(){ return state.activeTab==='home'&&homePhone()&&homePaneNow()==='dash'; }
  function target(dir){
    const b=tabBtns(), a=b.filter(function(x){ return x.classList.contains('active'); })[0];
    const id=tabSlideNext(b.map(function(x){ return x.id; }),a&&a.id,dir);
    return id?$(id):null;
  }
  // may a sideways move that starts on this element change the tab
  function mayStart(el){
    if(busy||!el||!el.closest||homeChat())return false;
    // the empty space under a short page counts too: there the touch lands on main or the page behind it
    const bare=el===document.documentElement||el===document.body||el.tagName==='MAIN';
    if(!el.closest(TAB_SLIDE_PAGES)&&!(bare&&shown().length&&!document.body.classList.contains('settings-open')&&!document.body.classList.contains('review-open')))return false;
    if(el.closest('input,textarea,select,[contenteditable],.live-view'))return false;
    for(let n=el;n&&n!==document.body;n=n.parentElement){
      if(n.scrollWidth>n.clientWidth+1){ const o=getComputedStyle(n).overflowX; if(o==='auto'||o==='scroll')return false; }
      if(n.matches(TAB_SLIDE_PAGES))break;
    }
    return true;
  }
  function stopAnims(){ anims.forEach(function(a){ try{ a.cancel(); }catch(e){} }); anims=[]; }
  function place(x){
    at=x;
    shown().forEach(function(n){ n.style.transform=x?'translate3d('+x+'px,0,0)':''; n.style.opacity=x?String(fade(x)):''; n.style.willChange=x?'transform,opacity':''; });
    document.documentElement.classList.toggle('tab-sliding',!!x);
  }
  function rest(){ if(!at)document.documentElement.classList.remove('tab-sliding'); }
  // run fn once these have played; the timer is for a window that isn't showing, where nothing plays to its end
  function after(list,ms,fn){
    let done=false; const go=function(){ if(done)return; done=true; fn(); };
    if(!list.length){ go(); return; }
    list[list.length-1].onfinish=go; list[list.length-1].oncancel=function(){ done=true; }; setTimeout(go,ms+80);
  }
  function open(btn){
    // on a phone the Home tab's button opens the chat; coming in sideways lands on its lists, the pane beside the tabs
    if(btn.id==='tabHome'&&homePhone()){ document.body.classList.add('home-dash'); switchTab('home'); window.scrollTo(0,0); }
    else btn.click();
  }
  // not far enough: back to where it was
  function back(){
    const x=at; place(0); if(!x||calm())return;
    document.documentElement.classList.add('tab-sliding');
    anims=shown().map(function(n){ return n.animate([{transform:'translate3d('+x+'px,0,0)',opacity:fade(x)},{transform:'translate3d(0,0,0)',opacity:1}],{duration:260,easing:GLIDE}); });
    after(anims,260,rest);
  }
  // the rest of the way out, the other tab, and that one in from the far side
  function slide(dir,btn){
    const x=at, off=Math.min(96,innerWidth*0.24);
    place(0);
    if(calm()){ open(btn); return; }
    busy=true; document.documentElement.classList.add('tab-sliding');
    const out=shown().map(function(n){ return n.animate([{transform:'translate3d('+x+'px,0,0)',opacity:fade(x)},{transform:'translate3d('+(x-dir*off)+'px,0,0)',opacity:0}],{duration:110,easing:'ease-in',fill:'forwards'}); });
    const then=function(){
      out.forEach(function(a){ a.cancel(); });
      busy=false; open(btn);
      anims=shown().map(function(n){ return n.animate([{transform:'translate3d('+(dir*off)+'px,0,0)',opacity:0},{transform:'translate3d(0,0,0)',opacity:1}],{duration:340,easing:GLIDE}); });
      after(anims,340,rest);
    };
    after(out,110,then);
  }
  // where the page sits for a move of dx: with it, or dragging its feet where there is no tab that way
  function pull(dx){ return target(dx<0?1:-1)?dx:dx*0.22; }

  /* a finger */
  let t=null;
  document.addEventListener('touchstart',function(e){
    t=null;
    if(e.touches.length!==1||!mayStart(e.target))return;
    t={x:e.touches[0].clientX,y:e.touches[0].clientY,at:e.timeStamp,on:false};
  },{passive:true});
  document.addEventListener('touchmove',function(e){
    if(!t)return;
    if(e.touches.length!==1){ if(t.on)back(); t=null; return; }
    const dx=e.touches[0].clientX-t.x, dy=e.touches[0].clientY-t.y;
    if(!t.on){
      const s=tabSlideSideways(dx,dy); if(s===null)return;
      const noteDrag=typeof ideaUI!=='undefined'&&ideaUI&&ideaUI.drag;
      if(!s||noteDrag||(homeLists()&&dx>0)){ t=null; return; } // up and down scrolls; from Home's lists a swipe right is home.js's, back to the chat
      t.on=true; stopAnims();
    }
    place(pull(dx));
  },{passive:true});
  document.addEventListener('touchend',function(e){
    if(!t||!t.on){ t=null; return; }
    const dx=e.changedTouches[0].clientX-t.x, dir=dx<0?1:-1, btn=target(dir), ms=e.timeStamp-t.at; t=null;
    if(btn&&tabSlideCommits(dx,ms,innerWidth)){ if(typeof buzz==='function')buzz('tap'); slide(dir,btn); } else back();
  },{passive:true});
  document.addEventListener('touchcancel',function(){ if(t&&t.on)back(); t=null; },{passive:true});

  /* two fingers on a trackpad (or a sideways wheel) */
  let acc=0, idle=null, lock=false, lockT=null;
  function relock(){ clearTimeout(lockT); lockT=setTimeout(function(){ lock=false; },180); }
  document.addEventListener('wheel',function(e){
    if(e.ctrlKey||e.shiftKey||e.metaKey||e.defaultPrevented||Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;
    if(lock){ relock(); return; } // the tail of the scroll that just changed the tab
    if(!mayStart(e.target))return;
    if(!acc)stopAnims();
    acc+=e.deltaX*(e.deltaMode===1?40:1);
    clearTimeout(idle);
    const dir=acc>0?1:-1, btn=target(dir);
    place(pull(-acc));
    if(btn&&Math.abs(acc)>=90){ acc=0; lock=true; relock(); slide(dir,btn); return; }
    idle=setTimeout(function(){ acc=0; back(); },130);
  },{passive:true});
})();
