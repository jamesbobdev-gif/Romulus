/* Reminders on a to-do: "Remind" in the date popup (date-pop.js) keeps a short code on the task, t.remind.
     a day with no time:  d0 on the day, d1 the day before, d2 two days before, d7 a week before, all at 9:00am
     a day with a time:   m0 at the time, m5 / m10 / m15 / m30 / m60 / m120 minutes before, m1440 / m2880 a day or two before
   The code moves with the task: change the date and the reminder follows it; a repeat's next copy keeps it.
   On a computer the page shows the notification itself while Romulus is open (and one missed in the last
   day shows when it opens). On a phone they are set ahead of time (Capacitor LocalNotifications), so they
   arrive with the app closed. Never for Agent tasks, and never for one that is ticked off.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const REMIND_DAY=[['','None'],['d0','On the day (9:00am)'],['d1','1 day before (9:00am)'],['d2','2 days before (9:00am)'],['d7','1 week before (9:00am)']];
const REMIND_TIMED=[['','None'],['m0','At the time'],['m5','5 minutes before'],['m10','10 minutes before'],['m15','15 minutes before'],['m30','30 minutes before'],['m60','1 hour before'],['m120','2 hours before'],['m1440','1 day before'],['m2880','2 days before']];
function remindOptions(timed){ return timed?REMIND_TIMED:REMIND_DAY; }
// the same reminder once a time is added to the day, or taken off it; an unknown code → null
function remindFit(code,timed){
  code=String(code||''); if(!code)return null;
  const known=function(list){ return list.some(function(o){ return o[0]===code; }); };
  if(timed){
    if(known(REMIND_TIMED))return code;
    return ({d0:'m0',d1:'m1440',d2:'m2880',d7:'m2880'})[code]||null;
  }
  if(known(REMIND_DAY))return code;
  if(!/^m\d+$/.test(code))return null;
  const n=Number(code.slice(1)); return n>=2880?'d2':n>=1440?'d1':'d0';
}
// when a task's reminder goes off (ms), or null
function remindAt(t){
  if(!t||!t.due||!t.remind)return null;
  const code=String(t.remind), n=Number(code.slice(1)), p=String(t.due).split('-').map(Number);
  if(!/^[dm]\d+$/.test(code)||p.length!==3||p.some(isNaN))return null;
  if(code[0]==='d')return new Date(p[0],p[1]-1,p[2]-n,9,0,0,0).getTime();
  if(!t.dueTime)return null;
  const h=String(t.dueTime).split(':').map(Number);
  return new Date(p[0],p[1]-1,p[2],h[0]||0,h[1]||0,0,0).getTime()-n*60000;
}
// the ones to show now: time has come (within the last day), not ticked off, not shown before. fired: {id: at}
function remindDue(tasks,now,fired){
  fired=fired||{};
  return (tasks||[]).filter(function(t){
    if(!t||t.done||t.ws==='agent')return false;
    const at=remindAt(t);
    return at!==null&&at<=now&&at>now-864e5&&fired[t.id]!==at;
  });
}
// the line under the title: "Today at 3:00pm", "Tomorrow", "Fri, Dec 12"
function remindBody(t,now){
  const p=String(t.due).split('-').map(Number), d=new Date(p[0],p[1]-1,p[2]);
  const base=new Date(now||Date.now()); base.setHours(0,0,0,0);
  const diff=Math.round((d-base)/864e5);
  let day=diff===0?'Today':diff===1?'Tomorrow':diff===-1?'Yesterday':d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
  if(t.dueTime){ const h=String(t.dueTime).split(':').map(Number); const x=new Date(2000,0,1,h[0],h[1]); day+=' at '+x.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(' ','').toLowerCase(); }
  return 'Due '+day.charAt(0).toLowerCase()+day.slice(1);
}

if(typeof module!=='undefined'&&module.exports)module.exports={REMIND_DAY,REMIND_TIMED,remindOptions,remindFit,remindAt,remindDue,remindBody};

if(typeof document!=='undefined'&&typeof state!=='undefined'){
  const REMIND_FIRED_KEY='tasks.remindFired', REMIND_SET_KEY='tasks.remindSet';
  const remindRead=function(key){ try{ return JSON.parse(localStorage.getItem(key)||'{}')||{}; }catch(e){ return {}; } };
  const remindWrite=function(key,v){ try{ localStorage.setItem(key,JSON.stringify(v)); }catch(e){} };
  // one notification id per to-do, steady across restarts (bill-reminders.js uses the same idea with another seed)
  const remindNoteId=function(id){ let h=7; for(let i=0;i<id.length;i++)h=(h*33+id.charCodeAt(i))|0; return 1000000000+Math.abs(h)%1000000000; };
  const remindPhone=function(){
    const cap=window.Capacitor;
    if(!cap||typeof cap.nativePromise!=='function'||!(cap.isPluginAvailable&&cap.isPluginAvailable('LocalNotifications')))return null;
    return function(method,opts){ try{ return Promise.resolve(cap.nativePromise('LocalNotifications',method,opts||{})).catch(function(){}); }catch(e){ return Promise.resolve(); } };
  };
  // called after each save and sync (core.js persist, sync.js), and on a timer on a computer
  window.taskReminders=function(){
    const call=remindPhone(), now=Date.now();
    if(call){
      // the phone: set the ones still ahead, cancel the ones that changed or went away
      const had=remindRead(REMIND_SET_KEY), want={}, cancel=[], add=[];
      state.tasks.forEach(function(t){ if(t.done||taskWs(t)==='agent')return; const at=remindAt(t); if(at!==null&&at>now)want[t.id]={at:at,t:t}; });
      Object.keys(had).forEach(function(id){ if(!want[id]||want[id].at!==had[id])cancel.push({id:remindNoteId(id)}); });
      Object.keys(want).forEach(function(id){ if(had[id]!==want[id].at)add.push({id:remindNoteId(id),title:want[id].t.title,body:remindBody(want[id].t,want[id].at),schedule:{at:new Date(want[id].at)}}); });
      const next={}; Object.keys(want).forEach(function(id){ next[id]=want[id].at; });
      remindWrite(REMIND_SET_KEY,next);
      if(!cancel.length&&!add.length)return;
      (cancel.length?call('cancel',{notifications:cancel}):Promise.resolve()).then(function(){
        if(!add.length)return;
        return call('requestPermissions').then(function(){ return call('schedule',{notifications:add}); });
      });
      return;
    }
    if(!window.Notification||Notification.permission==='denied')return;
    const fired=remindRead(REMIND_FIRED_KEY);
    const due=remindDue(state.tasks.map(function(t){ return taskWs(t)==='agent'?null:t; }),now,fired);
    if(!due.length)return;
    due.forEach(function(t){
      fired[t.id]=remindAt(t);
      try{
        const n=new Notification(t.title,{body:remindBody(t,now),silent:false});
        n.onclick=function(){ try{ window.focus(); if(typeof openTaskById==='function')openTaskById(t.id); }catch(e){} };
      }catch(e){}
    });
    // forget the ones whose task is gone
    const live={}; state.tasks.forEach(function(t){ live[t.id]=1; });
    Object.keys(fired).forEach(function(id){ if(!live[id])delete fired[id]; });
    remindWrite(REMIND_FIRED_KEY,fired);
  };
  setTimeout(window.taskReminders,5000);
  setInterval(window.taskReminders,20000);
}
