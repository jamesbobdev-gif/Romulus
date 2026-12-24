/* Repeating to-dos: tick one off and the next copy appears with the next due date.
   A streak is how many in a row were ticked off on time (on or before their due date). The count rides on the
   next copy (recur.streak, and recur.best for the longest), so clearing finished tasks doesn't lose it; one
   ticked off late starts over at nothing.
   (Agent tasks have their own schedule, t.repeat, in agent-chat.js; this is t.recur, for the other lists.)
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   Also loaded by test/recur.test.js, so the date maths here uses no page globals. */
'use strict';

const RECUR_OPTIONS=[['','Doesn’t repeat'],['day','Every day'],['weekday','Weekdays'],['week','Every week'],['2week','Every 2 weeks'],['month','Every month'],['year','Every year']];
const RECUR_CHIPS={day:'daily',weekday:'weekdays',week:'weekly','2week':'every 2 wks',month:'monthly',year:'yearly'};

function recurYmd(d){ return (typeof dayKey==='function'?dayKey:require('./util').dayKey)(d); }
function recurDate(s){ const p=s.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]); }
// one step of the rule; months and years keep the anchor day (the 31st stays the 31st, or the month's last day)
function recurStep(r,d){
  const n=new Date(d.getTime());
  if(r.every==='day')n.setDate(n.getDate()+1);
  else if(r.every==='weekday'){ do n.setDate(n.getDate()+1); while(n.getDay()===0||n.getDay()===6); }
  else if(r.every==='week')n.setDate(n.getDate()+7);
  else if(r.every==='2week')n.setDate(n.getDate()+14);
  else if(r.every==='month'||r.every==='year'){
    const dom=r.dom||d.getDate();
    const y=n.getFullYear()+(r.every==='year'?1:0), m=n.getMonth()+(r.every==='month'?1:0);
    const last=new Date(y,m+1,0).getDate();
    return new Date(y,m,Math.min(dom,last));
  }
  else return null;
  return n;
}
// The next due date after finishing one due on `due`: the first step of the rule that is after both
// that due date and today, so a task ticked off late doesn't come back already overdue.
function nextRecurDue(r,due,today){
  if(!r||!RECUR_CHIPS[r.every])return null;
  // by the day, not the clock: where the clocks go forward at midnight a date has no 00:00 and lands at 01:00
  let d=recurStep(r,recurDate(due||today));
  for(let i=0;d&&recurYmd(d)<=today&&i<5000;i++)d=recurStep(r,d);
  return d?recurYmd(d):null;
}
// The copy's id comes from the series and its date, so two devices that both make the next copy
// (one ticked it off, the other heard about it through sync) make the same task, and sync keeps one.
function recurCopyId(r,seriesFallback,nextDue){ return 'r-'+(r.series||seriesFallback)+'-'+nextDue; }

// what the next copy carries after one due on `due` was ticked off on `doneYmd`
function recurStreakNext(r,due,doneYmd){
  const onTime=!due||!doneYmd||doneYmd<=due;
  const streak=onTime?(Number(r&&r.streak)||0)+1:0;
  return {streak:streak,best:Math.max(Number(r&&r.best)||0,streak)};
}
// the chip's words: nothing until it's two in a row
function recurStreakText(r){ const n=Number(r&&r.streak)||0; return n>=2?n+' in a row':''; }

if(typeof module!=='undefined'&&module.exports){ module.exports={nextRecurDue:nextRecurDue,recurCopyId:recurCopyId,recurStreakNext:recurStreakNext,recurStreakText:recurStreakText}; }
else {
  // make the next copy of a ticked-off repeating task (once: recurNext remembers it)
  window.spawnRecur=function(t){
    if(!t||!t.recur||!t.done||t.recurNext||taskWs(t)==='agent')return false;
    const nextDue=nextRecurDue(t.recur,t.due,recurYmd(new Date()));
    if(!nextDue)return false;
    const id=recurCopyId(t.recur,t.id,nextDue);
    t.recurNext=id;
    if(state.tasks.some(function(x){ return x.id===id; }))return true;
    const c={id:id,title:t.title,done:false,due:nextDue,dueTime:t.dueTime||null,tag:t.tag||null,ws:taskWs(t),pin:null,
      subs:(t.subs||[]).map(function(s){ return {id:uid(),title:s.title,done:false,due:null}; }),
      googleEventId:null,created:Date.now(),
      recur:Object.assign({},t.recur,{series:t.recur.series||t.id},recurStreakNext(t.recur,t.dueEnd&&t.dueEnd>t.due?t.dueEnd:t.due,recurYmd(t.doneAt?new Date(t.doneAt):new Date())))};
    // a stretch keeps its length, and the reminder comes along (date-pop.js)
    if(t.dueEnd){ const a=t.due.split('-').map(Number), b=t.dueEnd.split('-').map(Number), n=nextDue.split('-').map(Number); const span=Math.round((new Date(b[0],b[1]-1,b[2])-new Date(a[0],a[1]-1,a[2]))/864e5); c.dueEnd=recurYmd(new Date(n[0],n[1]-1,n[2]+span)); }
    if(t.dueEndTime)c.dueEndTime=t.dueEndTime;
    if(t.remind)c.remind=t.remind;
    if(t.calRef)c.calRef=t.calRef;
    if(t.kind)c.kind=t.kind;
    if(t.notes)c.notes=t.notes;
    state.tasks.push(c);
    return true;
  };
  // re-opening a ticked-off repeating task takes back the copy it made, if that copy hasn't been touched
  window.unspawnRecur=function(t){
    if(!t||!t.recurNext)return;
    const c=state.tasks.find(function(x){ return x.id===t.recurNext; });
    delete t.recurNext;
    if(!c||c.done)return;
    state.tasks=state.tasks.filter(function(x){ return x!==c; });
    state.expanded.delete(c.id);
    state.tombstones.push({id:c.id,deletedAt:Date.now()});
  };
  // repeating tasks ticked off somewhere that doesn't make copies (Claude's task tools, an older phone build)
  window.spawnMissedRecurs=function(){
    let n=0;
    state.tasks.slice().forEach(function(t){ if(t.recur&&t.done&&!t.recurNext&&spawnRecur(t))n++; });
    return n;
  };
}
