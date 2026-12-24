/* First launch, and the Agent tab before anything is connected.
   - The welcome card (once, ever, on To do): what to set up. Agent, Work and School share To do's page but
     keep their own first lines, so the card stays off them.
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

/* ── welcome card ── */
// sync.js calls this once it finds lists already online: a device joining an account skips the card
let welcomePending=false; // not answered yet
function markWelcomed(){
  try{ if(!localStorage.getItem(WELCOME_KEY))localStorage.setItem(WELCOME_KEY,String(Date.now())); }catch(e){}
  welcomePending=false;
  const card=$('welcomeCard'); if(card)card.hidden=true;
}
// lists.js render() calls this: the card shows on To do, and waits there while another tab is open
function drawWelcomeCard(){
  const card=$('welcomeCard'); if(card)card.hidden=!(welcomePending&&state.activeTab==='list');
}
(function(){
  let seen=true; try{ seen=!!localStorage.getItem(WELCOME_KEY); }catch(e){}
  const card=$('welcomeCard'); if(!card)return;
  if(seen)return;
  if(!isDesktopApp){ // phone: the AI lives on the computer
    $('welcomeAiBtn').hidden=true; $('welcomeSyncBtn').textContent='Sync with my computer';
  }
  welcomePending=true; drawWelcomeCard();
  const done=function(){ try{ localStorage.setItem(WELCOME_KEY,String(Date.now())); }catch(e){} welcomePending=false; card.hidden=true; };
  $('welcomeTasksBtn').addEventListener('click',done);
  $('welcomeDemoBtn').addEventListener('click',done); // demo.js puts the example to-dos on the list
  // the Agent tab, where "Pick an AI" leads with the free OpenRouter start (or, with an AI already
  // connected, the example tasks); the full list of AIs is a link away from there
  $('welcomeAiBtn').addEventListener('click',function(){ done(); switchTab('agent'); window.scrollTo(0,0); });
  // on the phone this opens the camera straight away for the code the computer shows (pair.js Scan code)
  $('welcomeSyncBtn').addEventListener('click',function(){
    done(); openSettingsAt(null,'syncSection');
    const scan=$('pairScanBtn'); if(!isDesktopApp&&scan&&!scan.hidden)scan.click();
  });
  // the Calendars & email picker (connect-accounts.js); a plain browser has no calendar accounts
  if(!(window.desktop&&window.desktop.calOverview)&&!window.phoneCal)$('welcomeCalBtn').hidden=true;
  $('welcomeCalBtn').addEventListener('click',function(){ done(); if(window.openConnect)window.openConnect(); else openSettingsAt('calGroup','gcalSection'); });
})();

/* ── no sync yet: recommend it ──
   A new user's tasks live only on this device. Until device sync is on, one line under the add box on To do
   says so and opens the sync steps (Home's greeting has its own sync link). The x puts it off for a week. It
   waits while the welcome card is up (that card has its own sync button), while the example to-dos are on
   the list (their own line shows then; one line at a time) and until the saved sync config has loaded. */
const SYNC_NUDGE_KEY='tasks.syncNudge.later';
const SYNC_NUDGE_SNOOZE=7*86400000;
let syncNudgeLoaded=!(syncState&&syncState.ready); // desktop: config.json is read async
if(!syncNudgeLoaded)syncState.ready.then(function(){ syncNudgeLoaded=true; drawSyncNudge(); },function(){ syncNudgeLoaded=true; drawSyncNudge(); });
function drawSyncNudge(){
  const bar=$('syncNudge'); if(!bar)return;
  let later=0; try{ later=+localStorage.getItem(SYNC_NUDGE_KEY)||0; }catch(e){}
  const welcoming=welcomePending;
  const onList=state.activeTab==='list';
  const demo=typeof isDemoTask==='function'&&state.tasks.some(isDemoTask);
  const show=syncNudgeLoaded&&!syncEnabled()&&!welcoming&&onList&&!demo&&Date.now()-later>SYNC_NUDGE_SNOOZE;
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
// the welcome card's choices close it: the bar can show from then on
['welcomeTasksBtn','welcomeAiBtn'].forEach(function(id){ const b=$(id); if(b)b.addEventListener('click',drawSyncNudge); });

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
