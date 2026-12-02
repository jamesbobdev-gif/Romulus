/* Old Agent conversations stay off the sync server.
   An Agent task carries its whole conversation (history), and the Agent list is uploaded whole on every
   change, so finished tasks' conversations were most of what each sync sent. Once a finished task has sat
   untouched for HIST_KEEP_DAYS, it gets histFrom (a time): what was said before then stays on the devices
   that already have it (this one's tasks file keeps it all, so the conversation, the log and the year in
   review read as before) and no longer goes up. Anything said from then on syncs as usual, so replying to
   an old task still works everywhere. A device added later shows such a task without its old conversation.
   Used by sync.js (wsDoc, mergeRemoteWs, syncOnce).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const HIST_KEEP_DAYS=7;
function histAt(e){ return (e&&e.at)||0; }
// the part of a task's conversation its online copy carries
function histSynced(t){
  const h=Array.isArray(t.history)?t.history:[];
  return t.histFrom?h.filter(function(e){ return histAt(e)>=t.histFrom; }):h;
}
// the task as it goes up: without what was said before histFrom (the task itself is left alone)
function histUpForm(t){
  if(!t.histFrom||!Array.isArray(t.history))return t;
  const kept=histSynced(t);
  return kept.length===t.history.length?t:Object.assign({},t,{history:kept});
}
// a newer copy from online replaces this device's: the old conversation this device holds stays in front of it
function histCarry(winner,mine){
  if(winner.compressed)return winner; // its conversation was swapped for a summary (below): none of the old one comes back
  if(!winner.histFrom||!mine||!Array.isArray(mine.history))return winner;
  const old=mine.history.filter(function(e){ return histAt(e)<winner.histFrom; });
  if(!old.length)return winner;
  return Object.assign({},winner,{history:old.concat(histSynced(winner))});
}
/* Marks the finished Agent tasks nobody has touched for HIST_KEEP_DAYS → how many. One that repeats or waits
   on a trigger runs again by itself and wants its conversation wherever it runs, so those are left whole. */
function histArchive(tasks,now){
  const cut=now-HIST_KEEP_DAYS*86400000; let n=0;
  tasks.forEach(function(t){
    if(t.ws!=='agent'||!(t.done||t.status==='done')||t.repeat||t.trigger||t.compressed)return; // a summary is small: it goes everywhere
    if((t.updatedAt||0)>cut||!histSynced(t).length)return;
    t.histFrom=now; t.updatedAt=now; n++; // newer than every other copy, so each device takes it
  });
  return n;
}

/* Compression: while his computer is idle, his own model (agent/task-compress.js) reads a long finished Agent task
   and writes a short summary of it. The conversation is then swapped for that one summary line, on every device
   (compressed: when, newer than every other copy). The whole conversation is kept on that computer, sealed like
   the tasks file, so nothing is lost; it just stops filling every device and every sync.
   Which tasks: finished Agent tasks, untouched for COMPRESS_AFTER_DAYS, not repeating or on a trigger (those run
   again and want their conversation), and long enough to be worth it. */
const COMPRESS_AFTER_DAYS=3, COMPRESS_MIN_CHARS=1500;
function histChars(t){ return (Array.isArray(t.history)?t.history:[]).reduce(function(n,h){ return n+String((h&&h.text)||'').length; },0); }
function histLastAt(t){ return (Array.isArray(t.history)?t.history:[]).reduce(function(m,h){ return Math.max(m,histAt(h)); },0); }
function compressWanted(t,now){
  return !!t&&t.ws==='agent'&&!!(t.done||t.status==='done')&&!t.repeat&&!t.trigger&&!t.compressed&&
    (t.updatedAt||0)<=now-COMPRESS_AFTER_DAYS*86400000&&histChars(t)>=COMPRESS_MIN_CHARS;
}
/* the summary onto its task → true when it was put on. u: {id, upTo (the last message's time it was written from),
   summary}. A task that was reopened, replied to or changed since is left whole. */
function compressApply(tasks,u,now){
  const t=(tasks||[]).find(function(x){ return x&&x.id===u.id; });
  const text=String((u&&u.summary)||'').trim();
  if(!t||!text||t.compressed||!(t.done||t.status==='done')||histLastAt(t)!==u.upTo)return false;
  // the answers' times and who wrote them stay, for the Year in review (year-review.js yrRuns)
  const runs=(Array.isArray(t.runs)?t.runs:[]).concat(t.history.filter(function(h){ return h&&h.who==='claude'&&h.at; })
    .map(function(h){ return [h.at,h.lane==='local'?'local':h.via||'claude']; }));
  t.history=[{who:'sys',text:'Summary of the conversation: '+text.slice(0,1200),at:u.upTo}];
  if(runs.length)t.runs=runs;
  delete t.histFrom;
  t.compressed=now; t.updatedAt=now; // newer than every other copy, so each device takes it
  return true;
}

// the summaries his computer's model wrote (agent/task-compress.js) go onto their tasks here, and sync from here
if(typeof window!=='undefined'&&window.desktop&&window.desktop.onTasksCompressed){
  window.desktop.onTasksCompressed(function(items){
    const now=Date.now(); let n=0;
    (Array.isArray(items)?items:[]).forEach(function(u){ if(compressApply(state.tasks,u,now))n++; });
    if(n){ touch(); if(typeof renderActive==='function')renderActive(); }
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HIST_KEEP_DAYS, histSynced, histUpForm, histCarry, histArchive,
  COMPRESS_AFTER_DAYS, COMPRESS_MIN_CHARS, histChars, histLastAt, compressWanted, compressApply };
