/* Settings > Tabs: switch off the tabs you don't use and they leave the tab bar, and put the rest in the order you want.
   The same on every device he syncs (shared-settings.js), unless this one is set to keep its own: a phone may
   want fewer tabs than the computer.
   A fresh install starts with Home, To do, Agent and Notes; the rest wait in Settings > Tabs.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const TABS_OFF_KEY='tabsOff';
const TAB_PICK=[['tabHome','home','Home'],['tabList','list','To do'],['tabAgent','agent','Agent'],['tabSchool','school','School'],['tabWork','work','Work'],
  ['tabCal','calendar','Calendar'],['tabIdeas','ideas','Notes'],['tabHours','hours','Hours'],['tabKitchen','kitchen','Kitchen'],['tabFinance','finance','Finance'],['tabHealth','health','Health'],['tabScreen','screen','Screen time'],['tabFamily','family','Group']];
// what a new install shows; everything else, Finance and Group included, waits in Settings > Tabs
const TABS_START_ON=['home','list','agent','ideas'];
const TABS_TOUCHED_KEY='tabsTouched'; // tabs the person switched by hand: the app never switches those back on for them
// true when this launch wrote the three-tab default: init.js undoes it if the tasks file turns out to hold an older install's work
let tabsDefaulted=false;

const TABS_ORDER_KEY='tabsOrder'; // the order he put the tabs in, per device like the switches

// the saved order, minus tabs that are gone, plus tabs added since: a new tab lands after the one the app lists before it
function tabOrderMerge(saved,all){
  const out=(Array.isArray(saved)?saved:[]).filter(function(t,i,l){ return all.indexOf(t)!==-1&&l.indexOf(t)===i; });
  all.forEach(function(t,i){ if(out.indexOf(t)===-1)out.splice(i?out.indexOf(all[i-1])+1:0,0,t); });
  return out;
}
// one place earlier (dir -1) or later (1) among the tabs that show; a tab that is off is stepped over and keeps its place
function tabOrderMove(order,name,dir,showing){
  const at=order.indexOf(name); if(at===-1)return order;
  let to=at+dir;
  while(to>=0&&to<order.length&&showing.indexOf(order[to])===-1)to+=dir;
  if(to<0||to>=order.length)return order;
  const out=order.slice(); out.splice(at,1); out.splice(to,0,name);
  return out;
}
// the tabs Settings lists, dragged into a new order: each lands in a place one of them had; a tab not listed keeps its own
function tabOrderPlace(order,shown){
  let i=0;
  return order.map(function(t){ return shown.indexOf(t)===-1?t:shown[i++]; });
}
if (typeof module !== 'undefined' && module.exports) module.exports = { tabOrderMerge, tabOrderMove, tabOrderPlace };

function tabsOrderLoad(){
  let saved=[]; try{ saved=JSON.parse(localStorage.getItem(TABS_ORDER_KEY)||'[]'); }catch(e){}
  return tabOrderMerge(saved,TAB_PICK.map(function(p){ return p[1]; }));
}
function tabsOrderStore(list){ try{ if(list)localStorage.setItem(TABS_ORDER_KEY,JSON.stringify(list)); else localStorage.removeItem(TABS_ORDER_KEY); }catch(e){} }
// TAB_PICK in his order
function tabPickOrdered(){
  const o=tabsOrderLoad();
  return TAB_PICK.slice().sort(function(a,b){ return o.indexOf(a[1])-o.indexOf(b[1]); });
}
function applyTabsOrder(){
  const bar=$('tabHome').parentNode;
  tabPickOrdered().forEach(function(p){ bar.appendChild($(p[0])); });
  if($('tabApps'))bar.appendChild($('tabApps')); // Apps (apps.js), on a computer only: always last, never switched off
}

function tabsOffLoad(){ try{ const l=JSON.parse(localStorage.getItem(TABS_OFF_KEY)||'[]'); return Array.isArray(l)?l:[]; }catch(e){ return []; } }
function tabsStartOff(){ return TAB_PICK.map(function(p){ return p[1]; }).filter(function(t){ return TABS_START_ON.indexOf(t)===-1; }); }
// the switches are still the ones the app wrote on a new install and he has touched none: not a choice of his, so
// shared-settings.js doesn't send it to his other devices as one. Group switched on by the app (tabSwitchOn, when he
// joins or starts a group here) doesn't make the rest of the list his either
function tabsOffIsDefault(){
  try{
    const now=localStorage.getItem(TABS_OFF_KEY), start=tabsStartOff();
    return localStorage.getItem(TABS_TOUCHED_KEY)===null&&(now===JSON.stringify(start)||now===JSON.stringify(start.filter(function(t){ return t!=='family'; })));
  }catch(e){ return false; }
}
// first launch on this device (nothing saved here yet): switch off every pickable tab but the starting ones
function tabsOffDefault(){
  try{
    if(localStorage.getItem(TABS_OFF_KEY)!==null||localStorage.getItem('tasks.welcomed.v1'))return; // welcome.js WELCOME_KEY: this device has been through the welcome card
    if(localStorage.getItem('tasks.settingsAdvanced.v1')||localStorage.getItem('tasks.themeMode.v1'))return; // an older install that never saw the card
    tabsOffStore(tabsStartOff()); tabsDefaulted=true;
  }catch(e){}
}
function tabsTouchedLoad(){ try{ const l=JSON.parse(localStorage.getItem(TABS_TOUCHED_KEY)||'[]'); return Array.isArray(l)?l:[]; }catch(e){ return []; } }
function tabsTouch(name){ try{ const l=tabsTouchedLoad(); if(l.indexOf(name)===-1){ l.push(name); localStorage.setItem(TABS_TOUCHED_KEY,JSON.stringify(l)); } }catch(e){} }
// the app switches a tab on when its feature gets set up (joining a group shows Group), unless the person switched that tab themselves
function tabSwitchOn(name){
  const off=tabsOffLoad(); if(off.indexOf(name)===-1||tabsTouchedLoad().indexOf(name)!==-1)return;
  tabsOffStore(off.filter(function(t){ return t!==name; })); applyTabsOff(); drawTabPicker();
}
// init.js, once the tasks are in: an install with work in it isn't new, whatever its localStorage says
function tabsKeepAllIfExisting(hasWork){
  if(!tabsDefaulted||!hasWork)return;
  tabsDefaulted=false; tabsOffStore([]); applyTabsOff(); drawTabPicker();
}
function tabsOffStore(list){ try{ if(list.length)localStorage.setItem(TABS_OFF_KEY,JSON.stringify(list)); else localStorage.removeItem(TABS_OFF_KEY); }catch(e){} }
// a tab the app itself keeps hidden (Finance without its storage) isn't offered
function tabAvailable(p){ return !$(p[0]).hidden; }

function applyTabsOff(atStart){
  const off=tabsOffLoad();
  TAB_PICK.forEach(function(p){ $(p[0]).classList.toggle('tab-off',off.indexOf(p[1])!==-1); });
  // the open tab is switched off: go to the first one still showing
  if(off.indexOf(state.activeTab)!==-1){
    const next=tabPickOrdered().filter(function(p){ return tabAvailable(p)&&off.indexOf(p[1])===-1; })[0];
    if(!next)return;
    if(atStart)state.activeTab=next[1]; // init.js opens it once the tasks are loaded
    else switchTab(next[1]);
  }
}

// one row of chips in tab-bar order: a tap shows or hides a tab, a drag (or the arrow keys) moves it
function drawTabPicker(){
  const box=$('tabPicker'); if(!box)return;
  box.textContent='';
  const off=tabsOffLoad();
  const rows=tabPickOrdered().filter(tabAvailable);
  const onCount=rows.filter(function(p){ return off.indexOf(p[1])===-1; }).length;
  const coarse=!!(window.matchMedia&&window.matchMedia('(pointer:coarse)').matches);
  const hint=el('p','tab-pick-hint');
  hint.textContent=coarse?'Tap a tab to show or hide it. Hold one and drag to move it.':'Click a tab to show or hide it. Drag one to move it.';
  box.appendChild(hint);
  const list=el('div','tab-pick-list'); box.appendChild(list);
  rows.forEach(function(p){ list.appendChild(tabPickChip(p,off,onCount)); });
  tabPickDrag(list);
  let custom=false; try{ custom=localStorage.getItem(TABS_ORDER_KEY)!==null; }catch(e){}
  if(custom){
    const reset=el('button','tab-order-reset'); reset.type='button'; reset.textContent='Back to the usual order';
    reset.addEventListener('click',function(){ tabsOrderStore(null); applyTabsOrder(); drawTabPicker(); });
    box.appendChild(reset);
  }
  // with sync on, the choice above follows him to his other devices; this device can opt out
  if(typeof sharedTabsOwn==='function'&&typeof syncState!=='undefined'&&syncState.cfg&&syncState.cfg.personal){
    const lab=el('label','switch tab-pick-same');
    const inp=document.createElement('input'); inp.type='checkbox'; inp.checked=!sharedTabsOwn();
    inp.addEventListener('change',function(){ sharedSetTabsOwn(!inp.checked); });
    const track=el('span','track'); track.setAttribute('aria-hidden','true');
    const name=document.createElement('span'); name.textContent='Same tabs on all my devices';
    lab.appendChild(inp); lab.appendChild(track); lab.appendChild(name);
    box.appendChild(lab);
  }
}
function tabPickNames(list){ return Array.prototype.map.call(list.querySelectorAll('.tab-pick-chip'),function(c){ return c.dataset.tab; }); }
// the picker was redrawn: keep the keyboard on the same chip
function tabPickFocus(name){ const c=$('tabPicker').querySelector('.tab-pick-chip[data-tab="'+name+'"]'); if(c)c.focus(); }
function tabPickChip(p,off,onCount){
  const on=off.indexOf(p[1])===-1;
  const b=el('button','tab-pick-chip'+(on?'':' is-off')); b.type='button';
  b.textContent=($(p[0]).textContent||'').trim()||p[2]; // the tab bar's own label, so a renamed tab reads the same here
  b.dataset.tab=p[1]; b.setAttribute('aria-pressed',on?'true':'false');
  const last=on&&onCount<=1; // the last tab showing can't be switched off
  if(last){ b.setAttribute('aria-disabled','true'); b.title='At least one tab has to stay'; }
  b.addEventListener('click',function(){
    if(last)return;
    const list=tabsOffLoad().filter(function(t){ return t!==p[1]; });
    if(on)list.push(p[1]);
    tabsOffStore(list); tabsTouch(p[1]);
    applyTabsOff(); drawTabPicker(); tabPickFocus(p[1]);
  });
  b.addEventListener('keydown',function(e){
    const dir=(e.key==='ArrowLeft'||e.key==='ArrowUp')?-1:(e.key==='ArrowRight'||e.key==='ArrowDown')?1:0;
    if(!dir)return;
    e.preventDefault();
    tabsOrderStore(tabOrderMove(tabsOrderLoad(),p[1],dir,tabPickNames(b.parentNode)));
    applyTabsOrder(); drawTabPicker(); tabPickFocus(p[1]);
  });
  return b;
}
// drag a chip among the others: a mouse straight away, a finger after a short hold (a plain swipe still scrolls the page)
function tabPickDrag(list){
  let d=null, swallowUntil=0;
  const chipAt=function(x,y){
    const t=document.elementFromPoint(x,y), c=t&&t.closest&&t.closest('.tab-pick-chip');
    return c&&c.parentNode===list?c:null;
  };
  const start=function(){
    if(!d||d.active)return;
    d.active=true; d.before=tabPickNames(list).join();
    d.chip.classList.add('dragging'); list.classList.add('sorting');
    try{ list.setPointerCapture(d.id); }catch(e){}
    if(typeof buzz==='function')buzz('grab');
  };
  const end=function(e,cancelled){
    if(!d||e.pointerId!==d.id)return;
    const was=d; d=null; clearTimeout(was.timer);
    if(!was.active)return;
    swallowUntil=Date.now()+400; // letting go is also a click on the chip
    const names=tabPickNames(list);
    if(!cancelled&&names.join()!==was.before){ tabsOrderStore(tabOrderPlace(tabsOrderLoad(),names)); applyTabsOrder(); }
    drawTabPicker();
  };
  list.addEventListener('pointerdown',function(e){
    const chip=e.target.closest&&e.target.closest('.tab-pick-chip'); if(!chip)return;
    if(e.pointerType==='mouse'&&e.button!==0)return;
    if(d)clearTimeout(d.timer);
    d={id:e.pointerId,chip:chip,x0:e.clientX,y0:e.clientY,active:false,last:null,touch:e.pointerType!=='mouse',timer:0};
    if(d.touch)d.timer=setTimeout(start,280);
  });
  list.addEventListener('pointermove',function(e){
    if(!d||e.pointerId!==d.id)return;
    if(!d.active){
      const far=Math.abs(e.clientX-d.x0)+Math.abs(e.clientY-d.y0);
      if(d.touch){ if(far>10){ clearTimeout(d.timer); d=null; } return; } // moved before the hold: scrolling
      if(!e.buttons){ d=null; return; }
      if(far<6)return; // a click that wobbled is still a click
      start();
    }
    e.preventDefault();
    const over=chipAt(e.clientX,e.clientY);
    if(!over||over===d.chip){ d.last=null; return; }
    if(over===d.last)return; // just traded places with it: wait until the pointer leaves it
    const after=!!(d.chip.compareDocumentPosition(over)&Node.DOCUMENT_POSITION_FOLLOWING);
    list.insertBefore(d.chip,after?over.nextSibling:over);
    d.last=over;
    if(typeof buzz==='function')buzz('tab');
  });
  list.addEventListener('pointerup',function(e){ end(e,false); });
  list.addEventListener('pointercancel',function(e){ end(e,true); });
  list.addEventListener('touchmove',function(e){ if(d&&d.active)e.preventDefault(); },{passive:false});
  list.addEventListener('contextmenu',function(e){ if(d&&d.touch)e.preventDefault(); }); // a held finger is a drag, not a menu
  list.addEventListener('click',function(e){
    if(Date.now()>swallowUntil)return;
    swallowUntil=0; e.stopPropagation(); e.preventDefault();
  },true);
}

if(typeof document!=='undefined'){
  tabsOffDefault();
  applyTabsOrder();
  applyTabsOff(true);
  drawTabPicker();
}
