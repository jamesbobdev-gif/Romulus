/* A task's row in a list: its tick, title, chips and buttons, and what an Agent task is busy with.
   Opening a row shows its panel (task-panel.js); lists.js puts the rows on the page.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── main task row ── */
// "Settings → AI connections" in a title (the reconnect to-dos, agent/reconnect.js) becomes a link to that spot
const SETTINGS_SPOTS={
  'AI connections':function(){ return ['agentGroup',typeof isDesktopApp!=='undefined'&&!isDesktopApp?'aiPhoneSection':'aiSection']; },
  'Local model':function(){ return ['agentGroup','localSection']; },
  'Device sync':function(){ return [null,'syncSection']; },
  'Calendar & email':function(){ return ['calGroup','gcalSection']; }
};
const SETTINGS_LINK_RE=/Settings → (AI connections|Local model|Device sync|Calendar & email)/g;
function titleWithSettingsLinks(text){
  const span=el('span','title');
  let last=0, m; SETTINGS_LINK_RE.lastIndex=0;
  while((m=SETTINGS_LINK_RE.exec(text))){
    if(m.index>last)span.appendChild(document.createTextNode(text.slice(last,m.index)));
    const a=el('a','title-link',m[0]); a.href='#'; const spot=SETTINGS_SPOTS[m[1]]();
    a.addEventListener('click',function(e){ e.preventDefault(); e.stopPropagation(); openSettingsAt(spot[0],spot[1]); });
    span.appendChild(a); last=m.index+m[0].length;
  }
  if(last<text.length)span.appendChild(document.createTextNode(text.slice(last)));
  return span;
}
function buildRow(t,canDrag){
  const li=el('li','task'+(t.done?' done':'')+(t.id===state.selectedId?' selected':''));
  li.dataset.id=t.id;
  const row=el('div','row');
  if(canDrag){
    const grip=el('div','grip'); grip.innerHTML=I.grip; grip.title='Drag to reorder'; grip.setAttribute('aria-hidden','true');
    grip.addEventListener('mousedown',function(){ li.draggable=true; });
    grip.addEventListener('mouseup',function(){ li.draggable=false; });
    row.appendChild(grip); makeDraggable(li,t);
  }
  const check=el('button','check'+(t.done?' on':'')); check.innerHTML=I.check;
  check.setAttribute('aria-label',t.done?'Mark as not done':'Mark as done');
  check.addEventListener('click',function(e){ e.stopPropagation(); toggleDone(t,li,check); });
  const title=titleWithSettingsLinks(t.title);
  const meta=el('div','meta'), chips=el('div','chips'), dateSlot=el('span','date-slot'); // chips wrap in their own box; the date gets a column of its own after them (styles.css), so dates line up down the list; the buttons sit beside it

  // subtask progress — turn red if any sub is overdue
  if(t.subs.length){
    const doneCount=t.subs.filter(function(s){ return s.done; }).length;
    const subLate=t.subs.filter(function(s){ return !s.done&&s.due&&dateInfo(s.due).diff<0; }).length;
    chips.appendChild(el('span','progress'+(subLate?' sub-late':''),doneCount+'/'+t.subs.length));
  }
  let dueDiff=null;
  const today=formatDate(new Date());
  // swiped to tomorrow's deck (swipe.js); with a due date it rides on the date chip instead of a second chip
  const movedLater=!t.done&&t.plan&&t.plan>today;
  if(t.due){
    const info=dateInfo(t.due,t.dueTime,t.dueEnd,t.dueEndTime);
    dueDiff=info.diff;
    const dateBtn=el('button','chip date'+(info.cls?' '+info.cls:''),info.text+(movedLater?' · tmrw':''));
    const agentDate=taskWs(t)==='agent';
    if(t.remind&&!t.done&&!agentDate){ const bell=el('span','chip-bell'); bell.innerHTML=I.bell; dateBtn.appendChild(bell); }
    dateBtn.title=(movedLater?'You swiped this to tomorrow. It comes back in tomorrow’s deck. ':'')+(t.remind&&!t.done&&!agentDate?'Reminder set. ':'')+'Click to change the date';
    // the date popup (date-pop.js): change the day, time, end, reminder or repeat right here, or go to the calendar from it
    dateBtn.addEventListener('click',function(e){
      e.stopPropagation();
      datePopOpen(dateBtn,taskDateValue(t),{key:'row-'+t.id,range:!agentDate,remind:!agentDate,repeat:!agentDate&&!t.done,cal:true,
        onChange:function(v){ const x=state.tasks.find(function(y){ return y.id===t.id; }); if(x)taskSetDate(x,v); }});
    });
    dateSlot.appendChild(dateBtn);
  }
  if(t.tag){
    const tagChip=el('button','chip tag',t.tag); tagChip.setAttribute('aria-label','Filter by tag '+t.tag);
    tagChip.addEventListener('click',function(e){ e.stopPropagation(); state.filter=(state.filter===t.tag)?null:t.tag; render(); });
    chips.appendChild(tagChip);
  }
  if(workConfigured()&&taskWs(t)==='work'&&state.wsFilter!=='work'&&state.activeTab!=='work'){
    chips.appendChild(el('span','chip ws','work'));
  }
  // what Plan your day decided: picked for today, or pushed to tomorrow's deck. Worded as a decision, not a
  // date, so it can't read as a second due date; and nothing when it would just repeat the due chip
  if(!t.done&&t.plan){
    if(t.plan===today&&t.planSet===today&&t.due!==today){ const c=el('span','chip plan','doing today'); c.title='You picked this for today'; chips.appendChild(c); }
    else if(movedLater&&!t.due){ const c=el('span','chip plan later','moved to tomorrow'); c.title='You swiped this to tomorrow. It comes back in tomorrow’s deck'; chips.appendChild(c); }
  }
  if(taskWs(t)==='school'){
    if(state.activeTab!=='school')chips.appendChild(el('span','chip school','school'));
    else {
      const k=schoolKind(t); if(k!=='regular')chips.appendChild(el('span','chip school',k));
      const f=schoolShowFrom(t);
      if(!t.done&&f&&todayStart()<f){ const c=el('span','chip later','in list '+f.toLocaleDateString('en-US',{month:'short',day:'numeric'})); c.title='Joins your To do list on this day'; chips.appendChild(c); }
    }
  }
  const isAgentTask=taskWs(t)==='agent';
  // the repeat chip: tap it to stop the repeat (asks first, so a stray tap doesn't end it)
  const repeatOffChip=function(rc,label,stop){
    rc.classList.add('tap'); rc.setAttribute('role','button'); rc.tabIndex=0;
    rc.title+=' — tap to stop repeating';
    const off=function(e){ e.stopPropagation(); if(!confirm('Stop repeating “'+t.title+'”?\n\nIt stays in your list; it just won’t come back '+(label==='weekdays'?'on weekdays':label)+'.'))return; stop(); touch(); };
    rc.addEventListener('click',off);
    rc.addEventListener('keydown',function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); off(e); } });
  };
  if(!isAgentTask&&t.recur&&!t.done&&RECUR_CHIPS[t.recur.every]){ const sk=recurStreakText(t.recur); const rc=el('span','chip recur','↻ '+RECUR_CHIPS[t.recur.every]+(sk?' · '+sk:'')); rc.title='Repeats: tick it off and the next one appears'+(sk?'. Ticked off on time '+sk+(t.recur.best>t.recur.streak?'; your longest run is '+t.recur.best:''):''); repeatOffChip(rc,RECUR_CHIPS[t.recur.every],function(){ t.recur=null; }); chips.appendChild(rc); }
  if(isAgentTask&&t.repeat){ const rl=t.repeat.every==='day'?'daily':t.repeat.every==='weekday'?'weekdays':'weekly'; const rc=el('span','chip st','↻ '+rl); rc.title=repeatText(t.repeat); repeatOffChip(rc,rl,function(){ t.repeat=null; t.nextRun=null; }); chips.appendChild(rc); }
  if(isAgentTask&&t.trigger&&t.trigger.kind){ const tc=el('span','chip st',TRIGGER_LABELS[t.trigger.kind]||'trigger'); tc.title='Starts '+triggerText(t.trigger); chips.appendChild(tc); }
  if(isAgentTask&&typeof isGoalTask==='function'&&isGoalTask(t)){ const gp=t.goalStarted?goalProgress(t):null; const gc=el('span','chip st','◎ goal'+(gp?' '+gp.finished+'/'+gp.total:'')); gc.title=gp?gp.finished+' of '+gp.total+' steps finished':'Planned first, then run in steps'; chips.appendChild(gc); }
  if(isAgentTask&&t.goalId){ const sc2=el('span','chip st','step '+(t.goalStep||'?')); const gl=state.tasks.find(function(x){ return x.id===t.goalId; }); sc2.title=gl?'Step '+t.goalStep+' of the goal “'+gl.title+'”':'A step of a goal'; if(gl){ sc2.classList.add('tap'); sc2.addEventListener('click',function(e){ e.stopPropagation(); openTaskById(gl.id); }); } chips.appendChild(sc2); }
  if(isAgentTask&&!t.done){
    const st=t.status==='working'?['working','working']:t.status==='needs-you'?(t.parked?['','stalled']:['needs','needs you']):t.status==='done'?(t.goalWait?['','next up']:t.goalStarted&&typeof goalProgress==='function'&&!goalProgress(t).all?['working','in steps']:t.trigger&&t.trigger.kind?['','watching']:['ready','finished']):(t.waitUntil&&t.waitUntil>Date.now())?['','after reset']:['','waiting'];
    const sc=el('span','chip st'+(st[0]?' '+st[0]:''),st[1]);
    if(t.status==='working')sc.insertBefore(busyStar(),sc.firstChild); // the same turning star as the open card (busy-line.js)
    sc.title=t.status==='needs-you'&&t.parked?'You parked this. The Agent’s answer is still in it':t.status==='needs-you'?'Expand for what the Agent needs from you':t.status==='working'?'Claude is on it':t.status==='done'?(t.goalWait?'Waits for the step before it to finish':t.goalStarted&&typeof goalProgress==='function'&&!goalProgress(t).all?'Its steps are running one after another':t.trigger&&t.trigger.kind?'Waiting for it to happen: starts '+triggerText(t.trigger):'Claude finished. Check it off when you’re happy'):'Queued for Claude’s next run';
    // "needs you" ⇄ "stalled": tap the chip to set it aside (still here, no longer counted as needing you) or bring it back
    if(t.status==='needs-you'){
      sc.classList.add('tap'); sc.setAttribute('role','button'); sc.tabIndex=0;
      sc.title=t.parked?'Stalled — tap to mark it as needing you again':'Needs you. Tap to set it aside';
      const flip=function(e){ e.stopPropagation(); if(t.parked)delete t.parked; else t.parked=true; touch(); };
      sc.addEventListener('click',flip);
      sc.addEventListener('keydown',function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); flip(e); } });
    }
    chips.appendChild(sc);
    // which worker it's assigned to (Claude on this computer, or your own model on the mini PC)
    if(t.lane==='local'){ const lc=el('span','chip st','The local model'); lc.title='Your own model on the local model handles this task'; chips.appendChild(lc); } // Claude is the usual case: no chip
  }
  // the row's buttons stay together on one line, so they never split around a wrapped chip
  const acts=el('span','acts');
  // snooze: overdue → today, due today → tomorrow
  if(!t.done&&dueDiff!==null&&dueDiff<=0){
    const snz=iconBtn(I.snooze,dueDiff<0?'Snooze to today':'Snooze to tomorrow');
    snz.title=dueDiff<0?'Snooze to today':'Snooze to tomorrow';
    snz.addEventListener('click',function(e){
      e.stopPropagation();
      const base=new Date(); if(dueDiff===0)base.setDate(base.getDate()+1);
      // a stretch moves whole: its end goes as far as its start
      if(t.dueEnd){ const a=t.due.split('-').map(Number), b=t.dueEnd.split('-').map(Number); const span=Math.round((new Date(b[0],b[1]-1,b[2])-new Date(a[0],a[1]-1,a[2]))/864e5); const en=new Date(base); en.setDate(en.getDate()+span); t.dueEnd=formatDate(en); }
      t.due=formatDate(base); touch();
    });
    acts.appendChild(snz);
  }
  const pen=iconBtn(I.pen,'Edit task');
  pen.addEventListener('click',function(e){ e.stopPropagation(); startEdit(t,li.querySelector('.title')); });
  const isExp=state.expanded.has(t.id);
  const chev=iconBtn(I.chev,isExp?'Hide subtasks':'Show subtasks','expand'+(isExp?' open':''));
  chev.addEventListener('click',function(e){ e.stopPropagation(); toggleExpand(t); });
  const del=iconBtn(I.x,'Delete task');
  del.addEventListener('click',function(e){ e.stopPropagation(); deleteTask(t); });
  acts.appendChild(pen);
  // send it to someone on the family plan: it waits on their Family tab for Add / No thanks (family.js)
  if(!isAgentTask&&!t.done&&typeof famCanSend==='function'&&famCanSend()){
    const sd=iconBtn(FAM_SEND_ICON,'Send to someone in the group'); sd.title='Send to someone in the group';
    sd.addEventListener('click',function(e){ e.stopPropagation(); famSendTask(t); });
    acts.appendChild(sd);
  }
  // send an Agent task out as a legion: Lupa splits it so no cloud AI sees the whole of it (agent/legion.js)
  if(isAgentTask&&!t.done&&t.status!=='working'&&!/(^|\s)#(legion|research)\b/i.test(t.title)){
    const lg=iconBtn(I.legion,'Send out as a legion'); lg.title='Legion: your local model splits the question, each AI takes one piece without seeing the whole, then your local model writes the report';
    lg.addEventListener('click',function(e){ e.stopPropagation(); sendAsLegion(t); });
    acts.appendChild(lg);
  }
  // a task only he can do (a video, a presentation): his local model reads the assignment and coaches him (task-actions.js coachMe)
  if(!isAgentTask&&agentAvailable()&&looksHumanOnly(t)){
    const cm=iconBtn(I.coach,'Coach me'); cm.title='Coach me: your local model reads the assignment and tells you what to do and say';
    cm.addEventListener('click',function(e){ e.stopPropagation(); coachMe(t); });
    acts.appendChild(cm);
  }
  if(agentAvailable()){
    const back=t.fromWs==='school'&&schoolConfigured()?'school':t.fromWs==='work'&&workConfigured()?'work':'personal';
    const mvLabel=isAgentTask?(back==='school'?'Move back to School (I\u2019ll do it)':back==='work'?'Move back to Work (I\u2019ll do it)':'Move to To do (I\u2019ll do it)'):'Hand to the Agent (it does it for you)';
    const mv=iconBtn(isAgentTask?I.human:I.bot,mvLabel); mv.title=mvLabel;
    mv.addEventListener('click',function(e){ e.stopPropagation(); moveTask(t,isAgentTask?back:'agent'); });
    acts.appendChild(mv);
  }
  acts.appendChild(chev); acts.appendChild(del); meta.appendChild(chips); meta.appendChild(dateSlot); meta.appendChild(acts);
  row.appendChild(check); row.appendChild(title); row.appendChild(meta);
  row.addEventListener('click',function(){ state.selectedId=t.id; toggleExpand(t); });
  li.appendChild(row);
  if(isExp)li.classList.add('expanded'); // a phone shows the row's buttons only on the open task (styles.css)
  if(isExp) li.appendChild(buildPanel(t));
  else if(isAgentTask&&!t.done){
    // folded up but still going: the same live line as the open card, so you can see what it's doing without opening it
    const bs=agentBusyState(t);
    if(bs){ const mini=busyLine(t,bs.phase,bs.who); mini.classList.add('mini'); if(canDrag)mini.classList.add('after-grip'); mini.style.cursor='pointer'; mini.addEventListener('click',function(){ state.selectedId=t.id; toggleExpand(t); }); li.appendChild(mini); }
  }
  return li;
}
// an Agent task that's going (working, or being handed to a model): which busy-line phase and who; null when it's
// waiting on usage, the local model is out of reach, or it isn't busy at all
function agentBusyState(t){
  if(taskWs(t)!=='agent'||t.done||(t.status!=='working'&&t.status!=='queued'))return null;
  const outOfUsage=t.status==='queued'&&t.waitUntil&&t.waitUntil>Date.now();
  const local=t.lane==='local'||isLegionTask(t);
  const offline=local&&localStat&&localStat.configured&&!localStat.online;
  if(offline||outOfUsage)return null;
  return { phase:t.status==='working'?'working':(local||(t.lane&&cloudKnown(t)))?'routing':'picking', who:local?'The local model':cloudNameOf(t) };
}
// the live log without the runner's "-- Gemini is on it" line: the status card above it already says that
// a queued local task while the local model's own computer is busy or restarting: why it hasn't started yet
function localWaitText(s){
  if(!s||s.via!=='worker')return '';
  const name=s.name||'The local model';
  if(s.quiet){
    const min=Math.max(1,Math.round((Date.now()-(s.at||Date.now()))/60000));
    return name+' hasn’t checked in for '+min+' min, most likely restarting. This task waits for it for up to 15 min, then goes to a cloud AI (a private one keeps waiting). Or switch it to Claude below.';
  }
  if(s.busy){
    const d=s.doing||{};
    return name+' is on another task'+(d.title?' ('+d.title+')':d.what?' ('+d.what+')':'')+'. This one starts when it finishes, usually within a few minutes.';
  }
  return '';
}
function liveShown(text){ return String(text||'').split('\n').filter(function(l){ return !/^-- .+ is on it\s*$/.test(l); }).join('\n').trim(); }
function toggleExpand(t){ if(state.expanded.has(t.id))state.expanded.delete(t.id); else state.expanded.add(t.id); render(); }
