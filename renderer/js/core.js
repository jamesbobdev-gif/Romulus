/* App state, dates, icons, DOM helpers, sort order and drag to reorder.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── state ── */
const state={ tasks:[], tombstones:[], ideas:{inbox:{name:'Unsorted',color:'plain',order:-1,updatedAt:0},groups:[],cards:[],tombstones:[]}, hours:{entries:[],tombstones:[]}, health:{days:{}}, screen:{days:{},kinds:{},cleared:0}, kitchen:{items:[],recipes:[],tombstones:[]}, filter:null, wsFilter:null, search:'', selectedId:null, showDone:false, confirmClear:false, expanded:new Set(), activeTab:'list', calYear:new Date().getFullYear(), calMonth:new Date().getMonth() };
let navOrder=[]; // ids of open tasks in rendered order, for arrow-key navigation
// unsent answers to Claude, by task id — kept on disk so a restart or a lost task never eats them, and shared
// with his other devices (shared-settings.js), so a reply started on the phone is in the box on the computer
const DRAFTS_KEY='tasks.replyDrafts';
const replyDrafts=(function(){ try{ return JSON.parse(localStorage.getItem(DRAFTS_KEY))||{}; }catch(e){ return {}; } })();
function saveDrafts(){ try{ localStorage.setItem(DRAFTS_KEY,JSON.stringify(replyDrafts)); }catch(e){} }
const prefersReduced=window.matchMedia('(prefers-reduced-motion:reduce)').matches;
let saveTimer=null;

/* change stamping: compare each task against its last-saved snapshot (minus
   updatedAt) and bump updatedAt only for tasks that actually changed — this is
   what device sync uses to decide which copy of a task wins a merge */
let lastSnap={};
function snapKey(t){ const c=Object.assign({},t); delete c.updatedAt; return JSON.stringify(c); }
function rebuildSnap(){ lastSnap={}; state.tasks.forEach(function(t){ lastSnap[t.id]=snapKey(t); }); }
function stampChanges(){
  const now=Date.now(); const seen={};
  state.tasks.forEach(function(t){
    const k=snapKey(t);
    if(lastSnap[t.id]!==k){ t.updatedAt=now; lastSnap[t.id]=k; }
    seen[t.id]=1;
  });
  Object.keys(lastSnap).forEach(function(id){ if(!seen[id])delete lastSnap[id]; });
}
function currentDoc(){ return {v:1,tasks:state.tasks,tombstones:state.tombstones,ideas:state.ideas,hours:state.hours,health:state.health,screen:state.screen,kitchen:state.kitchen,
  syncBase:state.syncBase||{}}; } // syncBase: what was last agreed with the server, for this device only (field-merge.js)
function persist(){
  if(state.loadFailed){ voiceToast('Not saved: your tasks file couldn’t be read at start-up. Restart Romulus.',true); return; }
  clearTimeout(saveTimer);
  saveTimer=setTimeout(function(){ stampChanges(); store.save(currentDoc()); schedulePush(); if(typeof billAlerts==='function')billAlerts(); if(typeof taskReminders==='function')taskReminders(); },200);
}
function touch(){ persist(); renderActive(); }
// a phone or tablet: fingers, and a keyboard that comes and goes on screen
function touchDevice(){ return !!window.Capacitor||matchMedia('(pointer:coarse)').matches; }
function renderActive(){ if(state.activeTab==='calendar') renderCal(); else if(state.activeTab==='ideas') renderIdeas(); else if(state.activeTab==='hours') renderHours(); else if(state.activeTab==='health') renderHealth(); else if(state.activeTab==='screen') renderScreen(); else if(state.activeTab==='kitchen') renderKitchen(); else if(state.activeTab==='family') renderFamily(); else if(state.activeTab==='finance'||state.activeTab==='apps') return; else render(); }
/* tabs that aren't lists (no composer, no list view) */
function isViewTab(tab){ return tab==='ideas'||tab==='hours'||tab==='kitchen'||tab==='finance'||tab==='health'||tab==='screen'||tab==='family'||tab==='apps'; }
function uid(){ return (window.crypto&&crypto.randomUUID)?crypto.randomUUID():'t'+Date.now().toString(36)+Math.random().toString(36).slice(2,8); }

/* ── dates ── */
function todayStart(){ const d=new Date(); d.setHours(0,0,0,0); return d; }
function fmtTime(time){
  const p=time.split(':').map(Number);
  const d=new Date(); d.setHours(p[0],p[1],0,0);
  return d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(' ','').toLowerCase();
}
// what a date chip says. end / endTime: a to-do that runs to a later day, or to a later time (date-pop.js)
function dateInfo(due,time,end,endTime){
  const day=function(key){ const p=key.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]); };
  const dt=day(due), today=todayStart();
  const diff=Math.round((dt-today)/864e5);
  const name=function(d,n){ return n===0?'today':n===1?'tomorrow':n>1&&n<7?d.toLocaleDateString('en-GB',{weekday:'short'}):d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}); };
  if(end&&end>due){
    // over several days: late once the last day has gone by, "today" while it's on
    const de=day(end), ediff=Math.round((de-today)/864e5), tail=endTime?' '+fmtTime(endTime):'';
    if(ediff<0)return{text:'overdue '+(-ediff)+'d',cls:'late',diff:ediff};
    if(diff<=0)return{text:(ediff===0?'ends today':'until '+name(de,ediff))+tail,cls:'today',diff:0};
    return{text:name(dt,diff)+(time?' '+fmtTime(time):'')+' → '+name(de,ediff)+tail,cls:diff===1?'soon':'',diff:diff};
  }
  const suffix=time?' '+fmtTime(time)+(endTime?'–'+fmtTime(endTime):''):'';
  if(diff<0)  return{text:'overdue '+(-diff)+'d'+suffix,cls:'late',diff:diff};
  if(diff===0)return{text:'today'+suffix,cls:'today',diff:diff};
  if(diff===1)return{text:'tomorrow'+suffix,cls:'soon',diff:diff};
  return{text:name(dt,diff)+suffix,cls:'',diff:diff};
}

/* ── icons ── */
const I={
  coach:'<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="1.2" y="3.4" width="6.6" height="5.2" rx="1.2" stroke="currentColor" stroke-width="1.3"/><path d="M7.8 5.4l3-1.6v4.4l-3-1.6" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  legion:'<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M1.5 1.5l7 7M10.5 1.5l-7 7M7.5 9.5l2 -2M4.5 9.5l-2-2M8.6 8.6l1.9 1.9M3.4 8.6l-1.9 1.9" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  check:'<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2 6.5L4.8 9.2 10 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x:    '<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  pen:  '<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M8.5 1.8l1.7 1.7L4 9.7l-2.3.6.6-2.3 6.2-6.2z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
  chev: '<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  grip: '<svg width="8" height="13" viewBox="0 0 8 13" fill="currentColor"><circle cx="2" cy="2" r="1.3"/><circle cx="6" cy="2" r="1.3"/><circle cx="2" cy="6.5" r="1.3"/><circle cx="6" cy="6.5" r="1.3"/><circle cx="2" cy="11" r="1.3"/><circle cx="6" cy="11" r="1.3"/></svg>',
  bell: '<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M3 8.6V5.4a3 3 0 0 1 6 0v3.2l1 1.1H2l1-1.1z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5 10.9h2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  cal:  '<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><rect x="1" y="2" width="10" height="9" rx="1.5" stroke="currentColor" stroke-width="1.3"/><path d="M1 5h10" stroke="currentColor" stroke-width="1.3"/><path d="M4 1v2M8 1v2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  snooze:'<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="6" r="4.7" stroke="currentColor" stroke-width="1.3"/><path d="M6 3.8V6l1.8 1.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bot:  '<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><rect x="1.8" y="3.8" width="8.4" height="6.4" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M6 1.4v2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="4.4" cy="7" r=".9" fill="currentColor"/><circle cx="7.6" cy="7" r=".9" fill="currentColor"/></svg>',
  mic:  '<svg width="13" height="13" viewBox="0 0 12 12" fill="none"><rect x="4.1" y="1" width="3.8" height="6.4" rx="1.9" stroke="currentColor" stroke-width="1.3"/><path d="M2.4 5.8a3.6 3.6 0 0 0 7.2 0M6 9.4V11M4.2 11h3.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  stop: '<svg width="11" height="11" viewBox="0 0 12 12"><rect x="2.5" y="2.5" width="7" height="7" rx="1.2" fill="currentColor"/></svg>',
  camera:'<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M1.2 4.2c0-.6.4-1 1-1h1.5l.9-1.3h2.8l.9 1.3h1.5c.6 0 1 .4 1 1v4.9c0 .6-.4 1-1 1H2.2c-.6 0-1-.4-1-1V4.2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="6" cy="6.5" r="1.8" stroke="currentColor" stroke-width="1.2"/></svg>',
  human:'<svg width="11" height="11" viewBox="0 0 12 12" fill="none"><circle cx="6" cy="3.8" r="2.1" stroke="currentColor" stroke-width="1.3"/><path d="M2 10.8c.5-2.1 2.1-3.3 4-3.3s3.5 1.2 4 3.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
};

/* ── dom helpers ── */
const $=function(id){ return document.getElementById(id); };
function el(tag,cls,text){ const n=document.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; }
function iconBtn(svg,label,extraCls){ const b=el('button','icon'+(extraCls?' '+extraCls:'')); b.innerHTML=svg; b.setAttribute('aria-label',label); return b; }

/* ── sort key: overdue, then today, then undated, then tomorrow onward; pin overrides ── */
function getSortKey(t){
  if(t.pin!=null) return t.pin;
  if(t.due){
    const p=t.due.split('-').map(Number); const dt=new Date(p[0],p[1]-1,p[2]);
    if(t.dueTime){ const tm=t.dueTime.split(':').map(Number); dt.setHours(tm[0],tm[1],0,0); }
    return dt.getTime();
  }
  // undated: in the last minute of today — after today's tasks (latest time 23:59), before
  // tomorrow's — oldest first (creation time squeezed into that minute, ~1s apart still distinct)
  const tomorrow=todayStart(); tomorrow.setDate(tomorrow.getDate()+1);
  const slot=Math.min(58000,Math.max(0,((t.created||0)-1.7e12)/4e11*58000));
  return tomorrow.getTime()-59000+slot;
}

/* ── drag to reorder ── */
let dragId=null;
function clearDropMarks(){ document.querySelectorAll('.drop-above,.drop-below').forEach(function(n){ n.classList.remove('drop-above','drop-below'); }); }
// Dragging sets a numeric 'pin' on the task that overrides due-date sort.
// Tasks with pin=null always auto-sort by due date.
function dragTask(srcId,targetId,before){
  const src=state.tasks.find(function(x){ return x.id===srcId; });
  if(!src||srcId===targetId) return;
  const sorted=state.tasks.filter(function(t){ return !t.done; }).slice().sort(function(a,b){ return getSortKey(a)-getSortKey(b); });
  const ti=sorted.findIndex(function(x){ return x.id===targetId; });
  if(ti===-1) return;
  let lo,hi;
  if(before){
    hi=getSortKey(sorted[ti]);
    lo=ti>0?getSortKey(sorted[ti-1]):hi-86400000*366;
  } else {
    lo=getSortKey(sorted[ti]);
    hi=ti<sorted.length-1?getSortKey(sorted[ti+1]):lo+86400000*366;
  }
  src.pin=(lo+hi)/2;
  touch();
}
function makeDraggable(li,t){
  li.addEventListener('dragstart',function(e){ dragId=t.id; li.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; try{e.dataTransfer.setData('text/plain',t.id);}catch(_e){} });
  li.addEventListener('dragend',function(){ li.draggable=false; li.classList.remove('dragging'); dragId=null; clearDropMarks(); });
  li.addEventListener('dragover',function(e){
    if(!dragId||dragId===t.id) return; e.preventDefault(); e.dataTransfer.dropEffect='move';
    const r=li.getBoundingClientRect(); const before=(e.clientY-r.top)<r.height/2;
    clearDropMarks(); li.classList.add(before?'drop-above':'drop-below');
  });
  li.addEventListener('dragleave',function(){ li.classList.remove('drop-above','drop-below'); });
  li.addEventListener('drop',function(e){
    e.preventDefault(); if(!dragId||dragId===t.id) return;
    const r=li.getBoundingClientRect(); const before=(e.clientY-r.top)<r.height/2;
    const id=dragId; dragId=null; clearDropMarks(); dragTask(id,t.id,before);
  });
}

// a background sync swaps task objects, so always act on the live copy
function liveTask(t){ return state.tasks.find(function(x){ return x.id===t.id; })||t; }
// one short, crisp tick on the phone for the few moments that matter (nothing on a computer).
// Every moment is a single pulse in one of three strengths; nothing buzzes twice or rattles.
function buzz(kind){
  // Settings > Vibration turns them all off, on this phone only (wiring.js)
  try{ if(localStorage.getItem('buzz.off')==='1')return; }catch(e){}
  // no JS bundler in the phone app, so call the native plugin through the bridge directly
  const cap=window.Capacitor;
  if(!cap||typeof cap.nativePromise!=='function')return;
  const call=function(plugin,method,opts){ try{ const p=cap.nativePromise(plugin,method,opts||{}); if(p&&p.catch)p.catch(function(){}); }catch(e){} };
  // soft: barely there (a pick, a tab, a card settling, the Agent replied)
  // click: you did something (added, sent, deleted, picked up, planned for today)
  // confirm: you finished something (ticked off, deck cleared)
  const FEEL={ tap:'soft', tick:'soft', tab:'soft', snap:'soft', undo:'soft', answer:'soft', tmrw:'soft',
    add:'click', send:'click', grab:'click', delete:'click', today:'click', shake:'click',
    check:'confirm', complete:'confirm', done:'confirm' };
  const feel=FEEL[kind]; if(!feel)return;
  try{
    // Android: the effects the phone's maker tuned for its motor (TickPlugin.java); the Haptics plugin's timed buzzes are long and heavy
    if(typeof cap.isPluginAvailable==='function'&&cap.isPluginAvailable('Tick'))call('Tick','tick',{kind:feel==='soft'?'tick':feel});
    else if(feel==='soft'&&typeof cap.getPlatform==='function'&&cap.getPlatform()==='ios'){ call('Haptics','selectionStart'); call('Haptics','selectionChanged'); call('Haptics','selectionEnd'); } // iPhone: its picker tick
    else call('Haptics','impact',{style:feel==='confirm'?'MEDIUM':'LIGHT'});
  }catch(e){}
}
