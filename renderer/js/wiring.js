/* Wiring the page up: buttons and inputs, search, keyboard navigation.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── wiring ── */
$('addBtn').addEventListener('click',addTask);
// "You already asked this": go to that task, or add the new one anyway; typing something else drops the notice
$('sameAskOpen').addEventListener('click',sameAskOpen);
$('sameAskAdd').addEventListener('click',sameAskAddAnyway);
$('newTitle').addEventListener('input',function(){ if(sameAskHeld&&this.value!==sameAskHeld.held.title)hideSameAsk(); });
if(window.desktop&&window.desktop.openAgentBrowser){
  $('agentBrowserSection').hidden=false;
  // it has no window of its own (headless): open it in the live view, which starts it if needed
  $('agentBrowserBtn').addEventListener('click',function(){ $('agentBrowserStatus').textContent=''; openLiveView(); });
}
/* Vibration on or off (phone app only): buzz() in core.js reads the same key */
(function(){
  const cap=window.Capacitor;
  if(!(cap&&typeof cap.nativePromise==='function'))return;
  $('buzzSection').hidden=false;
  let off=false; try{ off=localStorage.getItem('buzz.off')==='1'; }catch(e){}
  $('buzzOn').checked=!off;
  $('buzzOn').addEventListener('change',function(){
    try{ if(this.checked)localStorage.removeItem('buzz.off'); else localStorage.setItem('buzz.off','1'); }catch(e){}
    if(this.checked)buzz('tap'); // feel it come back on
  });
})();
/* "Hey Romulus" (phone app only): WakeWordPlugin.java / WakeWordService.java */
(function(){
  const cap=window.Capacitor;
  if(!(cap&&typeof cap.nativePromise==='function'&&cap.isPluginAvailable&&cap.isPluginAvailable('WakeWord')))return;
  const call=function(m){ return cap.nativePromise('WakeWord',m,{}); };
  $('wakeSection').hidden=false;
  function show(s){
    $('wakeOn').checked=!!s.on;
    // without "Display over other apps", Android makes you tap a notification after the chime
    // (the Google Play build can't ask for it at all: android/app/src/play/AndroidManifest.xml)
    const canAsk=window.ROMULUS_STORE!=='play';
    $('wakeOverlayBtn').hidden=!s.on||s.overlay||!canAsk;
    // iPhone (WakeWordPlugin.swift): iOS lets it listen only while Romulus is open
    $('wakeStatus').textContent=s.downloading?'downloading…':s.on?(s.foregroundOnly?'listening while Romulus is open':s.overlay?'listening while the screen is on':canAsk?'on · you’ll tap a notification to talk unless you allow this':'on · in another app, tap the notification to talk'):'';
  }
  function refresh(){ call('status').then(show).catch(function(){}); }
  cap.addListener('WakeWord','progress',function(d){ if(d&&d.pct!=null)$('wakeStatus').textContent='downloading speech model… '+d.pct+'%'; });
  $('wakeOn').addEventListener('change',async function(){
    const on=this.checked; this.disabled=true;
    if(on)$('wakeStatus').textContent='starting…';
    try{ show(await call(on?'enable':'disable')); }
    catch(e){ $('wakeStatus').textContent=(e&&e.message)||'didn’t work'; this.checked=false; }
    finally{ this.disabled=false; }
  });
  $('wakeOverlayBtn').addEventListener('click',function(){ call('openOverlaySettings'); });
  // coming back from Android's settings (or "Turn off" in the notification) changes things under us
  document.addEventListener('visibilitychange',function(){ if(!document.hidden)refresh(); });
  refresh();
})();
$('newAttBtn').addEventListener('click',function(){ $('newAttFile').click(); });
$('legionBtn').addEventListener('click',function(){ setLegion(!legionOn); $('newTitle').focus(); });
$('micBtn').innerHTML=MIC_LABEL;
$('micBtn').addEventListener('click',voiceAdd);
if(voiceEngine())$('micBtn').hidden=false;
$('newAttFile').addEventListener('change',function(){ const f=Array.from(this.files||[]); this.value=''; addComposerFiles(f); });
['newTitle','newDue','newTime','newTag'].forEach(function(id){ $(id).addEventListener('keydown',function(e){ if(e.key==='Enter')addTask(); }); });
(function(){
  const newDueEl=$('newDue'), newTimeEl=$('newTime');
  function syncNewTimeState(){ newTimeEl.disabled=!newDueEl.value; if(!newDueEl.value)newTimeEl.value=''; }
  newDueEl.addEventListener('change',syncNewTimeState);
  syncNewTimeState();
})();
$('tabList').addEventListener('click',function(){ switchTab('list'); });
$('tabAgent').addEventListener('click',function(){ switchTab('agent'); });
$('connectBtn').addEventListener('click',function(){
  const ws=this.getAttribute('data-ws');
  // every list syncs once the project is set up, so the personal fields are what to fill in. The family list has a
  // box of its own, drawn once Device sync opens (hosted-sync.js), so it's looked for a moment later
  const fam=ws==='family'&&$('familyListBox');
  setSettingsOpen(true);
  $('syncSection').open=true;
  (fam?function(fn){ setTimeout(fn,900); }:requestAnimationFrame)(function(){
    const field=fam&&!$('familyListBox').hidden?'familyListBox':fam&&!$('hostedBox').hidden?'hostedBox':'syncUrl', label=null;
    const f=$(field); (label?$(label):f).scrollIntoView({block:'center'}); f.focus();
    [f,label&&$(label)].filter(Boolean).forEach(function(n){ n.classList.add('flash'); setTimeout(function(){ n.classList.remove('flash'); },1800); });
  });
});
$('tabCal').addEventListener('click',function(){ switchTab('calendar'); });
$('tabSchool').addEventListener('click',function(){ switchTab('school'); });
$('tabWork').addEventListener('click',function(){ switchTab('work'); });
$('tabFamily').addEventListener('click',function(){ switchTab('family'); });
$('tabIdeas').addEventListener('click',function(){ switchTab('ideas'); });
$('tabHours').addEventListener('click',function(){ switchTab('hours'); });
$('tabKitchen').addEventListener('click',function(){ switchTab('kitchen'); });
$('tabFinance').addEventListener('click',function(){ switchTab('finance'); });
$('tabHealth').addEventListener('click',function(){ switchTab('health'); });
$('tabScreen').addEventListener('click',function(){ switchTab('screen'); });
$('doneToggle').addEventListener('click',function(){ state.showDone=!state.showDone; render(); });
let clearTimer=null;
$('clearDone').addEventListener('click',function(){
  if(!state.confirmClear){ state.confirmClear=true; render(); clearTimer=setTimeout(function(){ state.confirmClear=false; render(); },2500); }
  else {
    clearTimeout(clearTimer); state.confirmClear=false;
    const now=Date.now();
    const curTab=state.activeTab==='agent'?'agent':state.activeTab==='school'?'school':state.activeTab==='work'?'work':state.activeTab==='family'?'family':'list'; // only clear the tab you're looking at
    const keep=curTab==='agent'&&typeof groceryKeepOnClear==='function'?groceryKeepOnClear(state.tasks):{}; // his grocery list and the 2-week order's start stay (grocery-list.js)
    const gone=function(t){ return t.done&&inTab(t,curTab)&&!keep[t.id]; };
    reviewLogCleared(state.tasks.filter(gone)); // still counted in the year in review
    state.tasks.forEach(function(t){ if(gone(t))state.tombstones.push({id:t.id,deletedAt:now}); });
    state.tasks=state.tasks.filter(function(t){ return !gone(t); });
    touch();
  }
});
document.addEventListener('keydown',function(e){
  if(e.key!=='/'||isViewTab(state.activeTab)||state.activeTab==='calendar')return; const a=document.activeElement; if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'))return; e.preventDefault(); $('newTitle').focus();
});

/* ── search ── */
$('searchBox').addEventListener('input',function(){ state.search=this.value.trim().toLowerCase(); render(); });
$('searchBox').addEventListener('keydown',function(e){
  if(e.key==='Escape'){ this.value=''; state.search=''; render(); this.blur(); }
  if(e.key==='Enter')this.blur();
});
/* the tab bar scrolls sideways with its scrollbar hidden: a fade at an edge says there's more that way
   (styles.css .tabs.more-left / .more-right), and on a computer the mouse wheel scrolls it along */
(function(){
  const bar=document.querySelector('.tabs'); if(!bar)return;
  function edge(){
    bar.classList.toggle('more-left',bar.scrollLeft>4);
    bar.classList.toggle('more-right',bar.scrollWidth-bar.clientWidth-bar.scrollLeft>4);
  }
  bar.addEventListener('scroll',edge,{passive:true}); window.addEventListener('resize',edge);
  // a tick on the phone as you change tabs: only for a tap on another tab, and before the page redraws so it lands with the finger
  bar.addEventListener('click',function(e){
    const t=e.target.closest&&e.target.closest('.tab');
    if(t&&!t.classList.contains('active'))buzz('tab');
  },true);
  bar.addEventListener('wheel',function(e){
    if(bar.scrollWidth<=bar.clientWidth||Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
    bar.scrollLeft+=e.deltaY; e.preventDefault();
  },{passive:false});
  new MutationObserver(edge).observe(bar,{attributes:true,subtree:true,attributeFilter:['class','hidden']}); // a tab switched off or on
  edge();
})();
document.addEventListener('keydown',function(e){
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
    e.preventDefault();
    if(state.activeTab==='ideas'){ $('ideaSearch').focus(); $('ideaSearch').select(); return; } // Notes has its own search box
    if(state.activeTab==='calendar'||isViewTab(state.activeTab))switchTab('list');
    $('searchBox').focus(); $('searchBox').select();
  }
});

/* ── keyboard navigation: arrows select, Enter expands, Delete removes ── */
function selectNeighbor(){
  const i=navOrder.indexOf(state.selectedId);
  state.selectedId=navOrder[i+1]!==undefined?navOrder[i+1]:(i>0?navOrder[i-1]:null);
}
document.addEventListener('keydown',function(e){
  if(state.activeTab==='calendar'||isViewTab(state.activeTab))return;
  // the key's own target, not what has focus now: a field's handler (Enter adds a subtask and re-renders, or blurs)
  // runs first, so by the time this fires the focus is on the body and Enter would collapse the open task
  const a=e.target&&e.target.tagName?e.target:document.activeElement;
  if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.tagName==='SELECT'||a.tagName==='BUTTON'))return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    if(!navOrder.length)return;
    const i=navOrder.indexOf(state.selectedId);
    if(e.key==='ArrowDown')state.selectedId=navOrder[i<0?0:Math.min(i+1,navOrder.length-1)];
    else state.selectedId=navOrder[i<0?navOrder.length-1:Math.max(i-1,0)];
    render();
    const sel=document.querySelector('.task.selected'); if(sel)sel.scrollIntoView({block:'nearest'});
    return;
  }
  if(!state.selectedId)return;
  const t=state.tasks.find(function(x){ return x.id===state.selectedId; });
  if(!t)return;
  // no Space shortcut: it checked the task off and moved to the next, so a few presses emptied his day.
  // Checking off is the circle only.
  // only the Delete key — Backspace is too easy to hit while typing (it once deleted a task
  // when a re-render stole focus from the answer box)
  else if(e.key==='Delete'){ e.preventDefault(); selectNeighbor(); deleteTask(t); }
  else if(e.key==='Enter'){ e.preventDefault(); toggleExpand(t); }
  else if(e.key==='Escape'){ state.selectedId=null; render(); }
});
// a phone: the round button beside the floating tab bar opens Settings (styles.css .nav-round)
$('navSettings').addEventListener('click',function(){ $('settingsBtn').click(); });
// every tab (styles.css): the button at the top left opens the apps the Agent may use, on their own page (apps.js).
// A phone has no apps of its own, so there it opens what a phone can connect: calendars and email.
(function(){
  const hasApps=!!(window.desktop&&window.desktop.appsStatus);
  const open=function(){
    if(window.openApps)window.openApps();
    else if(window.openConnect)window.openConnect();
    else openSettingsAt('calGroup','gcalSection');
  };
  ['appsBtn','navApps'].forEach(function(id){
    const b=$(id); b.hidden=false; b.addEventListener('click',open);
    if(!hasApps){ b.title='Calendars and email'; b.setAttribute('aria-label','Calendars and email'); }
  });
})();
