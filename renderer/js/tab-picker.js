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
if (typeof module !== 'undefined' && module.exports) module.exports = { tabOrderMerge, tabOrderMove };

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
// first launch on this device (nothing saved here yet): switch off every pickable tab but the starting ones
function tabsOffDefault(){
  try{
    if(localStorage.getItem(TABS_OFF_KEY)!==null||localStorage.getItem('tasks.welcomed.v1'))return; // welcome.js WELCOME_KEY: this device has been through the welcome card
    if(localStorage.getItem('tasks.settingsAdvanced.v1')||localStorage.getItem('tasks.themeMode.v1'))return; // an older install that never saw the card
    const off=TAB_PICK.map(function(p){ return p[1]; }).filter(function(t){ return TABS_START_ON.indexOf(t)===-1; });
    tabsOffStore(off); tabsDefaulted=true;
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

// one list in tab-bar order: each tab a switch (off leaves the tab bar) and two arrows to move it up or down
function drawTabPicker(){
  const box=$('tabPicker'); if(!box)return;
  box.textContent='';
  const off=tabsOffLoad();
  const rows=tabPickOrdered().filter(tabAvailable);
  const names=rows.map(function(p){ return p[1]; });
  const onCount=rows.filter(function(p){ return off.indexOf(p[1])===-1; }).length;
  const hint=el('p','tab-pick-hint'); hint.textContent='Switch off the tabs you do not use. The arrows move a tab up or down.'; box.appendChild(hint);
  const list=el('div','tab-pick-list'); box.appendChild(list);
  rows.forEach(function(p,i){
    const row=el('div','tab-pick-item'+(off.indexOf(p[1])===-1?'':' is-off'));
    row.appendChild(tabPickSwitch(p,off,onCount));
    const label=($(p[0]).textContent||'').trim()||p[2];
    [[-1,'↑','up'],[1,'↓','down']].forEach(function(a){
      const b=el('button','tab-order-btn'); b.type='button'; b.textContent=a[1];
      b.setAttribute('aria-label','Move '+label+' '+a[2]); b.title=b.getAttribute('aria-label');
      b.dataset.move=p[1]+':'+a[0];
      b.disabled=a[0]<0?i===0:i===rows.length-1;
      b.addEventListener('click',function(){
        tabsOrderStore(tabOrderMove(tabsOrderLoad(),p[1],a[0],names));
        applyTabsOrder(); drawTabPicker();
        // the picker was redrawn: keep the keyboard on the same arrow, or its twin when this one hit the end
        const again=$('tabPicker').querySelector('[data-move="'+b.dataset.move+'"]:not(:disabled)')||$('tabPicker').querySelector('[data-move="'+p[1]+':'+(-a[0])+'"]');
        if(again)again.focus();
      });
      row.appendChild(b);
    });
    list.appendChild(row);
  });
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
function tabPickSwitch(p,off,onCount){
    const lab=el('label','switch');
    const inp=document.createElement('input'); inp.type='checkbox'; inp.checked=off.indexOf(p[1])===-1;
    // the last tab showing can't be switched off
    if(inp.checked&&onCount<=1){ inp.disabled=true; lab.title='At least one tab has to stay'; }
    inp.addEventListener('change',function(){
      let list=tabsOffLoad().filter(function(t){ return t!==p[1]; });
      if(!inp.checked)list.push(p[1]);
      tabsOffStore(list); tabsTouch(p[1]);
      applyTabsOff(); drawTabPicker();
    });
    const track=el('span','track'); track.setAttribute('aria-hidden','true');
    // the tab bar's own label, so a renamed tab reads the same here
    const name=document.createElement('span'); name.textContent=($(p[0]).textContent||'').trim()||p[2];
    lab.appendChild(inp); lab.appendChild(track); lab.appendChild(name);
    return lab;
}

if(typeof document!=='undefined'){
  tabsOffDefault();
  applyTabsOrder();
  applyTabsOff(true);
  drawTabPicker();
}
