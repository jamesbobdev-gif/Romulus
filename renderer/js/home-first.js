/* Home on a new install: nothing to set up before the first message. When one needs an AI and this computer has
   none, its card offers Romulus cloud (cloud-agent.js) or a free AI with one sign-in; the other things to connect
   are in Settings → Get set up (setup-list.js).
   Also which computer Romulus cloud may answer for: one with no AI (computerNoAi), and whether another computer
   could take the task instead (computerAlone).
   The part above the DOM code is tested in test/home-first.test.js. */
'use strict';

/* does another computer share these lists? doc: the ':devices' row (devices.js), mine: this device's id.
   null while the row has not been read: nothing is known yet, so nobody is told they are alone */
function otherComputer(doc,mine){
  if(!doc||!doc.devices)return null;
  return Object.keys(doc.devices).some(function(id){ const d=doc.devices[id]; return id!==mine&&!!d&&d.kind==='computer'; });
}
/* the card of a message that waits → {sub, acts: [[label, which, main]]}. cloud: cloudAgCan's answer, missing: no AI here */
function homeWaitWords(cloud,missing){
  if(cloud==='offer')return {sub:'Romulus cloud can answer this one and your next ones, up to your plan’s number each month. The AI and the Romulus server see the task and your notes about yourself, and keep neither.',
    acts:[['Use Romulus cloud','cloud',true]].concat(missing?[['Use my own AI','free']]:[])};
  if(cloud==='auto')return {sub:'Going to Romulus cloud.',acts:[]};
  if(missing)return {sub:'I need an AI connected first. One sign-in connects a free one.',acts:[['Connect a free AI','free',true],['Other AIs','ais']]};
  return {sub:'I’ll take this one. I’ll ask before anything final.',acts:[]};
}

if(typeof module!=='undefined'&&module.exports)module.exports={otherComputer,homeWaitWords};

/* ── the page ── */
// a computer with no AI connected (and no model of its own answering): it can't run a task itself yet.
// false until the AI status is back (wiring-ai.js sets window.agentAiReady), so nothing is offered on a guess
function computerNoAi(){ return !!(window.desktop&&window.desktop.agentRetry)&&window.agentAiReady!==undefined&&!anyAiReady(); }
// ...and no other computer syncs these lists: there is nobody to wait for
function computerAlone(){ return computerNoAi()&&otherComputer(window.devState&&window.devState.doc,typeof deviceId==='function'?deviceId():null)===false; }
function homeGoesToCloud(t){ return typeof window.cloudAgCan==='function'&&window.cloudAgCan(t)==='auto'; }
// home.js homeStatus: an Agent task nothing has started yet
function homeWaiting(t,out){
  const w=homeWaitWords(typeof window.cloudAgCan==='function'?window.cloudAgCan(t):'',homeAiMissing());
  const does={cloud:function(){ window.cloudAgYes(liveTask(t)); },free:homeConnectAi,ais:function(){ openSettingsAt('agentGroup','aiSection'); }};
  out.chip=['','waiting']; out.sub=w.sub;
  w.acts.forEach(function(a){ out.acts.push([a[0],does[a[1]],!!a[2]]); });
}
// one sign-in at OpenRouter makes a key and switches it on (wiring-ai.js quickConnectAi); the waiting task runs once it is in
async function homeConnectAi(){
  if(typeof window.quickConnectAi!=='function'){ openSettingsAt('agentGroup','aiSection'); return; }
  voiceToast('Finish signing in to OpenRouter in your browser. Your task starts once it connects.');
  try{ const r=await window.quickConnectAi(); if(!r||!r.ok)voiceToast('Didn’t connect: '+((r&&r.error)||'try again'),true); }
  catch(e){ voiceToast('Didn’t connect: try again',true); }
}
/* under Home's greeting, on a phone that doesn't sync yet: most who install it there have lists on a computer. It
   opens the camera straight away for the code the computer shows (pair.js Scan code). A computer has no such link */
function homeFirstLink(){
  if(syncEnabled()||(window.desktop&&window.desktop.aiStatus))return null;
  const b=el('button','home-link','Sync with my computer'); b.type='button';
  b.addEventListener('click',function(){
    homeWelcomed(); openSettingsAt(null,'syncSection');
    const scan=$('pairScanBtn'); if(scan&&!scan.hidden)scan.click();
  });
  const row=el('div','home-setup'); row.appendChild(b); return row;
}
