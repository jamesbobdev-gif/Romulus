/* Sideways between tabs: drag a finger left or right on a phone, or scroll sideways on a trackpad, and the tab
   follows the move with the one beside it riding in right behind it, the two moving as one strip. Let go early
   and they settle back, at a pace that fits how far is left to go. Tapping a tab, dropping the bar's pill on
   one, or scrolling sideways does not send the page across the screen: a whole screen moving at once makes
   some people feel sick. The page leaving fades as it moves a little way, and the next fades in after it.
   How: the page leaving is kept as a picture (a view transition) while the tab really changes underneath, so
   both can be on screen at once; a drag that is let go early changes the tab back. Where the app can't do
   that, or leaving Finance (which closes behind you), the page slides out and the next one glides in after.
   The tabs go in the order the bar shows them, skipping any switched off in Settings > Tabs; nothing wraps
   round at either end. Things that scroll sideways themselves (a table, the option cards, the tab bar) and
   boxes you type in keep their own drag. On a phone, Home's chat and its lists are two pages of the same strip:
   left from the chat is the lists, left again the next tab. The chat's message box doesn't ride along; it fades
   where it sits. The bar's pill moves between the two tabs as far as the finger has gone.
   Drawing the next page takes a moment, and nothing can move until it is there. So a page is copied as it is left
   (tab-ghost.js), and a drag back towards it brings the copy in at once, the real page taking its place when it
   lands. A page not yet left since the app opened has no copy, and waits that moment the first time.
   With the phone's animations turned off the two pages still ride under a finger; when it lifts they are put
   where they are going at once. A tap or a scroll then changes the tab with no move at all. */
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
  return ax>=Math.min(70,width*0.18)||(ax>=20&&ms>0&&ax/ms>=0.3);
}
// how far sideways a wheel move goes (0: it is an up and down scroll). Holding Shift turns a plain mouse
// wheel sideways; some browsers hand that over as a sideways move already, some still as up and down.
function tabSlideWheel(dx,dy,shift){
  dx=+dx||0; dy=+dy||0;
  if(shift)return Math.abs(dx)>=Math.abs(dy)?dx:dy;
  return Math.abs(dx)>Math.abs(dy)?dx:0;
}
// how long the pages take to settle once the finger lifts, by the share of the width still to go (0 to 1):
// quick, the way a page follows a flick: a tenth of a second for a short way, a little more for a long one
function tabSlideSettleMs(left){
  return Math.round(90+70*Math.max(0,Math.min(1,+left||0)));
}
if (typeof module !== 'undefined' && module.exports) module.exports = { tabSlideNext, tabSlideSideways, tabSlideCommits, tabSlideWheel, tabSlideSettleMs };

if (typeof document !== 'undefined') (function(){
  const GLIDE='cubic-bezier(.22,1,.36,1)';
  const MS_ACROSS=190, MS_BACK=170; // where the two pages can't ride together: across to the next tab, or back to this one
  const SETTLE='cubic-bezier(.33,1,.68,1)'; // after a finger: sets off at the finger's pace and slows evenly, no jump at the start
  const SOFT='cubic-bezier(.2,0,0,1)', MS_SWAP=260, SWAP_PX=32; // a tap or a scroll: a short move with a fade, starting and ending gently
  const VT=typeof document.startViewTransition==='function', root=document.documentElement;
  let busy=false, anims=[], at=0; // at: where the page sits now, in px off its place
  let s=null, passing=false;      // s: the two-page slide under way; passing: a tab click of our own, let through
  let gh=null;                    // the slide under way that a copy of the next page is riding in on
  function calm(){ return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion:reduce)').matches; }
  // with the phone's animations off the two pages still ride under a finger (that is the finger's move, not one of
  // ours); it is only once it lifts that they are put where they are going at once, with no glide
  function settleMs(left){ return calm()?0:tabSlideSettleMs(left); }
  function rides(){ return VT&&!document.hidden; }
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
    if((busy&&!landing()&&!ghLanding())||!el||!el.closest)return false; // a slide still landing on its tab doesn't hold up the next swipe
    // the empty space under a short page counts too: there the touch lands on main or the page behind it
    const bare=el===document.documentElement||el===document.body||el.tagName==='MAIN';
    if(!el.closest(TAB_SLIDE_PAGES)&&!(bare&&shown().length&&!document.body.classList.contains('settings-open')&&!document.body.classList.contains('review-open')&&!document.body.classList.contains('apps-open')))return false;
    if(el.closest('input,textarea,select,[contenteditable],.live-view'))return false;
    for(let n=el;n&&n!==document.body;n=n.parentElement){
      if(n.scrollWidth>n.clientWidth+1){ const o=getComputedStyle(n).overflowX; if(o==='auto'||o==='scroll')return false; }
      if(n.matches(TAB_SLIDE_PAGES))break;
    }
    return true;
  }
  function stopAnims(){ anims.forEach(function(a){ try{ a.cancel(); }catch(e){} }); anims=[]; }
  // dim: fade as it goes (only where there is no tab that way; a page with a neighbour stays solid)
  function place(x,dim){
    at=x;
    shown().forEach(function(n){ n.style.transform=x?'translate3d('+x+'px,0,0)':''; n.style.opacity=x&&dim?String(fade(x)):''; n.style.willChange=x?'transform,opacity':''; });
    if(!s)root.classList.toggle('tab-sliding',!!x);
  }
  function rest(){ if(!at&&!s)root.classList.remove('tab-sliding'); }
  // run fn once these have played; the timer is for a window that isn't showing, where nothing plays to its end
  function after(list,ms,fn){
    let done=false; const go=function(){ if(done)return; done=true; fn(); };
    if(!list.length){ go(); return; }
    list[list.length-1].onfinish=go; list[list.length-1].oncancel=function(){ done=true; }; setTimeout(go,ms+80);
  }
  function open(btn){
    passing=true;
    try{
      // on a phone the Home tab's button opens the chat; coming in sideways lands on its lists, the pane beside the tabs
      if(btn.id==='tabHome'&&homePhone()){ homeAnim(); document.body.classList.add('home-dash'); document.body.classList.remove('home-made'); switchTab('home'); window.scrollTo(0,0); }
      else btn.click();
    }finally{ passing=false; }
  }
  // not far enough: back to where it was
  function back(){
    const x=at, dim=shown().some(function(n){ return n.style.opacity!==''; }); place(0); if(!x||calm())return;
    document.documentElement.classList.add('tab-sliding');
    anims=shown().map(function(n){ return n.animate([{transform:'translate3d('+x+'px,0,0)',opacity:dim?fade(x):1},{transform:'translate3d(0,0,0)',opacity:1}],{duration:MS_BACK,easing:SETTLE}); });
    after(anims,MS_BACK,rest);
  }

  /* the two pages as one strip */
  const PANE_EXTRA=',main>.top,main>#counts,main>.rule'; // what Home's lists have above them that its chat doesn't (phone)
  function parts(pane){ return [].filter.call(document.querySelectorAll(TAB_SLIDE_PAGES+(pane?PANE_EXTRA:'')),function(n){ return !n.hidden&&n.getClientRects().length; }); }
  function unname(){ [].forEach.call(document.querySelectorAll(TAB_SLIDE_PAGES+PANE_EXTRA+',.home-foot'),function(n){ n.style.viewTransitionName=''; }); }
  // name what moves, and the chat's message box apart from it (it fades where it sits). n: how many move
  function name(kind,pane){
    const l=parts(pane); l.forEach(function(n,i){ n.style.viewTransitionName='tab-'+kind+'-'+i; });
    const box=homeChat()?document.querySelector('.home-foot'):null; if(box)box.style.viewTransitionName='tab-box-'+kind;
    return {n:l.length,box:!!box};
  }
  function px(x){ return 'translate3d('+x+'px,0,0)'; }
  // move one side's pictures from a to b; held still (to follow a finger) when hold is set
  function run(me,side,a,b,ms,ease,hold){
    const out=[], n=side==='out'?me.nOut:me.nIn;
    for(let i=0;i<n;i++){
      const an=root.animate([{transform:px(a)},{transform:px(b)}],{duration:ms,easing:ease,fill:'both',pseudoElement:'::view-transition-'+(side==='out'?'old':'new')+'(tab-'+side+'-'+i+')'});
      if(hold)an.pause();
      out.push(an);
    }
    return out;
  }
  // a tap or a sideways scroll: neither page crosses the screen. The one leaving fades out as it moves a little way,
  // then the next fades in over the last of that way
  function swap(me){
    const d=me.dir, off=Math.min(SWAP_PX,me.W*0.08), out=[];
    [['out','old',me.nOut,[{transform:px(0),opacity:1},{opacity:0,offset:.35},{transform:px(-d*off),opacity:0}]],
     ['in','new',me.nIn,[{transform:px(d*off),opacity:0},{opacity:0,offset:.3},{transform:px(0),opacity:1}]]].forEach(function(k){
      for(let i=0;i<k[2];i++)out.push(root.animate(k[3],{duration:MS_SWAP,easing:SOFT,fill:'both',pseudoElement:'::view-transition-'+k[1]+'(tab-'+k[0]+'-'+i+')'}));
    });
    return out;
  }
  // the message box: gone by the time the chat is halfway out, back once it is halfway in (q: how far across, 0 to 1)
  function boxAt(side,q){ return side==='out'?Math.max(0,1-q*2):Math.max(0,q*2-1); }
  function runBox(me,a,b,ms,ease,hold){
    const out=[];
    ['out','in'].forEach(function(side){
      if(!(side==='out'?me.boxOut:me.boxIn))return;
      const kf=[{opacity:boxAt(side,a)},{opacity:boxAt(side,b)}];
      if((a-.5)*(b-.5)<0)kf.splice(1,0,{opacity:0,offset:(.5-a)/(b-a)});
      const an=root.animate(kf,{duration:ms,easing:ease,fill:'both',pseudoElement:'::view-transition-'+(side==='out'?'old':'new')+'(tab-box-'+side+')'});
      if(hold)an.pause();
      out.push(an);
    });
    return out;
  }
  // the bar's pill, that far between the two tabs (tab-drag.js); glide: it slides there instead of jumping
  function pill(me,p,glide){ if(me.from&&me.btn!==me.from&&typeof tabBubbleFollow==='function')tabBubbleFollow(me.from,me.btn,p,glide); }
  function pillFree(){ if(typeof tabBubbleFollow==='function')tabBubbleFollow(null); }
  function scrub(me){ me.anims.forEach(function(a){ try{ a.currentTime=me.p*1000; }catch(e){} }); pill(me,me.p); }
  // a drag let go early: the tab (or the side of Home) it came from is the one showing again
  function revert(me){
    if(me.reverted)return; me.reverted=true;
    unname();
    if(me.pane)homePane(me.pane==='dash'?'chat':'dash'); else open(me.from);
    window.scrollTo(0,me.y0);
  }
  // let go: the rest of the way across, or back to where it started
  function settle(me){
    const W=me.W, d=me.dir, yes=me.end.commit, held=me.anims, ms=settleMs(yes?1-me.p:me.p);
    const a=run(me,'out',-d*W*me.p,yes?-d*W:0,ms,SETTLE), b=run(me,'in',d*W*(1-me.p),yes?0:d*W,ms,SETTLE);
    me.anims=a.concat(b); held.forEach(function(h){ try{ h.cancel(); }catch(e){} });
    me.anims=runBox(me,me.p,yes?1:0,ms,SETTLE).concat(me.anims); // the pages last: after() waits on the last one
    if(yes)pillFree(); else pill(me,0,true);
    // over as soon as the pages are there: left to itself the slide is held a moment longer, and nothing else can start
    after(me.anims,ms,function(){ if(!yes)revert(me); try{ me.vt.skipTransition(); }catch(e){} });
  }
  // is the slide under way only landing: let go, far enough, and the tab already changed
  function landing(){ return !!(s&&s.end&&s.end.commit&&s.called); }
  // a new swipe while the last is landing: that one is put where it was going, at once. False if it can't be yet
  function cut(){
    if(gh){ if(!ghLanding())return false; ghDone(gh); return true; }
    const me=s; if(!landing())return false;
    try{ me.vt.skipTransition(); }catch(e){}
    me.done(); return true;
  }
  // start it. follow: a finger is on it, so the pages wait where the finger is; tap: the tab's own button was pressed;
  // pane: no other tab, the other side of Home on a phone ('dash' its lists, 'chat' its chat)
  function begin(dir,btn,follow,tap,pane){
    const b=tabBtns(), from=b.filter(function(x){ return x.classList.contains('active'); })[0];
    stopAnims(); keepNow();
    const o=name('out',pane);
    const me=s={dir:dir,btn:btn||from,from:from,pane:pane||'',y0:window.scrollY,W:innerWidth,x0:at,p:0,follow:follow,ready:false,dead:false,end:null,reverted:false,anims:[],nOut:o.n,boxOut:o.box,nIn:0,boxIn:false};
    busy=true; root.classList.add('tab-sliding');
    if(follow)pill(me,0); // held before the tab changes, or it would set off for the new tab on its own
    me.vt=document.startViewTransition(function(){
      me.called=true; place(0); unname();
      if(pane)homePane(pane);
      else if(tap){ passing=true; try{ btn.click(); }finally{ passing=false; } } else open(btn);
      const i=name('in',pane); me.nIn=i.n; me.boxIn=i.box;
    });
    me.vt.ready.then(function(){
      const W=me.W, d=dir;
      // under a finger the two ride across with it; with no finger on them they change over where they are
      me.anims=follow?run(me,'out',0,-d*W,1000,'linear',true).concat(run(me,'in',d*W,0,1000,'linear',true)):swap(me);
      me.anims=me.anims.concat(follow?runBox(me,0,1,1000,'linear',true):runBox(me,0,1,MS_SWAP,SOFT));
      me.ready=true;
      if(follow){ scrub(me); if(me.end)settle(me); }
    }).catch(function(){});
    const done=me.done=function(){
      if(me.dead)return;
      me.dead=true; unname(); pillFree();
      me.anims.forEach(function(a){ try{ a.cancel(); }catch(e){} });
      if(me.end&&!me.end.commit)revert(me);
      if(s===me){ s=null; busy=false; root.classList.remove('tab-sliding'); }
    };
    me.vt.finished.then(done,done);
    // a window that isn't being drawn never gets as far as changing the tab: change it without the slide
    setTimeout(function(){ if(!me.called){ try{ me.vt.skipTransition(); }catch(e){} } },300);
    return me;
  }
  /* a copy of the next page rides in (tab-ghost.js): nothing has to be drawn first, so it moves with the first touch.
     The page leaving is the real one, pushed aside; the tab only changes once the copy has landed, underneath it */
  function activeBtn(){ return tabBtns().filter(function(x){ return x.classList.contains('active'); })[0]||null; }
  // the name a page's copy is kept under: its tab, and on a phone which side of Home
  function keyOf(btn,pane){ return btn.id+(btn.id==='tabHome'&&homePhone()?':'+(pane||'dash'):''); }
  function keepNow(){
    const a=activeBtn(); if(!a||state.activeTab==='finance'||typeof tabGhostKeep!=='function')return; // Finance closes behind you: no copy of it
    tabGhostKeep(keyOf(a,a.id==='tabHome'?homePaneNow():''));
  }
  // what of the page showing is pushed aside: all of it but the heading the tabs share (between the two sides of
  // Home that goes too). The chat's message box is fixed to the screen, so there it is the parts around the box
  // that move, never one that holds it
  function stays(pane){ return pane?'':PANE_EXTRA.slice(1); }
  function movers(pane){
    const stay=stays(pane), chat=homeChat(), v=$('homeView'), m=chat&&v.querySelector('.home-main');
    let l=[].filter.call(document.querySelector('main').children,function(n){ return !(stay&&n.matches(stay)); });
    if(m)l=l.filter(function(n){ return n!==v; }).concat([].filter.call(v.children,function(n){ return n!==m; }),[].filter.call(m.children,function(n){ return !n.classList.contains('home-foot'); }));
    // not what is fixed to the screen either: on a phone the tab bar and the round button are in main too
    return l.filter(function(n){ return !n.hidden&&n.getClientRects().length&&getComputedStyle(n).position!=='fixed'; });
  }
  function ghPut(me){
    const x=-me.dir*me.W*me.p;
    me.els.forEach(function(n){ n.style.transform=px(x); });
    me.frame.style.transform=px(me.dir*me.W+x);
    if(me.foot)me.foot.style.opacity=String(boxAt('out',me.p));
    pill(me,me.p);
  }
  // start it, if there is a copy of the page that way. Null when there isn't: the two pictures are made instead
  function ghBegin(dir,btn,pane){
    const from=activeBtn(), to=btn||from;
    if(!from||typeof tabGhostShow!=='function'||state.activeTab==='finance'||to.id==='tabFinance')return null;
    const key=keyOf(to,pane), g=tabGhostShow(key,stays(pane)); if(!g)return null;
    const me=gh={ghost:true,dir:dir,btn:to,from:from,pane:pane||'',key:key,frame:g.frame,y:g.y,W:innerWidth,p:0,end:null,dead:false,anims:[],
      els:movers(pane),foot:homeChat()?document.querySelector('.home-foot'):null};
    busy=true; root.classList.add('tab-sliding');
    me.els.forEach(function(n){ n.style.willChange='transform'; });
    ghPut(me);
    return me;
  }
  function ghLanding(){ return !!(gh&&gh.end&&gh.end.commit); }
  // let go: the rest of the way, then the real tab under the copy; or back, and nothing has changed
  function ghRelease(me,yes){
    me.end={commit:yes};
    const W=me.W, d=me.dir, ms=settleMs(yes?1-me.p:me.p), a=-d*W*me.p, b=yes?-d*W:0, o={duration:ms,easing:SETTLE,fill:'forwards'};
    me.anims=me.foot?[me.foot.animate([{opacity:boxAt('out',me.p)},{opacity:boxAt('out',yes?1:0)}],o)]:[];
    me.els.forEach(function(n){ me.anims.push(n.animate([{transform:px(a)},{transform:px(b)}],o)); });
    me.anims.push(me.frame.animate([{transform:px(d*W+a)},{transform:px(d*W+b)}],o));
    pill(me,yes?1:0,true);
    after(me.anims,ms,function(){ ghDone(me); });
  }
  function ghDone(me){
    if(me.dead)return; me.dead=true;
    me.anims.forEach(function(a){ try{ a.cancel(); }catch(e){} });
    me.els.forEach(function(n){ n.style.transform=''; n.style.willChange=''; });
    if(me.foot)me.foot.style.opacity='';
    if(me.end&&me.end.commit){
      keepNow(); // the page being left, for the way back (back in its place first, or the copy would be of it pushed aside)
      if(me.pane)homePane(me.pane); else open(me.btn);
      if(homeChat()){ const f=document.querySelector('.home-foot'); if(f&&!calm())f.animate([{opacity:0},{opacity:1}],{duration:140,easing:'ease-out'}); } // its message box wasn't on the copy
      else window.scrollTo(0,me.y); // as far down as the copy shows it; the chat keeps to its newest message
    }
    tabGhostHide(me.key); pillFree();
    if(gh===me){ gh=null; busy=false; root.classList.remove('tab-sliding'); }
  }
  function release(me,commit){
    if(me.ghost){ ghRelease(me,commit); return; }
    me.end={commit:commit};
    if(me.dead){ if(!commit)revert(me); return; }
    if(me.ready)settle(me);
  }
  function smooth(){ return VT&&!calm()&&!document.hidden; }
  // a tab's button (a tap, or the pill dropped on it): the same slide, towards the side that tab is on
  const bar=document.querySelector('.tabs');
  if(bar)bar.addEventListener('click',function(e){
    if(passing)return;
    const btn=e.target.closest&&e.target.closest('.tab'); if(!btn)return;
    if(gh||(s&&s.end&&!s.end.commit)){ e.stopImmediatePropagation(); e.preventDefault(); return; } // still settling: this tap would cut across it
    if(busy||!smooth()||btn.classList.contains('active'))return;
    const b=tabBtns(), i=b.indexOf(btn), a=b.indexOf(b.filter(function(x){ return x.classList.contains('active'); })[0]);
    if(i<0||a<0)return;
    e.stopImmediatePropagation();
    begin(i>a?1:-1,btn,false,true);
  },true);

  // let go far enough with no second page on screen: the rest of the way out, the other tab, and that one in from the far side
  function slide(dir,btn){
    if(smooth()){ begin(dir,btn,false); return; }
    const x=at, off=Math.min(96,innerWidth*0.24);
    place(0);
    if(calm()){ open(btn); return; }
    busy=true; document.documentElement.classList.add('tab-sliding');
    const out=shown().map(function(n){ return n.animate([{transform:'translate3d('+x+'px,0,0)',opacity:1},{transform:'translate3d('+(x-dir*off)+'px,0,0)',opacity:0}],{duration:70,easing:'ease-in',fill:'forwards'}); });
    const then=function(){
      out.forEach(function(a){ a.cancel(); });
      busy=false; open(btn);
      anims=shown().map(function(n){ return n.animate([{transform:'translate3d('+(dir*off)+'px,0,0)',opacity:0},{transform:'translate3d(0,0,0)',opacity:1}],{duration:MS_ACROSS,easing:GLIDE}); });
      after(anims,MS_ACROSS,rest);
    };
    after(out,70,then);
  }
  // where the page sits for a move of dx: with it, or dragging its feet where there is no tab that way
  function pull(dx){ return target(dx<0?1:-1)?dx:dx*0.22; }
  function drag(dx){ place(pull(dx),!target(dx<0?1:-1)); }

  /* a finger. The move and the lift are listened for on the thing touched: changing the tab mid-drag can redraw
     it off the page, and a touch only keeps reporting to where it began. */
  let t=null;
  const EV=['touchmove','touchend','touchcancel'];
  function drop(){ if(t&&t.el)EV.forEach(function(k){ t.el.removeEventListener(k,onTouch); }); t=null; }
  function giveUp(){ if(t&&t.s)release(t.s,false); else if(t&&t.on)back(); drop(); }
  function onTouch(e){
    if(!t)return;
    if(e.type==='touchcancel'){ giveUp(); return; }
    if(e.type==='touchmove'){
      if(e.touches.length!==1){ giveUp(); return; }
      const dx=e.touches[0].clientX-t.x, dy=e.touches[0].clientY-t.y;
      if(!t.on){
        const sw=tabSlideSideways(dx,dy); if(sw===null)return;
        const noteDrag=typeof ideaUI!=='undefined'&&ideaUI&&ideaUI.drag;
        if(!sw||noteDrag||(busy&&!cut())){ drop(); return; } // the slide before this one is put where it was going first, so what follows reads the page it landed on
        const dir=dx<0?1:-1, chat=homeChat(), pane=chat?(dir===1?'dash':''):(homeLists()&&dir===-1?'chat':''); // the other side of Home, when that is what lies this way
        // up and down scrolls; in the chat a drag to the right is a reply to that message (home.js); and where the two
        // sides of Home can't ride together, home.js changes them over itself when the finger lifts
        if((chat&&!pane)||(pane&&!rides())){ drop(); return; }
        t.on=true; t.dir=dir; stopAnims();
        const btn=pane?null:target(dir);
        if(pane)t.s=ghBegin(dir,null,pane)||begin(dir,null,true,false,pane);
        else if(btn&&rides()&&state.activeTab!=='finance')t.s=ghBegin(dir,btn,'')||begin(dir,btn,true); // leaving Finance closes it, so that waits for the finger to lift
      }
      if(t.s){ t.s.p=Math.max(0,Math.min(1,-dx*t.dir/t.s.W)); if(t.s.ghost){ if(!t.s.dead)ghPut(t.s); } else if(t.s.ready&&!t.s.dead)scrub(t.s); }
      else drag(dx);
      return;
    }
    if(!t.on){ drop(); return; }
    const dx=e.changedTouches[0].clientX-t.x, ms=e.timeStamp-t.at, me=t.s, dir=me?t.dir:(dx<0?1:-1), btn=me?me.btn:target(dir);
    drop();
    const yes=!!btn&&tabSlideCommits(dx,ms,innerWidth)&&(dx<0?1:-1)===dir;
    if(yes&&typeof buzz==='function')buzz('tap');
    if(me)release(me,yes); else if(yes)slide(dir,btn); else back();
  }
  document.addEventListener('touchstart',function(e){
    giveUp(); // a second finger landing mid-drag: let the slide go back, or it waits for ever and no swipe starts again
    if(e.touches.length!==1||!mayStart(e.target))return;
    t={x:e.touches[0].clientX,y:e.touches[0].clientY,at:e.timeStamp,on:false,el:e.target,s:null,dir:0};
    EV.forEach(function(k){ t.el.addEventListener(k,onTouch,{passive:true}); });
  },{passive:true});

  /* two fingers on a trackpad, a sideways wheel, or Shift and a plain mouse wheel */
  let acc=0, idle=null, lock=false, lockT=null;
  function relock(){ clearTimeout(lockT); lockT=setTimeout(function(){ lock=false; },180); }
  document.addEventListener('wheel',function(e){
    const wx=tabSlideWheel(e.deltaX,e.deltaY,e.shiftKey);
    if(e.ctrlKey||e.metaKey||e.defaultPrevented||!wx)return;
    if(lock){ relock(); return; } // the tail of the scroll that just changed the tab
    if(busy||homeChat()||!mayStart(e.target))return;
    if(!acc)stopAnims();
    acc+=wx*(e.deltaMode===1?40:1);
    clearTimeout(idle);
    const dir=acc>0?1:-1, btn=target(dir);
    if(!(btn&&smooth()))drag(-acc); // with a tab that way the page waits, then the two change over where they sit
    if(btn&&Math.abs(acc)>=50){ acc=0; lock=true; relock(); slide(dir,btn); return; }
    idle=setTimeout(function(){ acc=0; back(); },130);
  },{passive:true});
})();
