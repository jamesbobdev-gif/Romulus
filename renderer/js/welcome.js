/* First launch, and the Agent tab before anything is connected.
   - No welcome card: a new install opens on Home, and an empty To do list offers examples or an import.
   - The "turn on sync" line, once there is something to lose.
   - The Agent tab on this computer works without device sync (the agent runs here); what it does need
     is an AI. With none connected its empty state becomes "Pick an AI", and once tasks are waiting a
     nudge says they can't run yet. Sync is offered as "also on your phone".
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';
const WELCOME_KEY='tasks.welcomed.v1';
const isDesktopApp=!!(window.desktop&&window.desktop.aiStatus);

// open Settings with one group expanded and one panel in view
function openSettingsAt(groupId,panelId){
  setSettingsOpen(true);
  const g=groupId&&$(groupId); if(g&&'open' in g)g.open=true;
  const p=panelId&&$(panelId);
  if(window.agentProfileFor)window.agentProfileFor(p||g); // the Agent's own settings are on his profile (agent-profile.js)
  for(let d=p&&p.closest('details');d;d=d.parentElement&&d.parentElement.closest('details'))d.open=true; // the panel and every fold it sits in
  requestAnimationFrame(function(){ const n=p||g; if(n)n.scrollIntoView({block:'start',behavior:'smooth'}); });
}

/* ── a new install: nothing to answer first ──
   The app opens on Home, ready for a message. All that is left of the old welcome card is two links under an
   empty To do list (examples to try things on: demo.js; tasks from another app: task-import.js), until the
   first task is there. An AI, the phone and calendars are asked for when something needs them, and are listed
   in Settings → Get set up (setup-list.js). */
function welcomedYet(){ try{ return !!localStorage.getItem(WELCOME_KEY); }catch(e){ return true; } }
// a device joining an account gets here too, once its tasks arrive (drawFirstLinks). A new install's own empty
// list going online is not that: sync used to mark it welcomed on the first round, and the links were gone in seconds
function markWelcomed(){
  try{ if(!localStorage.getItem(WELCOME_KEY))localStorage.setItem(WELCOME_KEY,String(Date.now())); }catch(e){ /* storage off: the links show again next time */ }
  const row=$('welcomeCard'); if(row)row.hidden=true;
}
// lists.js render() calls this
function drawFirstLinks(){
  const row=$('welcomeCard'); if(!row)return;
  if(state.tasks.length&&!welcomedYet())markWelcomed();
  const importing=$('importCard')&&!$('importCard').hidden;
  row.hidden=welcomedYet()||state.activeTab!=='list'||state.tasks.length>0||!!state.search||importing;
}

/* ── no sync yet: recommend it ──
   A new user's tasks live only on this device. Until device sync is on, one line under the add box on To do
   says so and opens the sync steps. The x puts it off for a week. It waits until there is something to lose
   (five tasks of their own, or a day since the first start: syncNudgeDue), while the example to-dos are on the
   list (their own line shows then; one line at a time) and until the saved sync config has loaded. */
const SYNC_NUDGE_KEY='tasks.syncNudge.later';
const SYNC_NUDGE_SNOOZE=7*86400000;
const FIRST_RUN_KEY='tasks.firstRun.v1'; // when this device first ran a version that keeps it
const SYNC_NUDGE_TASKS=5, SYNC_NUDGE_AFTER=86400000;
let firstRunAt=0;
try{ firstRunAt=+localStorage.getItem(FIRST_RUN_KEY)||0; if(!firstRunAt){ firstRunAt=Date.now(); localStorage.setItem(FIRST_RUN_KEY,String(firstRunAt)); } }catch(e){ /* storage off: no first day to wait for */ }
function syncNudgeDue(count,firstAt,now){ return count>=SYNC_NUDGE_TASKS||now-firstAt>=SYNC_NUDGE_AFTER; }
let syncNudgeLoaded=!(syncState&&syncState.ready); // desktop: config.json is read async
if(!syncNudgeLoaded)syncState.ready.then(function(){ syncNudgeLoaded=true; drawSyncNudge(); },function(){ syncNudgeLoaded=true; drawSyncNudge(); });
function drawSyncNudge(){
  const bar=$('syncNudge'); if(!bar)return;
  let later=0; try{ later=+localStorage.getItem(SYNC_NUDGE_KEY)||0; }catch(e){}
  const onList=state.activeTab==='list';
  const demo=typeof isDemoTask==='function'&&state.tasks.some(isDemoTask);
  const show=syncNudgeLoaded&&!syncEnabled()&&onList&&!demo&&syncNudgeDue(state.tasks.length,firstRunAt,Date.now())&&Date.now()-later>SYNC_NUDGE_SNOOZE;
  if(show&&!bar.dataset.drawn){
    bar.dataset.drawn='1';
    $('syncNudgeText').textContent=isDesktopApp
      ?'Your tasks are only on this computer.'
      :'Your tasks are only on this phone.';
  }
  bar.hidden=!show;
}
$('syncNudgeBtn').addEventListener('click',function(){ openSettingsAt(null,'syncSection'); });
$('syncNudgeLater').addEventListener('click',function(){ try{ localStorage.setItem(SYNC_NUDGE_KEY,String(Date.now())); }catch(e){} drawSyncNudge(); });

/* ── Agent tab: an AI, or not yet ── */
// wiring-ai.js keeps window.agentAiReady current (any cloud AI switched on and able to run); the local model counts too
function anyAiReady(){
  return !!window.agentAiReady||!!(typeof localStat!=='undefined'&&localStat&&localStat.configured&&localStat.online);
}
// called from lists.js render(): onAgent = the Agent tab is showing, tasks = its tasks, es = the empty-state line
function drawAgentSetup(onAgent,tasks,es){
  const card=$('agentSetupCard'), nudge=$('agentNudge'), hint=$('agentSyncHint');
  const log=$('actionsSection'); if(log)log.hidden=!onAgent; // What the Agent did, under its tasks
  if(!card)return;
  const show=onAgent&&isDesktopApp;
  const ready=anyAiReady(), known=window.agentAiReady!==undefined; // undefined: status not back yet, say nothing
  const none=show&&known&&!ready;
  card.hidden=!(none&&tasks.length===0);
  if(!card.hidden)es.hidden=true;
  const waiting=tasks.filter(function(t){ return !t.done&&(t.status||'queued')==='queued'; }).length;
  nudge.hidden=!(none&&waiting>0);
  if(!nudge.hidden)$('agentNudgeText').textContent=(waiting===1?'1 task is':waiting+' tasks are')+' waiting, but no AI is connected.';
  hint.hidden=!(show&&known&&ready&&!agentConfigured());
  drawAgentExamples(onAgent&&tasks.length===0&&(!isDesktopApp||known&&ready));
}

/* ── Agent tab, empty: things to try ──
   The first is safe to run on any AI and shows the whole loop (it searches, comes back with an answer).
   A tap puts the words in the add box; Add (or Enter) hands it over, so nothing starts by surprise. */
const AGENT_EXAMPLES=[
  'Find 3 easy dinner recipes for tonight',
  'Compare prices for AirPods Pro at Amazon, Walmart and Target',
  'Find the cheapest flight to Denver next month',
  'Draft a polite email asking my landlord to fix the heater',
  'What’s on this weekend near me that’s free?'
];
function drawAgentExamples(show){
  const box=$('agentExamples'); if(!box)return;
  box.hidden=!show; if(!show||box.dataset.drawn)return;
  box.dataset.drawn='1';
  AGENT_EXAMPLES.forEach(function(text){
    const b=document.createElement('button'); b.type='button'; b.className='agent-example'; b.textContent=text;
    b.addEventListener('click',function(){ const ti=$('newTitle'); ti.value=text; ti.focus(); ti.setSelectionRange(text.length,text.length); });
    box.appendChild(b);
  });
}
if(isDesktopApp){
  $('agentSetupBtn').addEventListener('click',function(e){ e.preventDefault(); openSettingsAt('agentGroup','aiSection'); });
  // one click: OpenRouter's sign-in makes a key and switches it on (wiring-ai.js quickConnectAi); the examples show next
  $('agentQuickBtn').addEventListener('click',async function(){
    const b=this, st=$('agentQuickStatus');
    if(typeof window.quickConnectAi!=='function'){ openSettingsAt('agentGroup','aiSection'); return; }
    b.disabled=true; b.textContent='Finish in your browser…'; st.textContent='';
    try{ const r=await window.quickConnectAi(); if(!r.ok)st.textContent='Didn’t connect: '+(r.error||'try again'); }
    catch(e){ st.textContent='Didn’t connect: try again'; }
    b.disabled=false; b.textContent='Connect free with OpenRouter ↗';
  });
  $('agentNudgeBtn').addEventListener('click',function(){ openSettingsAt('agentGroup','aiSection'); });
  $('agentSyncLink').addEventListener('click',function(e){ e.preventDefault(); openSettingsAt(null,'syncSection'); });
}
