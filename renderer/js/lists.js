/* The lists: each task row, its subtask panel, and rendering a list (Human, Agent, School, Work).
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

/* ── subtask panel ── */
function buildPanel(t){
  const panel=el('div','panel');
  panel.addEventListener('click',function(e){ e.stopPropagation(); });
  panel.addEventListener('pointerdown',function(){ lastPanelId=t.id; });
  panel.addEventListener('focusin',function(){ lastPanelId=t.id; });

  // while a model is answering (or it's being handed to one), only the status card below moves (busy-line.js):
  // not the conversation toggle, the conversation or the pill
  // the whole back-and-forth on this task, collapsed until tapped
  if(taskWs(t)==='agent'&&Array.isArray(t.history)&&t.history.length){
    const hist=t.history, open=convOpen.has(t.id);
    const tg=el('button','conv-toggle',(open?'\u25BE':'\u25B8')+' Conversation ('+hist.length+')');
    tg.setAttribute('aria-expanded',String(open));
    tg.addEventListener('click',function(){ if(convOpen.has(t.id))convOpen.delete(t.id); else convOpen.add(t.id); render(); });
    panel.appendChild(tg);
    if(open){
      const th=el('div','conv');
      hist.forEach(function(h){
        const who=h.who==='you'?'you':h.who==='claude'?'claude':'sys';
        const b=el('div','conv-msg '+who);
        const seen=who==='you'&&(h.heard||(liveHeard[t.id]||[]).indexOf(h.at)!==-1); // Claude took it mid-run
        if(who!=='sys')b.appendChild(el('div','conv-who',(who==='you'?'You':h.lane==='local'?'Local model':CLOUD_NAMES[h.via]||'Claude')+(who==='claude'&&h.model?' ('+String(h.model).replace(/^models\//,'')+')':'')+' \u00B7 '+fmtWhen(h.at)+(seen?' \u00B7 \u2713 seen while working':'')));
        if(who==='claude'){ const tx=el('div'); tx.appendChild(richText(h.text)); b.appendChild(tx); } // reports come in markdown
        else b.appendChild(el('div',null,who==='sys'?h.text+' \u00B7 '+fmtWhen(h.at):h.text));
        if(Array.isArray(h.images)&&h.images.length)b.appendChild(photoStrip(h.images));
        if(Array.isArray(h.options)&&h.options.length)b.appendChild(el('div','conv-opts','Showed: '+h.options.join(' \u00B7 ')));
        if(Array.isArray(h.prefs)&&h.prefs.length&&typeof prefsBox==='function')b.appendChild(prefsBox(t,h)); // agent-results.js: Keep / Forget
        if(h.allow&&typeof allowBox==='function')b.appendChild(allowBox(t,h)); // standing.js: Allow / Keep asking
        if(Array.isArray(h.plan)&&h.plan.length&&typeof planBox==='function')b.appendChild(planBox(t,h)); // goals.js: Start these steps
        if(who==='claude'&&isDocAnswer(h.text))b.appendChild(docButton(t.title,h.text));
        if(who==='claude'&&h.text&&typeof famCanSend==='function'&&famCanSend())b.appendChild(famChatSendBox(t,h)); // family.js: its to-dos, to someone in the group
        if(h.thoughts)b.appendChild(thoughtsBox(t,h));
        if(who==='claude'&&h.text&&typeof aiReportControl==='function')b.appendChild(aiReportControl(t,h)); // ai-report.js: flag an offensive reply
        th.appendChild(b);
      });
      panel.appendChild(th); // while it's going, the status card below is the one moving line (busy-line.js)
      requestAnimationFrame(function(){ th.scrollTop=th.scrollHeight; }); // newest at the bottom, like a chat
    }
  }

  // what Claude did / what it needs from you
  const agentBusy=taskWs(t)==='agent'&&!t.done&&(t.status==='working'||t.status==='queued');
  if(agentBusy){
    const sb=el('div','agent-note agent-busy');
    const outOfUsage=t.status==='queued'&&t.waitUntil&&t.waitUntil>Date.now();
    // a #legion task is the local model's whatever lane it was saved with (agent/routing.js laneOf)
    const local=t.lane==='local'||isLegionTask(t);
    const offline=local&&localStat&&localStat.configured&&!localStat.online;
    const cloudName=cloudNameOf(t);
    if(t.status==='working')sb.classList.add('running');
    // queued: it's being handed to a model (no lane yet = routing hasn't picked one)
    const routing=t.status==='queued'&&!outOfUsage&&!offline;
    // going (working, or being handed over): the one moving line, Claude-style (busy-line.js). Stalled: a plain heading
    if((t.status==='working'||routing)&&!offline){
      const who=local?'The local model':cloudName;
      sb.appendChild(busyLine(t,t.status==='working'?'working':(local||(t.lane&&cloudKnown(t)))?'routing':'picking',who));
    } else sb.appendChild(el('b',null,offline?'The local model isn’t reachable':cloudName+' is out of usage'));
    sb.appendChild(document.createTextNode(local
      ?(offline?'It doesn’t answer at '+(localStat.address||'its address')+'. Is it on and on Wi-Fi? '+(isLegionTask(t)?'Your cloud AIs run the legion without it after about 15 minutes.':'Or switch this task to Claude below.')
        :t.status==='working'?'Your own model'+(localStat&&localStat.model?' ('+localStat.model+')':'')+' is slower than Claude: usually a few minutes. Watch it work below.'
        :localWaitText(localStat)||'Starts in seconds while Romulus is open on your computer.')
      :t.status==='working'
      ?(agentTriedText(runTried[t.id])||(cloudName==='Claude'?'Write below to steer it.':'Its answer shows up here when it’s done.'))
      :outOfUsage?'Picks this up automatically '+fmtWhen(t.waitUntil)+', when your usage resets. Nothing for you to do.'
      :localStat&&localStat.via==='worker'&&!localStat.quiet
      ?'Starts in seconds while Romulus is open on your computer. If it’s off, '+(localStat.name||'your local model’s computer')+' takes it after about 3 minutes.'
      :'Starts in seconds while Romulus is open on your computer.'));
    if(!outOfUsage&&window.desktop&&window.desktop.agentRetry)sb.appendChild(retryButton(t));
    if(t.status==='queued'&&typeof window.cloudAgOffer==='function')window.cloudAgOffer(t,sb); // nobody took it: Romulus cloud can (cloud-agent.js)
    if(typeof window.pbRow==='function')window.pbRow(t,sb); // the browser inside the phone app: what it's doing, and a way in (phone-browser.js)
    panel.appendChild(sb);
    // its chain of thought, one box: Claude's checklist (agent/run-live.js) on top, what it's doing under it,
    // both filled live without a re-render (agent-results.js onAgentLive)
    const showLog=t.status==='working'&&(local||liveShown(liveText[t.id]));
    const steps=el('div','agent-steps');
    if(!local&&t.status==='working'){
      const pl=el('ul','agent-plan'); pl.setAttribute('data-id',t.id); pl.setAttribute('aria-label','Plan');
      fillPlan(pl,livePlan[t.id]);
      steps.appendChild(pl);
    }
    // working: what it's searching, reading and clicking, live (the mini PC always; Claude once it has started)
    if(showLog){
      const lv=el('div','agent-live',liveShown(liveText[t.id])||'Starting…');
      lv.setAttribute('data-id',t.id); lv.setAttribute('aria-live','polite');
      steps.appendChild(lv);
      setTimeout(function(){ lv.scrollTop=lv.scrollHeight; },0);
    }
    if(steps.firstChild)panel.appendChild(steps);
    // the agent browser, live, right in the card (agent-live-view.js): shows once it has a page up
    if(!local&&t.status==='working'&&liveViewAvailable()){
      const slot=el('div','live-slot'); panel.appendChild(slot);
      liveEmbed(slot,t.id);
    }
  }
  // waiting on them with the phone's browser left on a page (their yes, or a sign-in): a way in to it
  else if(taskWs(t)==='agent'&&!t.done&&t.browserAt&&typeof window.pbRow==='function')window.pbRow(t,panel);
  // who does it: a two-part pill, [cloud AI ▾ | mini PC model], with a highlight that slides between them.
  // The cloud half is a menu of every cloud AI, so the pill stays the same size however many there are.
  // Switching asks first; a first pick (no rule matched) doesn't.
  // Shown until you settle it: keep who has it or switch, and it goes (t.laneOk). The task works meanwhile.
  if(taskWs(t)==='agent'&&!t.done&&agentAvailable()&&(!t.laneOk||laneAsks[t.id])){
    const now=laneNow(t), onCloud=!!now&&now!=='local';
    const tg=el('div','lane-slider '+(now||'none')); tg.setAttribute('role','radiogroup'); tg.setAttribute('aria-label','Who does this task');
    tg.style.setProperty('--n',2); tg.style.setProperty('--i',now==='local'?1:0);
    const cw=el('label','lane-word lane-cloud'+(onCloud?' on':''));
    const pick=document.createElement('select'); pick.className='lane-pick';
    pick.setAttribute('aria-label','Cloud AI');
    if(!onCloud){ const ph=el('option',null,'Cloud AI'); ph.value=''; ph.disabled=true; ph.hidden=true; pick.appendChild(ph); }
    Object.keys(LANE_NAMES).filter(function(id){ return id!=='local'; }).forEach(function(id){
      const op=el('option',null,LANE_NAMES[id]); op.value=id; pick.appendChild(op);
    });
    pick.value=onCloud?now:'';
    cw.title=onCloud?LANE_NAMES[now]+' has this task. Pick another cloud AI to switch (asks first)':(now?'Switch this task to a cloud AI (asks first)':'Send this task to a cloud AI');
    pick.addEventListener('click',function(e){ e.stopPropagation(); });
    pick.addEventListener('change',function(e){ e.stopPropagation(); if(pick.value&&pick.value!==now)setLane(t,pick.value); });
    cw.appendChild(pick); cw.appendChild(el('span','lane-caret','▾'));
    tg.appendChild(cw);
    const lw=el('button','lane-word'+(now==='local'?' on':''),localModelName());
    lw.setAttribute('role','radio'); lw.setAttribute('aria-checked',String(now==='local'));
    lw.title=now==='local'?'The local model ('+localModelName()+') has this task':(now?'Switch this task to the local model (asks first)':'Send this task to the local model');
    lw.addEventListener('click',function(e){ e.stopPropagation(); setLane(t,'local'); }); // on the one it has: keeps it
    tg.appendChild(lw);
    if(now&&!laneAsks[t.id]){
      // keep who has it: the pill goes, the task carries on as it was
      const row=el('div','lane-row'); row.appendChild(tg);
      const keep=el('button','lane-keep','Keep '+(now==='local'?localModelName():LANE_NAMES[now]));
      keep.title='Leave this task with '+(now==='local'?localModelName():LANE_NAMES[now])+' and hide this choice';
      keep.addEventListener('click',function(e){ e.stopPropagation(); setLane(t,now); });
      row.appendChild(keep);
      panel.appendChild(row);
    } else panel.appendChild(tg);
    const ask=laneAsks[t.id];
    if(ask&&ask!==now){
      const name=LANE_NAMES[ask];
      const ar=el('div','lane-ask');
      ar.appendChild(el('span',null,ask==='local'?'Send this task to the local model?'
        :'Send this task to '+name+'? '+name+' will see the whole conversation, including anything the others wrote.'));
      const yes=el('button','btn-accent','Switch'), no=el('button','btn-ghost','Cancel');
      yes.addEventListener('click',function(e){ e.stopPropagation(); setLane(t,ask,true); });
      no.addEventListener('click',function(e){ e.stopPropagation(); delete laneAsks[t.id]; render(); });
      ar.appendChild(yes); ar.appendChild(no);
      panel.appendChild(ar);
    } else if(ask)delete laneAsks[t.id];
  }
  // a stale failure message isn't worth showing once the task is being retried
  const failed=/couldn’t finish/i.test(t.note||'');
  // while it works, its last message is already answered (your answer shows below) and sits in the conversation
  if(taskWs(t)==='agent'&&t.note&&!agentBusy){
    const nb=el('div','agent-note');
    const who=t.lane==='local'?'The local model':cloudNameOf(t);
    const stuck=t.status==='needs-you'&&!agentBusy&&t.stuck;
    if(agentBusy||stuck||t.status!=='needs-you')nb.appendChild(el('b',null,agentBusy?who+'’s last message':stuck?'Stopped':'From '+who)); // who it was is on the task's badge
    if(stuck){
      // why, then what to do: plain lines, the fix quieter
      const sk=el('div','stuck');
      if(t.stuck.reason)sk.appendChild(el('div',null,t.stuck.reason));
      if(t.stuck.fix)sk.appendChild(el('div','stuck-fix',t.stuck.fix));
      nb.appendChild(sk);
      // the model's own note, when it says more than the reason above
      if(t.note&&t.note.indexOf(t.stuck.reason)===-1)nb.appendChild(el('div','stuck-note',t.note));
      if(t.shot){ const ps=photoStrip([t.shot],'stuck-shot'); const im=ps.querySelector('img'); if(im){ im.alt='What the browser showed'; im.title='What the browser showed when it stopped. Click to enlarge'; } nb.appendChild(ps); }
    } else if(wantsYes(t)&&Array.isArray(t.cart)&&t.cart.length)nb.appendChild(noteFold(t)); // the cards do the talking: just its first line, the rest on a tap
    else nb.appendChild(richText(t.note));
    if(!stuck&&isDocAnswer(t.note))nb.appendChild(docButton(t.title,t.note)); // an essay or a letter: save it as a Word file
    // the latest answer's "What it did", right under it (older ones are in the conversation)
    const lastAns=(t.history||[]).filter(function(h){ return h.who==='claude'; }).slice(-1)[0];
    // "What it did" and Retry share one line
    const foot=el('div','note-foot');
    if(lastAns&&lastAns.thoughts&&t.status!=='working')foot.appendChild(thoughtsBox(t,lastAns));
    if(!agentBusy&&!t.done&&t.status==='needs-you'&&(stuck||failed)&&window.desktop&&window.desktop.agentRetry)foot.appendChild(retryButton(t));
    if(foot.firstChild)nb.appendChild(foot);
    // the answer shown here can be reported too, without opening the conversation (ai-report.js)
    if(lastAns&&lastAns.text&&t.status!=='working'&&!convOpen.has(t.id)&&typeof aiReportControl==='function')nb.appendChild(aiReportControl(t,lastAns));
    if(!t.done&&t.status==='needs-you'&&t.lane!=='local'&&liveViewAvailable())nb.appendChild(watchButton(t)); // e.g. to log in, or check a cart (its own tabs: fine while another task runs)
    panel.appendChild(nb);
  }
  // the local model's own browser on the mini PC, live, right in its card: he clicks and types where it couldn't
  if(taskWs(t)==='agent'&&!t.done&&t.lane==='local'&&(t.status==='needs-you'||t.status==='working')&&liveViewAvailable())lupaEmbed(panel,t);
  // questions to tap through, one at a time (agent-ask.js)
  if(taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&Array.isArray(t.ask)&&t.ask.length){ panel.appendChild(askSteps(t)); markAskSeen(t); } // seen here: the To do tab stops asking
  // options Claude found (e.g. products): photo, blurb, link, and one-tap choose
  if(taskWs(t)==='agent'&&Array.isArray(t.options)&&t.options.length){
    const grid=el('div','agent-opts');
    const canPick=!t.done;
    const opts=t.options.slice(0,10);
    opts.forEach(function(o,i){
      const label=String(o.label||('Option '+(i+1)));
      const card=el('div','agent-opt'+(t.reply&&t.reply.indexOf(label)!==-1?' picked':''));
      // no picture (or one that won't load): a tile with the site's name, so every card's text lines up
      const noPic=function(){ return el('div','opt-nopic',o.url?siteName(o.url):label.charAt(0)); };
      if(o.image&&/^https:\/\//i.test(String(o.image))){ const im=document.createElement('img'); im.src=o.image; im.alt=label; im.loading='lazy'; im.referrerPolicy='no-referrer'; im.addEventListener('error',function(){ im.replaceWith(noPic()); });
        // a wide page banner fills the frame; a product shot stays whole on white
        im.addEventListener('load',function(){ if(im.naturalWidth>im.naturalHeight*1.25)im.classList.add('wide'); });
        im.title='Click to enlarge'; im.addEventListener('click',function(e){ e.stopPropagation(); openLightbox(opts,i); }); card.appendChild(im); }
      else card.appendChild(noPic());
      card.appendChild(el('div','opt-label',(i+1)+'. '+label));
      if(o.desc)card.appendChild(el('div','opt-desc',String(o.desc)));
      const metaBits=[o.price,o.rating].filter(Boolean);
      if(metaBits.length)card.appendChild(el('div','opt-meta',metaBits.join(' · ')));
      const btns=el('div','opt-btns');
      const store=buyStoreOf(o), kind=store?'order':isTicketSite(o.url)?'tickets':optionKind(o.url);
      if(o.url){ const ob=el('button','opt-open',siteName(o.url)+' ↗'); ob.addEventListener('click',function(){ openExternal(String(o.url)); }); btns.appendChild(ob);
        const sb=el('button','opt-share'); sb.innerHTML=SHARE_ICON; sb.title='Send this link to someone'; sb.setAttribute('aria-label','Share link'); sb.addEventListener('click',function(e){ e.stopPropagation(); shareLink(o.url,sb); }); btns.appendChild(sb);
        // email the link to yourself (the desktop sends it; nothing is picked or bought);
        // not when "Send me link" below already does exactly that
        if(!(canPick&&kind==='link')){ const mb=el('button','opt-share'); mb.innerHTML=MAIL_ICON; mb.title='Email this link to yourself'; mb.setAttribute('aria-label','Email to myself');
        mb.addEventListener('click',function(e){ e.stopPropagation(); t.buyEmail={label:label,url:String(o.url),price:o.price||null,rating:o.rating||null,image:(o.image&&/^https:\/\//i.test(String(o.image)))?String(o.image):null,kind:'link',at:Date.now()}; agentSay(t,'sys','Emailing you the link to '+label+'.'); if(typeof linkEmailPick==='function')linkEmailPick(t); buzz('send'); touch(); });
        btns.appendChild(mb); }
        // something with a price: watch it, and the Agent says when it drops (triggers.js watchPriceFrom; a computer looks)
        if((o.price||kind==='order'||kind==='buy')&&typeof triggerCanWatch==='function'&&triggerCanWatch()){ const wb=el('button','opt-share'); wb.innerHTML=PRICE_ICON; wb.title='Watch the price: tell me when it drops'; wb.setAttribute('aria-label','Watch price');
          wb.addEventListener('click',function(e){ e.stopPropagation(); watchPriceFrom(o,label); });
          btns.appendChild(wb); } }
      if(canPick&&isLegionTask(t)){
        const booked=(t.bookedFrom||[]).indexOf(label)!==-1;
        const bb=el('button','opt-pick',booked?'Booking…':'Book this'); bb.disabled=booked;
        bb.title='Finds times and prices, and asks before paying';
        bb.addEventListener('click',function(e){ e.stopPropagation(); bookFromLegion(t,o,label); });
        btns.appendChild(bb);
      }
      else if(canPick){
        const pb=el('button','opt-pick',kind==='print'?'Print this':kind==='link'?'Send me link':(kind==='order'||kind==='tickets')?'Buy this':'Choose this');
        pb.title=kind==='print'?'Picks this model and emails it to you to print':kind==='link'?'Picks this and emails you the link':kind==='buy'?'Picks this and emails you the link to buy it':kind==='order'?'The Agent gets the '+store+' order ready and shows it to you; it’s only placed after you reply yes':kind==='tickets'?'Shows you the total. Only bought after your yes':'Picks this option';
        pb.addEventListener('click',function(){ const pick=(kind==='print'?'I’ll print option ':'I choose option ')+(i+1)+': '+label+(kind==='order'?'. Buy it on '+store+'.':kind==='tickets'?'. Book it.':''); t.reply=(agentBusy&&t.reply)?t.reply+'\n'+pick:pick; agentSay(t,'you',pick); buzz('send'); if(t.status!=='working')t.status='queued'; delete replyDrafts[t.id]; saveDrafts();
          // stores it orders from, and ticket sites: The Agent builds the order and asks for a yes before placing it
          if(kind==='order')agentSay(t,'sys','Getting the '+store+' order ready. You’ll see it before anything is bought.');
          else if(kind==='tickets')agentSay(t,'sys','Getting the booking ready. You’ll see the total first.');
          // other links: stage an email with it — the desktop sends it (never orders anything)
          else if(o.url){ t.buyEmail={label:label,url:String(o.url),price:o.price||null,rating:o.rating||null,image:(o.image&&/^https:\/\//i.test(String(o.image)))?String(o.image):null,at:Date.now()}; if(kind!=='buy')t.buyEmail.kind=kind; agentSay(t,'sys',kind==='print'?'Emailing you the model to print.':kind==='link'?'Emailing you the link.':'Emailing you the link to buy this.'); if(typeof linkEmailPick==='function')linkEmailPick(t); }
          touch(); });
        btns.appendChild(pb);
      }
      card.appendChild(btns);
      grid.appendChild(card);
    });
    const wrap=el('div','opts-wrap');
    wrap.appendChild(grid);
    if(opts.length>3){
      // arrows + "1–3 of N": one click pages by the three visible cards
      const prev=el('button','opts-arrow prev','‹'), next=el('button','opts-arrow next','›');
      prev.setAttribute('aria-label','Previous options'); next.setAttribute('aria-label','More options');
      const count=el('div','opts-count');
      const page=function(dir){ return function(e){ e.stopPropagation(); grid.scrollBy({left:dir*grid.clientWidth,behavior:'smooth'}); }; };
      prev.addEventListener('click',page(-1)); next.addEventListener('click',page(1));
      const sync=function(){
        const card=grid.firstChild; if(!card)return;
        const step=card.getBoundingClientRect().width+10;
        const first=Math.round(grid.scrollLeft/step);
        const shown=Math.max(1,Math.round((grid.clientWidth+10)/step));
        prev.disabled=grid.scrollLeft<=2;
        next.disabled=grid.scrollLeft+grid.clientWidth>=grid.scrollWidth-2;
        count.textContent=(first+1)+'–'+Math.min(opts.length,first+shown)+' of '+opts.length;
      };
      grid.addEventListener('scroll',sync,{passive:true});
      // a plain mouse wheel over the cards scrolls them sideways
      grid.addEventListener('wheel',function(e){
        if(Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
        const atEnd=e.deltaY>0?grid.scrollLeft+grid.clientWidth>=grid.scrollWidth-2:grid.scrollLeft<=2;
        if(atEnd)return; // let the page scroll once the row is at its end
        e.preventDefault(); grid.scrollBy({left:e.deltaY>0?grid.clientWidth:-grid.clientWidth,behavior:'smooth'});
      },{passive:false});
      const nav=el('div','opts-nav');
      nav.appendChild(prev); nav.appendChild(count); nav.appendChild(next);
      wrap.appendChild(nav);
      // runs once the row is laid out (and again if the window is resized)
      if(window.ResizeObserver)new ResizeObserver(sync).observe(grid); else setTimeout(sync,0);
    }
    panel.appendChild(wrap);
  }
  // answer Claude's question: the reply goes back with the task, which re-queues it;
  // you can always talk to Claude on an open agent task — even mid-run (it re-runs with your addition)
  if(agentBusy&&(t.reply||(Array.isArray(t.replyImages)&&t.replyImages.length))){
    const yb=el('div','agent-note agent-mine'); // styled apart from the model's message above it
    yb.appendChild(el('b',null,'Your answer'));
    yb.appendChild(document.createTextNode(t.reply));
    if(Array.isArray(t.replyImages)&&t.replyImages.length)yb.appendChild(photoStrip(t.replyImages));
    panel.appendChild(yb);
  }
  if(taskWs(t)==='agent'&&Array.isArray(t.cards)&&t.cards.length)panel.appendChild(cardsStrip(t)); // grocery-list.js: his list, as small pictures
  if(taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&t.seats&&Array.isArray(t.seats.rows))panel.appendChild(seatMap(t)); // seat-map.js: its pick, tap others
  if(taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&t.showtimes&&Array.isArray(t.showtimes.days))panel.appendChild(showtimesCard(t)); // seat-map.js: tap a day, then a time
  if(taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&t.theaters&&Array.isArray(t.theaters.theaters))panel.appendChild(theatersCard(t)); // seat-map.js: the theaters on a map, tap one
  if(hasEmail(t))panel.appendChild(emailBox(t)); // agent-email.js: the email it wrote, sent only by his Send
  else if(taskWs(t)==='agent'&&!t.done&&t.status!=='needs-you'&&Array.isArray(t.cart)&&t.cart.length&&cartKeptItems(t).length)panel.appendChild(cartWorkingStrip(t)); // grocery-list.js: the order he answered stays up while it works
  else if(wantsYes(t))panel.appendChild(Array.isArray(t.cart)&&t.cart.length?cartStrip(t):hasDraft(t)?draftBox(t):yesButton(t)); // agent-draft.js: the words it will post, editable // grocery-list.js: one tap answers "Reply yes to…"; an order shows its items, all selected
  if(taskWs(t)==='agent'&&!t.done){
    const rb=el('div','agent-reply');
    const ta=el('textarea','settings-inp'); ta.rows=2; ta.setAttribute('aria-label','Reply to the Agent');
    ta.placeholder=agentBusy?'Add something…':'Your answer…';
    ta.value=replyDrafts[t.id]||''; // survives a re-render from a background sync
    ta.dataset.replyFor=t.id;
    ta.addEventListener('input',function(){ if(ta.value)replyDrafts[t.id]=ta.value; else delete replyDrafts[t.id]; saveDrafts(); });
    const send=el('button','btn-accent','Send');
    // photos: pick (phone: camera or gallery), preview, remove; uploaded when you send
    const atts=pendingAtts[t.id]||(pendingAtts[t.id]=[]);
    const arow=el('div','att-row');
    const pick=el('button','att-btn','+ Photo'); pick.type='button'; pick.title='Add photos \u2014 or just paste a screenshot';
    const fileIn=document.createElement('input'); fileIn.type='file'; fileIn.accept='image/*'; fileIn.multiple=true; fileIn.hidden=true;
    const thumbs=el('div','att-thumbs'), status=el('span','att-status');
    function drawThumbs(){
      thumbs.innerHTML='';
      atts.forEach(function(a,i){
        const th=el('div','att-thumb'); const im=document.createElement('img'); im.src=a.preview; im.alt='Photo to send';
        im.addEventListener('click',function(e){ e.stopPropagation(); openLightbox(atts.map(function(x,j){ return {image:x.preview,label:'Photo '+(j+1)+' (not sent yet)'}; }),i); });
        const x=el('button',null,'\u2715'); x.setAttribute('aria-label','Remove photo');
        x.addEventListener('click',function(e){ e.stopPropagation(); URL.revokeObjectURL(a.preview); atts.splice(i,1); drawThumbs(); });
        th.appendChild(im); th.appendChild(x); thumbs.appendChild(th);
      });
    }
    pick.addEventListener('click',function(e){ e.stopPropagation(); fileIn.click(); });
    async function addFiles(list){
      const files=Array.from(list||[]).filter(function(f){ return /^image\//.test(f.type); }).slice(0,Math.max(0,6-atts.length));
      if(!files.length)return;
      status.className='att-status'; status.textContent=files.length?'preparing\u2026':'';
      for(const f of files){
        try{ const blob=await shrinkImage(f); atts.push({blob:blob,preview:URL.createObjectURL(blob)}); }
        catch(err){ status.className='att-status err'; status.textContent=f.name+': '+err.message; }
      }
      if(status.textContent==='preparing\u2026')status.textContent=atts.length>=6?'6 photos max':'';
      drawThumbs();
    }
    fileIn.addEventListener('change',function(){ const f=Array.from(fileIn.files||[]); fileIn.value=''; addFiles(f); });
    attachTargets[t.id]={add:addFiles,el:rb}; // lets a pasted screenshot land here even when the box isn't focused
    // drag image files onto the reply box
    rb.addEventListener('dragover',function(e){ if(e.dataTransfer&&Array.from(e.dataTransfer.types||[]).indexOf('Files')!==-1){ e.preventDefault(); e.stopPropagation(); } });
    rb.addEventListener('drop',function(e){ if(e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files.length){ e.preventDefault(); e.stopPropagation(); addFiles(e.dataTransfer.files); } });
    drawThumbs();
    arow.appendChild(pick); arow.appendChild(fileIn); arow.appendChild(thumbs); arow.appendChild(status);
    let sending=false;
    async function doSend(){
      if(sending)return;
      const v=ta.value.trim(); if(!v&&!atts.length){ ta.focus(); return; }
      sending=true; send.disabled=true; send.textContent=atts.length?'Uploading\u2026':'Sending\u2026';
      let urls=[];
      try{ for(const a of atts)urls.push(await uploadAttachment(a.blob)); }
      catch(err){ sending=false; send.disabled=false; send.textContent='Send'; status.className='att-status err'; status.textContent='Couldn\u2019t send the photos: '+err.message; return; }
      atts.forEach(function(a){ URL.revokeObjectURL(a.preview); }); atts.length=0;
      delete replyDrafts[t.id]; saveDrafts();
      const lt=liveTask(t); // a sync during the upload may have swapped the task object
      const busy=!lt.done&&(lt.status==='working'||lt.status==='queued');
      const text=v||(urls.length===1?'(photo)':'('+urls.length+' photos)');
      lt.reply=(busy&&lt.reply)?lt.reply+'\n'+text:text; // mid-run additions stack onto what you already sent
      if(urls.length)lt.replyImages=((busy&&Array.isArray(lt.replyImages))?lt.replyImages:[]).concat(urls);
      agentSay(lt,'you',text,urls.length?{images:urls}:null);
      buzz('send'); if(lt.status!=='working')lt.status='queued'; touch(); // mid-run: it goes next, after this run answers (agent-results.js)
    }
    send.addEventListener('click',doSend);
    ta.addEventListener('keydown',function(e){ if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){ e.preventDefault(); doSend(); } });
    arow.appendChild(send); // + Photo on the left, Send on the right, one row
    rb.appendChild(ta); rb.appendChild(arow);
    panel.appendChild(rb);
  }

  // school: the assignment's type decides when it joins the Human list
  if(taskWs(t)==='school'){
    const kr=el('div','panel-meta repeat-row');
    kr.appendChild(el('span','lbl','Type'));
    const ks=document.createElement('select'); ks.className='sm'; ks.setAttribute('aria-label','Assignment type');
    [['regular','Regular \u2014 in list 2 weeks before'],['exam','Exam \u2014 in list 3 weeks before'],['project','Project \u2014 in list now']].forEach(function(p){ const o=document.createElement('option'); o.value=p[0]; o.textContent=p[1]; ks.appendChild(o); });
    ks.value=schoolKind(t);
    ks.addEventListener('change',function(){ t.kind=ks.value; touch(); });
    kr.appendChild(ks);
    panel.appendChild(kr);
    const hl=el('span','subs-label','How to do it');
    const ht=el('textarea','settings-inp how-to'); ht.rows=Math.min(14,Math.max(2,String(t.notes||'').split('\n').length+1));
    ht.value=t.notes||''; ht.placeholder='Instructions, rules, what it covers\u2026'; ht.setAttribute('aria-label','How to do it');
    ht.addEventListener('change',function(){ t.notes=ht.value.trim()||null; touch(); });
    panel.appendChild(hl); panel.appendChild(ht);
  }
  // grocery tasks: when the next 2-week order opens (grocery-list.js); the order itself shows as picture cards
  if(isGroceryTask(t)&&!t.done){ panel.appendChild(groceryNextLine()); const eb=groceryEbtLine(); if(eb)panel.appendChild(eb); }
  // agent tasks fold repeat / starts when / date + tag under one "Schedule" line you open and close;
  // closed, the line still says what's set. Open or closed is remembered for every agent task.
  let opts=panel;
  if(taskWs(t)==='agent'){
    const fold=document.createElement('details'); fold.className='task-opts settings-collapse';
    try{ fold.open=localStorage.getItem('agentOptsOpen')==='1'; }catch(e){}
    const sm=el('summary','subs-label','Schedule');
    const bits=[];
    if(t.repeat)bits.push(({day:'every day',weekday:'weekdays',week:'every week'})[t.repeat.every]+(t.repeat.at?' '+t.repeat.at:''));
    if(t.trigger&&t.trigger.kind)bits.push('starts '+triggerText(t.trigger));
    if(t.due)bits.push(new Date(t.due+'T00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'})+(t.dueTime?' '+t.dueTime:''));
    if(t.tag)bits.push(t.tag);
    if(bits.length)sm.appendChild(el('span','opts-sum',' · '+bits.join(' · ')));
    fold.addEventListener('toggle',function(){ try{ localStorage.setItem('agentOptsOpen',fold.open?'1':'0'); }catch(e){} });
    fold.appendChild(sm); panel.appendChild(fold); opts=fold;
  }
  // repeat: Claude re-runs this task on a schedule (desktop app does the timing)
  if(taskWs(t)==='agent'){
    const rr=el('div','panel-meta repeat-row');
    rr.appendChild(el('span','lbl','Repeat'));
    const sel=document.createElement('select'); sel.className='sm'; sel.setAttribute('aria-label','Repeat');
    [['','Off'],['day','Every day'],['weekday','Weekdays'],['week','Every week']].forEach(function(p){ const o=document.createElement('option'); o.value=p[0]; o.textContent=p[1]; sel.appendChild(o); });
    sel.value=t.repeat?t.repeat.every:'';
    const tm=el('input','sm'); tm.type='time'; tm.value=t.repeat&&t.repeat.at?t.repeat.at:'08:00'; tm.disabled=!t.repeat; tm.setAttribute('aria-label','Repeat time');
    function applyRepeat(){
      if(!sel.value){ t.repeat=null; t.nextRun=null; }
      else {
        const day=sel.value==='week'?(t.repeat&&t.repeat.day!=null?t.repeat.day:new Date().getDay()):null;
        t.repeat={every:sel.value,at:tm.value||'08:00',day:day};
        t.nextRun=nextRepeatAt(t.repeat,Date.now());
      }
      touch();
    }
    sel.addEventListener('change',applyRepeat); tm.addEventListener('change',applyRepeat);
    rr.appendChild(sel); rr.appendChild(tm);
    if(t.repeat&&t.nextRun)rr.appendChild(el('span','next','next: '+fmtWhen(t.nextRun)));
    opts.appendChild(rr);
    if(typeof cloudSchedRow==='function')cloudSchedRow(t,opts); // also when every device is off (cloud-agent.js)
    // starts when: the task waits for an email, a calendar event or a web page (triggers.js; the desktop app does the looking)
    const tw=el('div','panel-meta repeat-row trigger-row');
    tw.appendChild(el('span','lbl','Starts when'));
    const ks=document.createElement('select'); ks.className='sm'; ks.setAttribute('aria-label','Starts when');
    [['','You queue it'],['mail','An email arrives about…'],['calendar','Hours before a calendar event…'],['page','A web page says…'],['price','The price drops…'],['date','On a day…']].forEach(function(p){ const o=document.createElement('option'); o.value=p[0]; o.textContent=p[1]; ks.appendChild(o); });
    ks.value=t.trigger&&t.trigger.kind?t.trigger.kind:'';
    const hrs=el('input','sm hours'); hrs.type='number'; hrs.min='0'; hrs.max='336'; hrs.value=t.trigger&&t.trigger.before!=null?t.trigger.before:24; hrs.setAttribute('aria-label','Hours before');
    const day=el('input','sm day'); day.type='date'; day.value=t.trigger&&t.trigger.on?t.trigger.on:''; day.setAttribute('aria-label','Day to start');
    const url=el('input','sm url'); url.type='url'; url.placeholder='https://… the page to watch'; url.value=t.trigger&&t.trigger.url?t.trigger.url:''; url.setAttribute('aria-label','Page to watch');
    const what=el('input','sm what'); what.type='text'; what.value=t.trigger&&t.trigger.what?t.trigger.what:''; what.setAttribute('aria-label','What to wait for');
    // a price watch: starts on any drop, or only at or under this price (agent/price-watch.js)
    const below=el('input','sm below'); below.style.width='150px'; below.type='number'; below.min='0'; below.step='0.01'; below.placeholder='$ or less (optional)'; below.value=t.trigger&&t.trigger.below?t.trigger.below:''; below.setAttribute('aria-label','Start when the price is at or under');
    const hint=el('span','next','');
    function showTrigger(){ const k=ks.value; hrs.hidden=k!=='calendar'; url.hidden=k!=='page'&&k!=='price'; below.hidden=k!=='price'; day.hidden=k!=='date'; what.hidden=!k; what.placeholder=TRIGGER_HINTS[k]||'';
      url.placeholder=k==='price'?'https://… the product page':'https://… the page to watch';
      const pl=k==='price'&&typeof triggerPriceLine==='function'?triggerPriceLine(triggerPrices[t.id]):'';
      hint.textContent=!k?'':t.triggered&&t.triggered.at&&!triggerArmed(t)?'set off '+fmtWhen(t.triggered.at):triggerArmed(t)?(pl?'watching · '+pl:triggerChecked?'watching · last looked '+fmtWhen(triggerChecked):'watching'):''; }
    function applyTrigger(){
      const k=ks.value;
      if(!k){ if(t.trigger){ t.trigger=null; t.triggered=null; agentSay(t,'sys','Starts when: off — queue it yourself'); touch(); } showTrigger(); return; }
      const tr={kind:k,what:what.value.replace(/\s+/g,' ').trim().slice(0,200),since:t.trigger&&t.trigger.since?t.trigger.since:Date.now()};
      if(k==='page'||k==='price')tr.url=url.value.trim().slice(0,500); if(k==='price'&&Number(below.value)>0)tr.below=Math.round(Number(below.value)*100)/100; if(k==='calendar')tr.before=Math.min(336,Math.max(0,Number(hrs.value)||0));
      if(k==='date')tr.on=day.value; if(k==='mail'&&t.trigger&&t.trigger.kind==='mail'&&t.trigger.by)tr.by=t.trigger.by; // a follow-up's "or by" day stays; edited, the trigger is his
      showTrigger();
      if((!tr.what&&k!=='price')||((k==='page'||k==='price')&&!/^https?:\/\/\S+\.\S+/i.test(tr.url))||(k==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(tr.on)))return; // half filled: nothing yet (a price watch needs only its page)
      const same=function(x){ return x?JSON.stringify([x.kind,x.what,x.url||'',x.before||0,x.on||'',x.by||'',x.below||0]):''; };
      if(same(t.trigger)===same(tr))return;
      t.trigger=tr; t.triggered=null;
      if(t.status==='queued'&&!t.done)t.status='done'; // not now: when it happens
      agentSay(t,'sys','Starts '+triggerText(tr)); touch();
    }
    ks.addEventListener('change',applyTrigger); [what,url,hrs,day,below].forEach(function(i){ i.addEventListener('change',applyTrigger); });
    tw.appendChild(ks); tw.appendChild(hrs); tw.appendChild(day); tw.appendChild(url); tw.appendChild(below); tw.appendChild(what); tw.appendChild(hint); showTrigger();
    opts.appendChild(tw);
  }

  // Task-level date + tag
  const pm=el('div','panel-meta');
  // one Date button: it says the day, time, end, reminder and repeat, and opens the date popup to change any of them (date-pop.js)
  const agentDates=taskWs(t)==='agent';
  const dueBtn=el('button','sm due-btn'+(t.due?' set':'')); dueBtn.type='button'; dueBtn.setAttribute('aria-haspopup','dialog');
  dueBtn.innerHTML=I.cal; dueBtn.appendChild(el('span','',t.due?dpSummary(taskDateValue(t)):'Date'));
  if(t.due&&t.remind&&!agentDates){ const bell=el('span','due-bell'); bell.innerHTML=I.bell; bell.title='Reminder set'; dueBtn.appendChild(bell); }
  // repeat: ticking it off makes the next one (recur.js); agent tasks use their own schedule above
  if(t.due&&!agentDates&&t.recur&&RECUR_CHIPS[t.recur.every])dueBtn.appendChild(el('span','due-rep','↻ '+RECUR_CHIPS[t.recur.every]));
  dueBtn.title=t.due?'Change the date, time, reminder or repeat':'Give it a due date';
  dueBtn.addEventListener('click',function(){
    datePopOpen(dueBtn,taskDateValue(t),{key:'panel-'+t.id,range:!agentDates,remind:!agentDates,repeat:!agentDates&&!t.done,cal:true,
      onChange:function(v){ const x=state.tasks.find(function(y){ return y.id===t.id; }); if(x)taskSetDate(x,v); }});
  });
  const tagIn=el('input','sm tag-inp'); tagIn.value=t.tag||''; tagIn.placeholder='tag'; tagIn.setAttribute('list','tagOptions'); tagIn.setAttribute('aria-label','Tag');
  tagIn.addEventListener('change',function(){ t.tag=tagIn.value.trim()||null; touch(); });
  tagIn.addEventListener('keydown',function(e){ if(e.key==='Enter')tagIn.blur(); });
  pm.appendChild(dueBtn); pm.appendChild(tagIn); opts.appendChild(pm);

  // Photos and files: on any (non-agent) task, for everyone who syncs (task-files.js). Encrypted on the device,
  // counted toward the account's space, kept as long as the task has them. A visible button picks them; paste
  // (Ctrl+V) or drop works too. Older photos (t.images, before files were encrypted) still show and can be removed.
  if(taskWs(t)!=='agent'&&(taskFilesOn()||(t.images||[]).length||(t.files||[]).length)){
    const box=el('div','task-files'); box.style.margin='2px 0 8px';
    const strip=el('div','att-thumbs');
    const fileIn=document.createElement('input'); fileIn.type='file'; fileIn.multiple=true; fileIn.hidden=true;
    fileIn.addEventListener('change',function(){ addFiles(fileIn.files); fileIn.value=''; });
    const addBtn=el('button','ghost mono task-files-add','Add photo or file'); addBtn.type='button';
    addBtn.addEventListener('click',function(){ fileIn.click(); });
    const uploading=[]; // in-flight {file, preview, failed, why}
    function badge(th,text){ const b=el('div',null,text); b.style.cssText='position:absolute;left:0;right:0;bottom:0;font-family:var(--mono);font-size:8px;text-align:center;background:rgba(20,20,20,.62);color:#fff;padding:1px 0'; th.appendChild(b); }
    function removeBtn(label,onGo){ const x=el('button',null,'x'); x.setAttribute('aria-label',label); x.addEventListener('click',function(e){ e.stopPropagation(); onGo(); }); return x; }
    function drawFiles(){
      strip.innerHTML='';
      (t.images||[]).forEach(function(u,i){ // older, unencrypted photos
        const th=el('div','att-thumb'); const im=document.createElement('img'); im.src=webPicture(u); im.alt='Photo'; im.referrerPolicy='no-referrer'; // never a file or \\server address from a synced row
        im.addEventListener('click',function(){ openLightbox((t.images||[]).map(function(x,j){ return {image:webPicture(x),label:'Photo '+(j+1)}; }),i); });
        th.appendChild(im); th.appendChild(removeBtn('Remove photo',function(){ const lt=liveTask(t); lt.images=(lt.images||[]).filter(function(y){ return y!==u; }); if(!lt.images.length)delete lt.images; t.images=lt.images; drawFiles(); touch(); }));
        strip.appendChild(th);
      });
      (t.files||[]).forEach(function(fl){
        const gone=function(){ const lt=liveTask(t); lt.files=(lt.files||[]).filter(function(y){ return y.id!==fl.id; }); if(!lt.files.length)delete lt.files; t.files=lt.files; taskFilesRemove([fl]); drawFiles(); touch(); };
        if(taskFileIsImage(fl)){
          const th=el('div','att-thumb'); th.title=fl.name; const im=document.createElement('img'); im.alt=fl.name; th.appendChild(im);
          taskFileUrl(fl).then(function(u){ im.src=u; }).catch(function(){ badge(th,'gone'); });
          im.addEventListener('click',function(){ taskFileShow(t,fl); });
          th.appendChild(removeBtn('Remove '+fl.name,gone)); strip.appendChild(th);
        } else {
          const chip=el('div','att-file'); chip.title='Open '+fl.name;
          const nm=el('button','att-file-name',fl.name+' · '+taskFileSize(fl.size)); nm.type='button';
          nm.addEventListener('click',function(){ taskFileShow(t,fl); });
          chip.appendChild(nm); chip.appendChild(removeBtn('Remove '+fl.name,gone)); strip.appendChild(chip);
        }
      });
      uploading.forEach(function(u){
        let th;
        if(u.preview){ th=el('div','att-thumb'); const im=document.createElement('img'); im.src=u.preview; im.alt=u.failed?'Upload failed':'Uploading'; th.appendChild(im); badge(th,u.failed?'retry':'…'); }
        else th=el('div','att-file',(u.failed?'retry: ':'uploading: ')+u.file.name);
        th.style.opacity=u.failed?'1':'.55';
        if(u.failed){ th.style.cursor='pointer'; th.title='Upload failed: '+(u.why||'')+'. Click to try again.'; th.addEventListener('click',function(){ u.failed=false; drawFiles(); doUpload(u); }); }
        strip.appendChild(th);
      });
      strip.hidden=!strip.childNodes.length;
      addBtn.hidden=!taskFilesOn();
    }
    async function doUpload(u){
      try{
        const entry=await taskFileUpload(u.file);
        const k=uploading.indexOf(u); if(k!==-1)uploading.splice(k,1); if(u.preview)try{ URL.revokeObjectURL(u.preview); }catch(_e){}
        const lt=liveTask(t); lt.files=(lt.files||[]).concat([entry]); t.files=lt.files; drawFiles(); touch();
      }catch(e){ u.failed=true; u.why=e.message; drawFiles(); pasteToast('Couldn’t add '+u.file.name+': '+e.message); }
    }
    function addFiles(list){
      if(!taskFilesOn()){ pasteToast('Photos and files need sync: set it up in Settings > Device sync.'); return; }
      const room=Math.max(0,TASK_FILES_MAX-(t.files||[]).length-uploading.length);
      const files=Array.from(list||[]).slice(0,room);
      if(Array.from(list||[]).length>room)pasteToast('A task holds up to '+TASK_FILES_MAX+' photos and files.');
      files.forEach(function(file){
        const u={file:file,preview:/^image\//.test(file.type)?URL.createObjectURL(file):null,failed:false};
        uploading.push(u); doUpload(u); // shows at once, uploads in the background
      });
      drawFiles();
    }
    drawFiles(); box.appendChild(strip); box.appendChild(addBtn); box.appendChild(fileIn); panel.appendChild(box);
    picTargets[t.id]={add:addFiles,el:panel}; // lets a pasted screenshot land here
    panel.addEventListener('dragover',function(e){ if(e.dataTransfer&&Array.from(e.dataTransfer.types||[]).indexOf('Files')!==-1){ e.preventDefault(); } });
    panel.addEventListener('drop',function(e){ if(e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files.length){ e.preventDefault(); addFiles(e.dataTransfer.files); } });
  }

  // Subtasks section: the label only once there are some ("Add a subtask…" says it otherwise)
  if(t.subs.length)panel.appendChild(el('span','subs-label','Subtasks'));
  const ul=el('ul','subs');

  t.subs.forEach(function(s){
    const li=el('li','sub'+(s.done?' done':''));
    const c=el('button','subcheck'+(s.done?' on':'')); c.innerHTML=I.check;
    c.setAttribute('aria-label',s.done?'Mark subtask as not done':'Mark subtask as done');
    c.addEventListener('click',function(){ s.done=!s.done; touch(); });
    const sp=el('span','subtitle',s.title);

    // right-side: date widget + delete
    const smeta=el('div','sub-meta');
    const dateArea=el('div','sub-date-area');

    function showChip(){
      dateArea.innerHTML='';
      if(s.due){
        const info=dateInfo(s.due);
        const chip=el('button','chip date'+(info.cls?' '+info.cls:''),info.text);
        chip.title='Click to change date'; chip.style.cursor='pointer';
        chip.addEventListener('click',function(e){ e.stopPropagation(); openPicker(); });
        dateArea.appendChild(chip);
      } else {
        const calBtn=el('button','icon'); calBtn.innerHTML=I.cal; calBtn.setAttribute('aria-label','Add due date');
        calBtn.addEventListener('click',function(e){ e.stopPropagation(); openPicker(); });
        dateArea.appendChild(calBtn);
      }
    }

    function openPicker(){
      dateArea.innerHTML='';
      const inp=el('input','sm sub-date-inp'); inp.type='date'; inp.value=s.due||'';
      let saved=false;
      function commit(){ if(saved)return; saved=true; s.due=inp.value||null; touch(); }
      inp.addEventListener('change',commit);
      inp.addEventListener('blur',commit);
      inp.addEventListener('keydown',function(ke){ if(ke.key==='Enter'||ke.key==='Escape')inp.blur(); });
      dateArea.appendChild(inp);
      requestAnimationFrame(function(){ inp.focus(); try{inp.showPicker();}catch(_){} });
    }

    showChip();
    const dx=iconBtn(I.x,'Delete subtask');
    dx.addEventListener('click',function(){ t.subs=t.subs.filter(function(x){ return x.id!==s.id; }); touch(); });
    smeta.appendChild(dateArea); smeta.appendChild(dx);
    li.appendChild(c); li.appendChild(sp); li.appendChild(smeta);
    ul.appendChild(li);
  });

  panel.appendChild(ul);

  // Add-subtask row: title + optional due date, Enter to add. The date is a small calendar
  // button (like on each subtask) that opens the picker, then shows as a chip
  const addRow=el('div','subadd-row');
  const add=el('input','subadd'); add.placeholder='Add a subtask…'; add.setAttribute('data-id',t.id);
  const newDueArea=el('div','sub-date-area');
  let newDue=null;
  function showNewDue(){
    newDueArea.innerHTML='';
    const b=newDue?el('button','chip date',dateInfo(newDue).text):el('button','icon sub-new-cal');
    if(!newDue)b.innerHTML=I.cal;
    b.setAttribute('aria-label',newDue?'Change subtask due date':'Subtask due date');
    b.title=newDue?'Click to change date':'Give it a due date';
    b.addEventListener('click',function(e){ e.stopPropagation(); pickNewDue(); });
    newDueArea.appendChild(b);
  }
  function pickNewDue(){
    newDueArea.innerHTML='';
    const inp=el('input','sm sub-date-inp'); inp.type='date'; inp.value=newDue||''; inp.setAttribute('aria-label','Subtask due date');
    let saved=false;
    function commit(){ if(saved)return; saved=true; newDue=inp.value||null; showNewDue(); }
    inp.addEventListener('change',commit);
    inp.addEventListener('blur',commit);
    inp.addEventListener('keydown',function(ke){ if(ke.key==='Enter'){ commit(); doAddSub(); } else if(ke.key==='Escape')inp.blur(); });
    newDueArea.appendChild(inp);
    requestAnimationFrame(function(){ inp.focus(); try{inp.showPicker();}catch(_){} });
  }
  showNewDue();

  function doAddSub(){
    const v=add.value.trim(); if(!v){ add.focus(); return; }
    t.subs.push({id:uid(),title:v,done:false,due:newDue});
    add.value=''; newDue=null;
    persist(); render();
    requestAnimationFrame(function(){ const next=document.querySelector('input.subadd[data-id="'+t.id+'"]'); if(next)next.focus(); });
  }
  add.addEventListener('keydown',function(e){ if(e.key==='Enter')doAddSub(); });
  addRow.appendChild(add); addRow.appendChild(newDueArea);
  panel.appendChild(addRow);
  return panel;
}

/* ── render ── */
let renderWaiting=false; // a phone, mid-answer: the redraw is held until the box is left
// the filter menu under the three-line button: open or not; a tap anywhere else, or Escape, closes it
let fmenuOpen=false;
let fmenuSubs={}; // which of the tag groups (Classes, Other) he opened or shut since the menu opened
function fmenuIsClass(tg){ return /^[A-Za-z]{2,5}[ -]?\d{3,4}[A-Za-z]?$/.test(String(tg).trim()); } // "ECN 322", "HIST 1700"
document.addEventListener('click',function(e){
  if(fmenuOpen&&!(e.target.closest&&e.target.closest('.fmenu-wrap'))){ fmenuOpen=false; render(); }
});
document.addEventListener('keydown',function(e){ if(fmenuOpen&&e.key==='Escape'){ fmenuOpen=false; render(); } });
// The three-line filter button and its menu, put into box. Used by the To do tab and by Home's own list
// (home.js), so one choice holds on both. wsOn: offer All / Personal / Work as well as the tags.
function fmenuDraw(box,tags,wsOn){
  const wrap=el('span','fmenu-wrap');
  const now=[];
  if(wsOn&&state.wsFilter)now.push(state.wsFilter==='work'?'Work':'Personal');
  if(state.filter!==null)now.push(state.filter);
  const mb=el('button','fmenu-btn'+(now.length?' active':'')); mb.type='button';
  mb.setAttribute('aria-label','Filter tasks'); mb.setAttribute('aria-expanded',fmenuOpen?'true':'false'); mb.title='Filter tasks';
  mb.appendChild(el('span','fmenu-lines'));
  if(now.length)mb.appendChild(el('span','fmenu-now',now.join(' · '))); // what is filtered now, so a short list is no surprise
  // render() swaps this button for a new one, so the tap must not reach the close-on-tap-elsewhere check
  mb.addEventListener('click',function(e){ e.stopPropagation(); fmenuOpen=!fmenuOpen; fmenuSubs={}; render(); });
  wrap.appendChild(mb);
  if(fmenuOpen){
    const menu=el('div','fmenu'); menu.setAttribute('role','menu');
    const item=function(label,on,pick){
      const b=el('button','fmenu-item'+(on?' on':''),label); b.type='button'; b.setAttribute('role','menuitemradio'); b.setAttribute('aria-checked',on?'true':'false');
      b.addEventListener('click',function(e){ e.stopPropagation(); pick(); fmenuOpen=false; render(); });
      menu.appendChild(b);
    };
    if(wsOn){
      if(tags.length)menu.appendChild(el('div','fmenu-head','List'));
      [['All',null],['Personal','personal'],['Work','work']].forEach(function(pair){
        item(pair[0],state.wsFilter===pair[1],function(){ state.wsFilter=pair[1]; });
      });
    }
    if(tags.length){
      if(wsOn){ menu.appendChild(el('div','fmenu-rule')); menu.appendChild(el('div','fmenu-head','Tags')); }
      item('All tags',state.filter===null,function(){ state.filter=null; });
      const tagItem=function(tg,sub){ item(tg,state.filter===tg,function(){ state.filter=tg; }); if(sub)menu.lastChild.classList.add('sub'); };
      // class codes ("ECN 322") and the rest each fold under their own line, so the menu stays short;
      // the one holding the tag in use starts open
      const classes=tags.filter(fmenuIsClass), other=tags.filter(function(tg){ return !fmenuIsClass(tg); });
      if(classes.length&&other.length){
        [['Classes',classes],['Other',other]].forEach(function(g){
          const open=fmenuSubs[g[0]]!==undefined?fmenuSubs[g[0]]:g[1].indexOf(state.filter)!==-1;
          const sb=el('button','fmenu-sub',g[0]); sb.type='button'; sb.setAttribute('aria-expanded',open?'true':'false');
          sb.appendChild(el('span','fmenu-count',String(g[1].length)));
          sb.addEventListener('click',function(e){ e.stopPropagation(); fmenuSubs[g[0]]=!open; render(); });
          menu.appendChild(sb);
          if(open)g[1].forEach(function(tg){ tagItem(tg,true); });
        });
      } else tags.forEach(function(tg){ tagItem(tg,false); });
    }
    wrap.appendChild(menu);
  }
  box.appendChild(wrap);
}
function render(){
  if(typeof updatePlanBtn==='function')updatePlanBtn(); // swipe.js: how many cards wait in Plan your day
  if(state.activeTab==='home'&&typeof renderHome==='function')renderHome(); // home.js: its thread and lists are drawn from the same tasks
  if(typeof drawWelcomeCard==='function')drawWelcomeCard(); // welcome.js: the first-launch card, on To do only
  if(typeof drawSyncNudge==='function')drawSyncNudge(); // welcome.js: nothing syncing yet → recommend it
  if(typeof demoDraw==='function')demoDraw(); // demo.js: the example to-dos are on the list → say so
  // a background sync or Claude's answer re-renders the list; if you were typing an
  // answer, put the cursor back so your next keystrokes don't hit list shortcuts
  const ae=document.activeElement;
  const typing=!!(ae&&ae.dataset&&(ae.dataset.replyFor||ae.dataset.draftFor));
  // on a phone the rebuilt box can't take the keyboard back (only a tap opens it), so the redraw waits until you
  // leave the box: a moment after, so a tap on Send or a chevron lands on the buttons it was aimed at
  if(typing&&touchDevice()){
    if(!renderWaiting){ renderWaiting=true; ae.addEventListener('blur',function(){ setTimeout(function(){ if(renderWaiting){ renderWaiting=false; render(); } },300); },{once:true}); }
    return;
  }
  renderWaiting=false;
  if(typing){
    const attr=ae.dataset.replyFor?'data-reply-for':'data-draft-for', id=ae.dataset.replyFor||ae.dataset.draftFor, s=ae.selectionStart, e=ae.selectionEnd;
    queueMicrotask(function(){
      const ta=document.querySelector('textarea['+attr+'="'+id+'"]');
      if(ta&&document.activeElement!==ta){ ta.focus(); try{ ta.setSelectionRange(s,e); }catch(err){} }
    });
  }
  // a pulsing dot on the Agent tab while any task is running, so you see it from other tabs
  const anyWorking=state.tasks.some(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='working'&&!quietLook(t); });
  const ta=$('tabAgent'); if(ta){ ta.classList.toggle('busy',anyWorking); ta.title=anyWorking?'The Agent is working on a task':''; }
  const onAgent=state.activeTab==='agent', onSchool=state.activeTab==='school', onWork=state.activeTab==='work', onFamily=state.activeTab==='family';
  const tab=onAgent?'agent':onSchool?'school':onWork?'work':onFamily?'family':'list';
  // the Group tab: family.js decides when it shows (everyone on the Romulus server, or anyone in a group)
  if(typeof famShowTab==='function')famShowTab();
  // every tab shows from the start; one whose list isn't connected yet says how to connect it
  const unconnected=onAgent?!agentAvailable():onSchool?!schoolConfigured():onWork?!workConfigured():onFamily?!familyConfigured():false;
  document.querySelector('.composer').hidden=unconnected||state.activeTab==='home'||(typeof isViewTab==='function'&&isViewTab(state.activeTab)); // a background sync re-renders from any tab: keep the box off the tabs that hide it (switchTab)
  $('searchBox').hidden=unconnected;
  $('connectCard').hidden=!unconnected;
  if(unconnected){
    const what=onAgent?['Agent','agent','Hand tasks to the Agent. It comes back when it needs you.']
      :onSchool?['School','school','Your assignments, with due dates pulled in from your course calendars.']
      :onFamily?['Family','family','One list everyone on your family plan keeps together: groceries, chores, a trip. Changes show up on everyone’s devices as they happen, end-to-end encrypted.']
      :['Work','work','A second list that syncs with your work project.'];
    $('connectTitle').textContent=onFamily?'Share a list with your family':'Connect your '+what[0]+' list';
    $('connectText').textContent=what[2]+(onFamily?' Start it, or join with the code someone on your plan gave you, in Settings.':' It’s shared online between your computer'+(onAgent?', phone and mini PC':' and phone')+', so it needs connecting once.');
    $('connectBtn').setAttribute('data-ws',what[1]);
  }
  const tasks=state.tasks.filter(function(t){ return inTab(t,tab); });
  // a tag named like a list ("work") would repeat the Personal/Work chips above,
  // so it gets no chip of its own; the tasks keep their tag
  const listNamed=function(tg){ return workConfigured()&&['personal','work'].indexOf(tg.toLowerCase())!==-1; };
  const tags=[]; tasks.forEach(function(t){ if(t.tag&&!listNamed(t.tag)&&tags.indexOf(t.tag)===-1)tags.push(t.tag); }); tags.sort(function(a,b){ return a.localeCompare(b); });
  if(state.filter&&tags.indexOf(state.filter)===-1)state.filter=null;
  const dl=$('tagOptions'); dl.innerHTML='';
  tags.forEach(function(tg){ const o=document.createElement('option'); o.value=tg; dl.appendChild(o); });

  const open=tasks.filter(function(t){ return !t.done; });
  let overdue=0,dueToday=0;
  open.forEach(function(t){ if(!t.due)return; const d=dateInfo(t.due).diff; if(d<0)overdue++; else if(d===0)dueToday++; });
  let cHtml=open.length+' open';
  if(overdue)cHtml+=' &middot; <span class="warn">'+overdue+' overdue</span>';
  else if(dueToday)cHtml+=' &middot; '+dueToday+' due today';
  // parked = you've seen it and set it aside: still there, but no longer counted as needing you
  const needing=state.tasks.filter(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&!t.parked; })
    .sort(function(a,b){ return getSortKey(a)-getSortKey(b); }); // same order as the Agent tab
  $('counts').innerHTML=cHtml;
  // one count, not a chip per task: the tasks themselves wear a "needs you" badge on the Agent tab.
  // Tapping it opens the next one that needs you, so tapping again walks through them
  const nb=$('needsBar'); nb.innerHTML=''; nb.hidden=!needing.length;
  if(needing.length){
    const at=state.activeTab==='agent'?needing.findIndex(function(t){ return t.id===state.selectedId; }):-1;
    const c=el('button','needs-chip'+(at!==-1?' on':''));
    c.textContent=needing.length+(needing.length===1?' needs you':' need you');
    c.title=needing.map(function(t){ return t.title; }).slice(0,12).join('\n')+(needing.length>12?'\n…':''); // the names live in the hover
    c.addEventListener('click',function(){ openTaskById(needing[(at+1)%needing.length].id); });
    nb.appendChild(c);
  }
  $('newAttBtn').hidden=!onAgent||!attachProfile(); drawComposerAtts();
  $('legionBtn').hidden=!onAgent; if(!onAgent)setLegion(false);
  $('newTitle').placeholder=onAgent&&legionOn?'What should the legion research?':onAgent?'Add a task for the Agent…':onSchool?'Add an assignment… (tag = class)':onWork?'Add a work task…':onFamily?'Add something for the family…':'Add a task…';

  // filters: one three-line button that opens a menu, the same on the computer and the phone.
  // The list choices (All / Personal / Work) show only when a work list is connected, and not on the Agent tab.
  const wsOn=workConfigured()&&tab==='list';
  if(!workConfigured()&&state.wsFilter)state.wsFilter=null;
  const fl=$('filters'); fl.innerHTML='';
  if(wsOn||tags.length){
    fl.hidden=false;
    fmenuDraw(fl,tags,wsOn);
  } else { fl.hidden=true; if(tab!=='home')fmenuOpen=false; }

  const q=state.search;
  const visible=function(t){
    if(tab==='list'&&state.wsFilter){ const w=taskWs(t); if(state.wsFilter==='work'?w!=='work':w==='work')return false; } // Personal includes school
    if(state.filter!==null&&t.tag!==state.filter)return false;
    if(!q)return true;
    if(t.title.toLowerCase().indexOf(q)!==-1)return true;
    if(t.tag&&t.tag.toLowerCase().indexOf(q)!==-1)return true;
    return t.subs.some(function(s){ return s.title.toLowerCase().indexOf(q)!==-1; });
  };
  const openVis=open.filter(visible).slice().sort(function(a,b){ return getSortKey(a)-getSortKey(b); });
  navOrder=openVis.map(function(t){ return t.id; });
  if(state.selectedId&&navOrder.indexOf(state.selectedId)===-1)state.selectedId=null;
  drawLupaStuck(onAgent||tab==='list',tab==='list'); // agent-live-view.js: the local model's browser, when it stopped on a task (Human tab too, his verification steps first)
  drawLupaFiles(onAgent); // agent-chat.js: what the mini PC's browser downloaded
  if(typeof famDrawIncoming==='function')famDrawIncoming(tab==='list'); // family.js: to-dos sent to me, Add / No thanks
  drawYesPrompts(tab==='list'?needing:[]);
  drawSuggestions(tab==='list');
  const ol=$('openList'); ol.innerHTML='';
  openVis.forEach(function(t){ ol.appendChild(buildRow(t,true)); });
  ol.classList.toggle('has-dates',openVis.some(function(t){ return !!t.due; })); // the date column is only there while a row has one

  const es=$('emptyState');
  if(unconnected){ es.hidden=true; }
  else if(tasks.length===0){ es.hidden=false; es.textContent=onAgent?'No tasks for the Agent yet. Add one above.':onSchool?'No assignments yet — add one above (put the class in the tag).':onWork?'No work tasks yet — add one above.':'Nothing here yet — add your first task above.'; }
  else if(openVis.length===0){
    es.hidden=false;
    es.textContent=q?'No matches for "'+$('searchBox').value.trim()+'".':(state.filter?'Nothing open under "'+state.filter+'".':'All clear.');
  }
  else { es.hidden=true; }
  if(typeof drawAgentSetup==='function')drawAgentSetup(onAgent,tasks,es); // welcome.js: no AI connected yet → say so here

  const doneVis=tasks.filter(function(t){ return t.done; }).filter(visible).sort(function(a,b){ return b.created-a.created; });
  const ds=$('doneSection');
  if(doneVis.length){
    ds.hidden=false;
    $('doneToggle').textContent=(state.showDone?'\u25BE':'\u25B8')+' done \u00B7 '+doneVis.length;
    $('clearDone').textContent=state.confirmClear?'sure?':'clear';
    const dlst=$('doneList'); dlst.hidden=!state.showDone; dlst.innerHTML='';
    if(state.showDone)doneVis.forEach(function(t){ dlst.appendChild(buildRow(t,false)); });
    dlst.classList.toggle('has-dates',state.showDone&&doneVis.some(function(t){ return !!t.due; }));
  } else { ds.hidden=true; state.confirmClear=false; }
  markWrappedRows();
}
// a row whose chips didn't fit beside the title (they dropped to a line under it) gets 'wrapped', so that line
// starts under the title instead of floating mid-row, pushed over by the empty date column and the hover buttons
function markWrappedRows(){
  const rows=Array.prototype.slice.call(document.querySelectorAll('#openList > .task > .row, #doneList > .task > .row'));
  rows.forEach(function(r){ r.classList.remove('wrapped'); }); // measure each row as it lays out on its own
  const wrapped=rows.map(function(r){ const ti=r.querySelector('.title'), m=r.querySelector('.meta'); return !!(ti&&m&&m.getBoundingClientRect().top>=ti.getBoundingClientRect().bottom-1); });
  rows.forEach(function(r,i){ if(wrapped[i])r.classList.add('wrapped'); });
}
if(typeof window!=='undefined'){
  let wrapTimer=null;
  window.addEventListener('resize',function(){ clearTimeout(wrapTimer); wrapTimer=setTimeout(markWrappedRows,100); });
  if(typeof document!=='undefined'&&document.fonts&&document.fonts.ready)document.fonts.ready.then(markWrappedRows);
}

/* On the Human tab: one card per Agent task waiting on a yes ("Reply yes to submit it"), with a line
   of what it's about and Yes / No. Tap the card itself to open the task on the Agent tab. An order
   with its cart shows no Yes here: items can be left out there, so it opens the order instead. Same
   for words it will post: he reads (and can edit) them there first. */
function yesContext(t){
  const last=(Array.isArray(t.history)?t.history:[]).filter(function(h){ return h.who==='claude'; }).slice(-1)[0];
  let s=String((last&&last.text)||t.note||'');
  s=s.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*_`#>]+/g,'').replace(/\s+/g,' ').trim();
  s=s.replace(/[^.!?]*\breply\s*yes\b[^.!?]*[.!?]?/ig,'').trim(); // the ask itself is the buttons
  return s.length>220?s.slice(0,217).replace(/\s+\S*$/,'')+'…':s;
}
// home: the box at the top of Home (home.js renderHome), added to after the suggestions there rather than
// cleared; every question still waiting shows there, opened on the Agent tab or not, and a yes whose task is
// already a card in the chat (with its own Approve) is left to that card
function drawYesPrompts(needing,home){
  const box=home||$('yesPrompts'); if(!box)return; if(!home)box.innerHTML='';
  const inChat={}; if(home&&typeof homeThreadLoad==='function')homeThreadLoad().forEach(function(e){ if(e&&e.id)inChat[e.id]=1; });
  const asks=needing.filter(function(t){ return wantsYes(t)&&!inChat[t.id]; });
  // questions he hasn't opened on the Agent tab yet: asked here too (agent-ask.js)
  const questions=needing.filter(function(t){ return !wantsYes(t)&&Array.isArray(t.ask)&&t.ask.length&&(home||!askSeen(t)); });
  if(!home)box.hidden=!asks.length&&!questions.length; else if(asks.length||questions.length)box.hidden=false;
  questions.forEach(function(t){ box.appendChild(askPromptCard(t)); });
  asks.forEach(function(t){
    const c=el('div','yes-card'); c.tabIndex=0; c.title='Open this task on the Agent tab';
    const head=el('div','yes-head');
    head.appendChild(el('span','yes-who','The Agent asks'));
    head.appendChild(el('b','yes-title',t.title));
    c.appendChild(head);
    const ctx=yesContext(t); if(ctx)c.appendChild(el('p','yes-ctx',ctx));
    const row=el('div','yes-btns');
    const cart=Array.isArray(t.cart)&&t.cart.length;
    if(cart||hasDraft(t)||hasEmail(t)){
      const r=el('button','btn-accent',cart?'Review the order':hasEmail(t)?'Read the email':'Read what it will post');
      r.addEventListener('click',function(e){ e.stopPropagation(); openTaskById(t.id); });
      row.appendChild(r);
    } else {
      const y=yesButton(t); y.classList.remove('agent-yes'); row.appendChild(y);
      const n=el('button','btn-ghost','No');
      n.title='Tell the Agent no: it won’t go ahead';
      n.addEventListener('click',function(e){
        e.stopPropagation();
        const lt=liveTask(t);
        lt.reply='no'; agentSay(lt,'you','no'); lt.status='queued';
        buzz('send'); touch();
      });
      row.appendChild(n);
    }
    c.appendChild(row);
    c.addEventListener('click',function(){ openTaskById(t.id); });
    c.addEventListener('keydown',function(e){ if(e.key==='Enter'&&e.target===c)openTaskById(t.id); });
    box.appendChild(c);
  });
}

/* Also on the Human tab: the morning look-ahead's ideas (look-ahead.js), dates found in his email
   (calendars.js) and Finance's bill and charge reminders (bill-reminders.js), as cards with Accept / Deny.
   They're kept as Agent tasks with status "suggested", which no runner picks up and the Agent tab doesn't
   show. Accept: a look-ahead one goes to the Agent to start; an email date, a bill or a charge goes on his
   list. Deny deletes it, and the tombstone keeps it from coming back. */
function suggestionContext(t){
  if(t.suggest==='email'||t.suggest==='bill'||t.suggest==='charge'){
    const when=t.due?dateInfo(t.due,t.dueTime).text:'';
    return [when,String(t.notes||'').replace(/https:\/\/\S+/g,'').replace(/\s+/g,' ').replace(/:\s*$/,'.').trim()].filter(Boolean).join(' · ');
  }
  const s=String(t.note||'').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*_`#>]+/g,'').replace(/\s+/g,' ').trim();
  return s.length>260?s.slice(0,257).replace(/\s+\S*$/,'')+'…':s;
}
function acceptSuggestion(t){
  const lt=liveTask(t), kind=lt.suggest; delete lt.suggest;
  // a fresh id (moveTask tombstones the old one); the hourly bill check finds the to-do by name and due day
  if(kind==='email'||kind==='bill'||kind==='charge'){ moveTask(lt,'personal'); buzz('check'); return; } // touch() is moveTask's
  lt.status='queued'; lt.reply='yes'; agentSay(lt,'you','yes'); // its note offered the work: this is his go
  buzz('send'); touch();
}
// box: where they go (the To do tab's by default; Home has its own, at the top of the chat)
function drawSuggestions(show,box){
  box=box||$('suggestPrompts'); if(!box)return; box.innerHTML='';
  const list=show?state.tasks.filter(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='suggested'; })
    .sort(function(a,b){ return String(a.due||'9999').localeCompare(String(b.due||'9999')); }):[];
  box.hidden=!list.length;
  list.forEach(function(t){
    const c=el('div','yes-card suggest-card');
    const head=el('div','yes-head');
    head.appendChild(el('span','yes-who',t.suggest==='email'?'From your email':t.suggest==='bill'?'Bill coming due':t.suggest==='charge'?'A charge worth a look':'The Agent suggests'));
    head.appendChild(el('b','yes-title',t.title));
    c.appendChild(head);
    const ctx=suggestionContext(t); if(ctx)c.appendChild(el('p','yes-ctx',ctx));
    const row=el('div','yes-btns');
    // a new subscription's cancel page (bill-reminders.js): opens in his browser
    const link=t.suggest==='charge'&&String(t.notes||'').match(/https:\/\/\S+/);
    if(link){ const a=el('a','btn-ghost','Where to cancel it ↗'); a.href=link[0]; a.target='_blank'; a.rel='noopener'; row.appendChild(a); }
    const y=el('button','btn-accent','Accept');
    y.title=t.suggest==='look-ahead'?'The Agent starts on it':'Put it on your list';
    y.addEventListener('click',function(){ acceptSuggestion(t); });
    const n=el('button','btn-ghost','Deny');
    n.title='Drop it: it won’t be suggested again';
    n.addEventListener('click',function(){ deleteTask(liveTask(t)); });
    row.appendChild(y); row.appendChild(n);
    c.appendChild(row);
    box.appendChild(c);
  });
}
