/* Two devices changing one task: both changes are kept when they touched different things.
   Sync picks one whole copy of a task, the one stamped later (sync.js mergeRemoteWs). So a due date set on the
   phone was lost when the title was changed on the computer a moment after. Each device now remembers what a
   task looked like the last time it and the server agreed (state.syncBase, kept in the tasks file, never sent).
   When two copies differ, the one stamped later still wins, and then each part of the other copy that changed
   since that agreed state, while the winner's did not, is put back in.
   Only what he edits by hand is merged this way (FM_PARTS). An Agent task's run (status, note, conversation,
   cart...) is written by one runner at a time and its fields belong together, so it stays whole.
   Careful by design: no agreed state for a task, or a losing copy that wasn't stamped after it (an old backup,
   a clock that runs behind), and the merge is exactly what it was before.
   Used by sync.js (mergeRemoteWs, syncOnce), core.js (currentDoc) and init.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

// the parts of a task merged on their own; fields that only make sense together are one part
const FM_PARTS=[['title'],['done','doneAt'],['due','dueTime','dueEnd','dueEndTime','remind'],['tag'],['pin'],['notes'],['subs'],['images'],['recur','recurNext']];

// "nothing there" reads the same however it was saved: missing, null, false, '' or an empty list
function fmPlain(v){ return v==null||v===false||v===''||(Array.isArray(v)&&!v.length)?null:v; }
function fmPartValue(t,part){
  if(part[0]==='done')return t.done?[true,t.doneAt||null]:null;
  if(part[0]==='subs')return fmPlain((Array.isArray(t.subs)?t.subs:[]).map(function(s){ return [s.id,String(s.title||''),!!s.done,s.due||null]; }));
  const vals=part.map(function(k){ return fmPlain(t[k]); });
  return vals.every(function(v){ return v===null; })?null:vals;
}
// a short fingerprint of one part (FNV-1a): enough to tell "changed" from "the same"
function fmHash(v){
  const s=JSON.stringify(v===undefined?null:v); let h=0x811c9dc5;
  for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,0x01000193); }
  return (h>>>0).toString(36);
}
function fmEntry(t){ return {at:t.updatedAt||0,h:FM_PARTS.map(function(p){ return fmHash(fmPartValue(t,p)); })}; }

// tasks as the server and this device now agree on them → {id: {at, h}}
function fmSnapshot(tasks){
  const out={};
  (Array.isArray(tasks)?tasks:[]).forEach(function(t){ if(t&&t.id)out[t.id]=fmEntry(t); });
  return out;
}
// base with one list's fresh snapshot put in, and tasks that are gone from this device dropped
function fmCommit(base,snap,liveIds){
  const out={}, src=Object.assign({},fmCleanBase(base),snap||{});
  Object.keys(src).forEach(function(id){ if(!liveIds||liveIds[id])out[id]=src[id]; });
  return out;
}
// what was saved, checked: anything odd is left out (and then that task merges the old way)
function fmCleanBase(base){
  const out={};
  if(!base||typeof base!=='object'||Array.isArray(base))return out;
  Object.keys(base).forEach(function(id){
    const e=base[id];
    if(e&&typeof e.at==='number'&&Array.isArray(e.h)&&e.h.length===FM_PARTS.length&&e.h.every(function(x){ return typeof x==='string'; }))out[id]={at:e.at,h:e.h};
  });
  return out;
}

/* winner = the copy the merge chose, loser = the other one, entry = what both agreed on last (or nothing).
   → winner itself when there is nothing to put back; else a new task: the winner with the loser's own changes,
   stamped just after both so every device takes it. */
function fmRescue(winner,loser,entry){
  if(!winner||!loser||!entry||!Array.isArray(entry.h)||entry.h.length!==FM_PARTS.length)return winner;
  if(!((loser.updatedAt||0)>(entry.at||0)))return winner; // not changed since they agreed (or its clock says so): leave it
  let out=null;
  FM_PARTS.forEach(function(part,i){
    const w=fmHash(fmPartValue(winner,part)), l=fmHash(fmPartValue(loser,part));
    if(w===l||l===entry.h[i]||w!==entry.h[i])return; // the same, or the loser didn't change it, or the winner did too
    if(!out)out=Object.assign({},winner);
    part.forEach(function(k){ if(loser[k]===undefined)delete out[k]; else out[k]=loser[k]; });
  });
  if(out)out.updatedAt=Math.max(winner.updatedAt||0,loser.updatedAt||0)+1;
  return out||winner;
}

if(typeof module!=='undefined'&&module.exports)module.exports={FM_PARTS,fmHash,fmPartValue,fmSnapshot,fmCommit,fmCleanBase,fmRescue};
