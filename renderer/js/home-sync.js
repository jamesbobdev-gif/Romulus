/* The Home conversation on every device: what he sent from the phone is in the chat on the computer, and the
   other way round.
   - The thread (home.js, localStorage 'home.thread.v1') travels in the shared settings record under its own name
     (shared-settings.js: the '<personal key>:settings' row, sealed like the list when the lists are encrypted).
     An older version of the app leaves a name it does not know alone, so nothing is lost on the way.
   - The two sides are joined message by message, never one whole thread over the other: a message is known by
     the time it was sent (at). One changed later (a reaction, "New topic", a quick answer arriving, the task
     moved to the other side) carries when (mod), and the later change wins; on a tie the shared one does, so
     every device lands on the same thread.
   - A message that reached a device twice is one message: once from here, and once read off the task's history
     (home.js homeAdopt). The earlier of the two stays, and a card made from the history gives way to the
     message that made the task.
   - A quick question still waiting for its answer stays on the device that asked it, unless it was asked of
     one of his computers (ask, home.js homeRelayAsk): that one travels, so a computer can answer it.
   - Only the newest 40 are kept, the same on every device.
   No DOM in here, so test/home-sync.test.js can load it in Node.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const HOME_SYNC_NAME='home.thread.v1'; // its name in the shared record
const HOME_SYNC_MAX=40;
const HOME_SYNC_SAME_MS=15000; // the same words on the same task this close together are one message (homeAdopt's rule)

function homeSyncMod(e){ return (e&&(e.mod||e.at))||0; }
// a message another device can show: a quick question with no answer yet is not one, unless it asks a computer for it
function homeSyncReady(e){ return !(e.quick&&!e.text&&!e.ask&&!e.pass); }
// the thread about to be saved against the one saved before → the same thread, each message that changed marked now
function homeSyncStamp(prev,next,now){
  const was={}; (prev||[]).forEach(function(e){ if(e&&e.at)was[e.at]=JSON.stringify(e); });
  return (next||[]).map(function(e){
    if(!e||!e.at||!was[e.at]||was[e.at]===JSON.stringify(e))return e;
    return Object.assign({},e,{mod:Math.max(now,homeSyncMod(e)+1)});
  });
}
// the thread as the shared record holds it ({v: its text}) → a list, empty when there is none or it can't be read
function homeSyncRead(rec){
  try{ const l=JSON.parse((rec&&rec.v)||'[]'); return Array.isArray(l)?l:[]; }catch(e){ return []; }
}
function homeSyncTidy(list,max){
  const sorted=list.slice().sort(function(a,b){ return a.at-b.at; }), out=[];
  sorted.forEach(function(e){
    // reached this device twice: the earlier one is already in
    if(e.id&&out.some(function(o){ return o.id===e.id&&o.said===e.said&&!o.reply===!e.reply&&!o.from===!e.from&&e.at-o.at<HOME_SYNC_SAME_MS; }))return;
    out.push(e);
  });
  // a card made from the task's history, when the message that made the task is here too. Romulus's own messages
  // (a task finished or waiting, "Sign in again") stay: dropped here, home-flow.js would only add them back
  return out.filter(function(e){
    return !(e.from==='task'&&!e.nudge&&!e.signin&&out.some(function(o){ return o!==e&&o.id===e.id&&!o.reply&&!o.from; }));
  }).slice(-max);
}
/* local: this device's thread. remote: the shared one. → {list: the thread to keep here, send: the thread to
   share, changedLocal, changedRemote} */
function homeSyncMerge(local,remote,max){
  max=max||HOME_SYNC_MAX;
  const by={};
  const put=function(e){
    if(!e||typeof e!=='object'||!(e.at>0)||typeof e.said!=='string')return;
    const c=by[e.at];
    if(!c||homeSyncMod(e)>homeSyncMod(c))by[e.at]=e;
  };
  (remote||[]).forEach(put); (local||[]).forEach(put); // the shared one first: this device's wins only when it is newer
  const all=Object.keys(by).map(function(k){ return by[k]; });
  const list=homeSyncTidy(all,max), send=homeSyncTidy(all.filter(homeSyncReady),max);
  return {list:list,send:send,
    changedLocal:JSON.stringify(list)!==JSON.stringify(local||[]),
    changedRemote:JSON.stringify(send)!==JSON.stringify(remote||[])};
}

if(typeof module!=='undefined'&&module.exports)module.exports={homeSyncMerge,homeSyncStamp,homeSyncRead,homeSyncReady,HOME_SYNC_NAME,HOME_SYNC_MAX};
