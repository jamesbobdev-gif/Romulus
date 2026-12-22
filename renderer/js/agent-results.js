/* Agent runner results from the desktop main process (Claude and the mini PC).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* "Finished" means the job itself is done, which usually takes his yes to something. An answer that still
   leaves him something to pick, answer, send or okay is waiting on him, whatever the AI called it.
   t: the task with this answer's pieces already on it; placed: an order went through; newCart: it brought one. */
function leftForHim(t,u,placed,newCart){
  if(placed)return false;
  return !!((Array.isArray(u.options)&&u.options.length)||newCart||(Array.isArray(t.ask)&&t.ask.length)||
    t.draft||t.email||t.seats||t.showtimes||t.theaters);
}

/* ── agent runner results (desktop only: main.js runs Claude, we apply + sync) ── */
if(window.desktop&&window.desktop.onAgentResults){
  window.desktop.onAgentWorking(function(p){
    // a plain list = Claude's run; {ids, lane:'local'} = the mini PC's
    const ids=Array.isArray(p)?p:(p&&p.ids)||[], lane=Array.isArray(p)?'claude':(p&&p.lane)||'claude';
    const reasons=(p&&p.reasons)||{};
    let changed=false;
    ids.forEach(function(id){
      const t=state.tasks.find(function(x){ return x.id===id; });
      if(t&&taskWs(t)==='agent'&&!t.done&&t.status==='queued'){
        t.status='working'; t.runFrom=Date.now(); // what he writes after this, the run can't see: it goes next
        // a #legion title (typed in later with the pencil) goes to Lupa whoever had it before (agent/routing.js laneOf)
        if(!t.lane||(lane==='local'&&t.lane!=='local'&&/(^|\s)#(legion|research)\b/i.test(t.title))){ t.lane=lane;
          delete t.routeAsk;
          if(reasons[id])agentSay(t,'sys','Routed → '+(lane==='local'?'The local model':'Claude')+' ('+reasons[id]+')'); }
        // a study plan or coach task a cloud AI had goes to the local model, signed in to his classes (agent/local-lane.js);
        // a study plan on the local model's lane goes to the cloud AIs while it's off (agent/runner.js)
        else if(t.lane!==lane&&p&&Array.isArray(p.moved)&&p.moved.indexOf(id)>=0){ t.lane=lane; delete t.cloud; delete t.lanePick;
          agentSay(t,'sys',lane==='local'?'Moved → The local model (it is signed in to your classes)':'Moved → the cloud AIs (the local model is off)'); }
        changed=true;
      }
      // the AI the runner is asking now: the pill shows it, and the task stays with it from here on
      // Claude taking over doesn't pin the task to Claude (only his pick on the pill does), so with "Save Claude for last" his next reply tries the others first
      if(t&&p&&p.cloud&&t.lane!=='local'&&t.status==='working'&&t.cloud!==p.cloud){ if(p.cloud!=='claude')t.cloud=p.cloud; else delete t.cloud; changed=true; }
      if(t&&p&&p.limitMs)runLimit[id]=Date.now()+p.limitMs; // a grocery run gets 40 min, not 15: the watchdog waits for it
      if(t&&p&&Array.isArray(p.tried)){ if((runTried[id]||[]).length!==p.tried.length)changed=true; runTried[id]=p.tried; }
    });
    if(changed)touch();
  });
  // an AI's key expired or its sign-in ran out: a to-do on his Human list says to reconnect it (one per AI)
  if(window.desktop.onAgentReconnect)window.desktop.onAgentReconnect(function(p){
    const title=String((p&&p.title)||''); if(!title)return;
    const prefix=title.slice(0,title.indexOf(':')+1);
    let todo=state.tasks.find(function(t){ return !t.done&&taskWs(t)==='personal'&&t.title.startsWith(prefix); });
    const made=!todo;
    if(made){
      todo={id:uid(),title:title,done:false,due:null,dueTime:null,tag:null,ws:'personal',subs:[],googleEventId:null,created:Date.now(),pin:CARD_STEP_TOP}; // top of his list (card-step.js)
      state.tasks.push(todo);
    }
    // and Romulus tells him in the Home conversation, on every device (home.js)
    const grown=typeof homeSignIn==='function'?homeSignIn(homeThreadLoad(),todo,Date.now()):null;
    if(grown)homeThreadSave(grown);
    if(made){ voiceToast(title,true); touch(); }
    else if(grown&&typeof renderHome==='function')renderHome();
  });
  // it answered again: that to-do is done
  if(window.desktop.onAgentReconnected)window.desktop.onAgentReconnected(function(p){
    const prefix=String((p&&p.prefix)||''); if(!prefix)return;
    let changed=false;
    state.tasks.forEach(function(t){ if(!t.done&&taskWs(t)==='personal'&&t.title.startsWith(prefix)){ t.done=true; changed=true; } });
    if(changed)touch();
  });
  // what the mini PC's model (or Claude) is doing right now: shown live in that task's box, without re-rendering.
  // Claude's also carry its checklist and which of his mid-run messages it has taken
  if(window.desktop.onAgentLive)window.desktop.onAgentLive(function(p){
    if(!p||!p.id)return;
    const first=!liveText[p.id]&&!!p.text;
    liveText[p.id]=String(p.text||'');
    let redraw=first; // Claude's step box appears with its first step
    if(Array.isArray(p.plan)){
      livePlan[p.id]=p.plan;
      const pl=document.querySelector('.agent-plan[data-id="'+p.id+'"]');
      if(pl)fillPlan(pl,p.plan);
    }
    if(Array.isArray(p.heard)&&p.heard.length!==(liveHeard[p.id]||[]).length){ liveHeard[p.id]=p.heard; redraw=true; }
    const box=document.querySelector('.agent-live[data-id="'+p.id+'"]');
    const shown=liveShown(liveText[p.id]);
    if(!box&&shown)redraw=true; // the box shows once there's more than "X is on it" (the status card says that)
    if(box&&!redraw){ const stick=box.scrollTop+box.clientHeight>=box.scrollHeight-8; box.textContent=shown; if(stick)box.scrollTop=box.scrollHeight; }
    else if(redraw&&typeof render==='function')render();
  });
  // Claude is out of usage: these wait (no failure) until the reset, then run by themselves
  if(window.desktop.onAgentWaiting)window.desktop.onAgentWaiting(function(info){
    let changed=false;
    (info.ids||[]).forEach(function(id){
      const t=state.tasks.find(function(x){ return x.id===id; });
      if(!t||taskWs(t)!=='agent'||t.done)return;
      if(t.status!=='queued'||t.waitUntil!==info.until){ t.status='queued'; t.waitUntil=info.until; changed=true; }
      // the computer slept mid-run: it starts over now (no failure, same AI)
      if(info.slept){ delete t.runFrom; delete liveText[t.id]; if(typeof livePlan!=='undefined')delete livePlan[t.id];
        agentSay(t,'sys','Your computer went to sleep: starting again'); changed=true; }
      // it started beside another task that has the browser, and turned out to need the browser: it goes again when that one is done (agent/run-slots.js)
      if(info.browser){ delete t.runFrom; delete liveText[t.id]; if(typeof livePlan!=='undefined')delete livePlan[t.id];
        agentSay(t,'sys','This one needs the browser, which another task is using: it starts again when that one is done'); changed=true; }
    });
    if(changed)touch();
  });
  window.desktop.onAgentResults(function(updates){
    updates.forEach(agentApplyResult);
    if(typeof cardStepSync==='function')cardStepSync(); // stopped at a card number or PIN: that step goes on his To do list (card-step.js)
    touch();
  });
}
/* One answer onto its task: the desktop runner's (above) and Romulus cloud's (cloud-agent.js). The caller saves
   (touch) after its batch. */
function agentApplyResult(u){
    {
      const t=state.tasks.find(function(x){ return x.id===u.id; });
      // only answer tasks still waiting on this run (not ones the user moved, finished or deleted meanwhile).
      // Queued counts too: a reply sent mid-run from a device without this fix puts it back in the queue,
      // and dropping the answer then threw away a whole run (10+ minutes on the mini PC)
      if(!t||taskWs(t)!=='agent'||t.done||(t.status!=='working'&&!(t.status==='queued'&&t.runFrom)))return; // switching AI clears runFrom
      // an answer only counts from the lane that holds the task (he may have switched it meanwhile)
      if((t.lane==='local')!==(u.lane==='local'))return;
      // the mini PC failed (not reachable, crashed): the cloud AIs take it from here, with his reply still on it
      if(u.pinned)applyPinned(t,u.pinned); // what "chapter 8" turned out to be, before anything else reads the task
      if(u.handoff){
        t.lane='claude'; t.lanePick='claude'; delete t.cloud; delete t.claimedBy; // sticks: a Lupa that answers pings but can't run it doesn't take it back (routing.js laneOf) delete t.claimedAt; delete t.runFrom; delete liveText[t.id];
        t.status='queued'; t.waitUntil=null; t.stuck=null; t.shot=null;
        agentSay(t,'sys','The local model couldn’t finish ('+String(u.handoff).slice(0,160)+'): passing it to the next AI');
        return;
      }
      if(u.lane!=='local'){ const via=u.via||'claude'; if(via!=='claude')t.cloud=via; else if(t.cloud!=='claude')delete t.cloud; } // whoever answered: its pill, which it keeps (Claude only when he picked it)
      // what he wrote while it worked: the run never saw it, so it goes next, with this answer before it.
      // Claude takes his messages mid-run (agent/run-live.js): the ones it took (u.heard) are done with
      const heard=Array.isArray(u.heard)?u.heard:[];
      (t.history||[]).forEach(function(h){ if(h.who==='you'&&heard.indexOf(h.at)!==-1)h.heard=true; });
      delete livePlan[t.id]; delete liveHeard[t.id];
      const late=t.runFrom?(t.history||[]).filter(function(h){ return h.who==='you'&&h.at>t.runFrom&&!h.heard; }):[];
      const lateReply=late.length?late.map(function(h){ return h.text; }).join('\n'):(t.status==='queued'?t.reply:null);
      const lateImages=late.length?[].concat.apply([],late.map(function(h){ return Array.isArray(h.images)?h.images:[]; })):(t.status==='queued'?t.replyImages:null);
      // what it did on the way (the mini PC's live log), kept to read afterwards
      const thoughts=String(u.thoughts||liveText[t.id]||'').trim().slice(-6000);
      delete liveText[t.id]; delete t.runFrom;
      // "done" = finished: the task stays in the Agent tab until the user checks it off himself
      const reviewNote=t.note; // the order's review ("total … Reply yes"), for its total once it's placed
      // the reply this answer answered (not ones he wrote while it worked): his yes to the order, or not
      const seenYou=(t.history||[]).filter(function(h){ return h.who==='you'&&late.indexOf(h)===-1; }).slice(-1)[0];
      const answered=(t.status!=='queued'&&t.reply)||(seenYou&&seenYou.text)||'';
      t.status=u.status; t.done=false; t.note=u.note||null; delete t.parked;
      if(u.financeSeen)t.financeSeen=true; // The local model read his Finance for it: it never goes to a cloud AI (agent/routing.js) // a fresh answer needs a fresh look
      // it stopped for something in its way: why, what to do, and what its browser showed
      t.stuck=u.stuck&&(u.stuck.reason||u.stuck.fix)?{reason:String(u.stuck.reason||''),fix:String(u.stuck.fix||'')}:null;
      if(t.stuck&&u.stuck.verify)t.stuck.verify=true; // a password, code or robot check: his, on top of the Human tab (agent-live-view.js)
      t.shot=u.shot&&/^https:\/\//i.test(String(u.shot))?String(u.shot):null;
      t.page=u.page&&/^https:\/\//i.test(String(u.page))?String(u.page):null; // ◉ Watch opens it
      t.reply=null; t.replyImages=null; t.repeatDue=false; t.waitUntil=null; delete t.triggered;
      if('options' in u)t.options=u.options;
      // questions to tap through, and an order to deselect from: each answer brings its own (or none)
      t.ask=Array.isArray(u.ask)&&u.ask.length?u.ask:null; if(typeof askDrafts!=='undefined')delete askDrafts[t.id];
      // the order went through (it marked what was bought, or finished right after his yes to it): its cards
      // are his last order, pictures and all, and its cart goes. Any other answer keeps the cart and his
      // picks as they were, so the next run (whichever AI) still has them (cart-keep.js)
      let stocked=null; // his list's names the order already put in the pantry, pictures and sizes included
      const co=cartOutcome(t,u,reviewNote,answered);
      if(co.placed)stocked=keepLastOrder(t,(u.note||'')+'\n'+(reviewNote||''),u.list&&u.list.bought);
      // orders he placed himself that it found in his store account: their food goes into the pantry, once
      // each (grocery-list.js stockOrdered). One that finishes the task is the cart it was holding
      const self=typeof stockOrdered==='function'?stockOrdered(t,u.ordered,u.list&&u.list.bought):[];
      self.forEach(function(s){ agentSay(t,'sys',orderedLine(s)); if(s.covered&&s.covered.length)stocked=(stocked||[]).concat(s.covered); });
      delete t.cartCheck;
      if(co.cart==='new'){ t.cart=u.cart; delete t.cartOff; t.cartAt=Date.now(); delete t.cartLooks; } // grocery-list.js runCartCheck counts from here
      else if(co.cart==='clear'||(self.length&&u.status==='done')){ t.cart=null; delete t.cartOff; delete t.cartPick; delete t.cartAt; delete t.cartLooks; }
      // agent-draft.js: the words waiting on his yes, in full and editable (his edits start over with each answer)
      t.draft=u.draft&&typeof u.draft.text==='string'&&u.draft.text.trim()?{text:u.draft.text,where:String(u.draft.where||'')}:null; if(typeof draftEdits!=='undefined')delete draftEdits[t.id];
      // agent-email.js: an email it wrote, sent only by his Send (fresh with each answer)
      t.email=u.email&&Array.isArray(u.email.to)&&u.email.to.length&&u.email.body?{to:u.email.to,cc:Array.isArray(u.email.cc)?u.email.cc:[],subject:String(u.email.subject||''),body:String(u.email.body)}:null; if(typeof emailEdits!=='undefined')delete emailEdits[t.id];
      t.seats=u.seats&&Array.isArray(u.seats.rows)?u.seats:null; if(typeof seatDrafts!=='undefined')delete seatDrafts[t.id]; // seat-map.js: its pick, fresh each answer
      t.showtimes=u.showtimes&&Array.isArray(u.showtimes.days)?u.showtimes:null; if(typeof showDay!=='undefined')delete showDay[t.id]; // seat-map.js: days and times to tap
      t.theaters=u.theaters&&Array.isArray(u.theaters.theaters)?u.theaters:null; if(typeof theaterPick!=='undefined')delete theaterPick[t.id]; // seat-map.js: the theaters on a map
      // recipes to choose from, a draft to send, seats to pick: not finished yet, it waits on him (a placed order is)
      if(t.status==='done'&&leftForHim(t,u,co.placed,co.cart==='new'))t.status='needs-you';
      // just to look at (his grocery list): small cards. They stay up when an answer brings none ("add hummus"),
      // with what it added or removed on the list
      if(Array.isArray(u.cards)&&u.cards.length)t.cards=u.cards;
      else if(Array.isArray(t.cards)&&t.cards.length&&!t.cart&&u.list)t.cards=listCardsChanged(t.cards,u.list);
      // suggestions for the week start unselected: he taps the ones he wants
      if(co.cart==='new'){ const sg=t.cart.filter(function(it){ return it.suggested; }).map(function(it){ return it.name; }); if(sg.length)t.cartOff=sg; }
      if(u.list)applyListUpdate(t,u.list,stocked); // grocery-list.js: what it bought, added or removed
      // the dish those ingredients are for goes under Kitchen → Recipes (kitchen.js)
      if(u.list&&u.list.recipe&&typeof kitchenAgentRecipe==='function'){ const nr=kitchenAgentRecipe(u.list.recipe); if(nr)agentSay(t,'sys','Saved to your recipes: '+nr.name); }
      // a meal plan's per-day targets: his Food plan (health.js) is set to them, and grocery orders buy for it
      if(u.macros&&typeof healthSetPlan==='function'){ const line=healthSetPlan(u.macros,t.title); if(line)agentSay(t,'sys','Food plan (Health tab): '+line); }
      // the class sweep's finds go on his School list (wiring-school.js importClassItems)
      if(Array.isArray(u.school)&&u.school.length&&typeof importClassItems==='function'){
        const s=importClassItems(u.school);
        agentSay(t,'sys','School list: '+s.added+' added'+(s.moved?', '+s.moved+' with a new date':'')+(s.labeled?', '+s.labeled+' given their class':'')+' (of '+u.school.length+' found)');
      }
      // and the listed work it saw he already turned in comes off (wiring-school.js markClassDone)
      if(Array.isArray(u.schoolDone)&&u.schoolDone.length&&typeof markClassDone==='function'){
        const d=markClassDone(u.schoolDone);
        if(d.checked)agentSay(t,'sys','Checked off, already turned in: '+d.titles.join('; '));
      }
      // a case waiting on someone else (agent/triggers.js followUp): it watches until then. Never over one he set himself
      if(u.followUp&&u.followUp.kind&&(!t.trigger||t.trigger.auto)){ t.trigger=u.followUp; t.triggered=null; agentSay(t,'sys','Following up: starts again '+triggerText(u.followUp)); }
      // he asked to hear when a price drops (agent/triggers.js watchPrice): this task watches it. Never over a trigger of another kind he set himself
      if(u.watchPrice&&u.watchPrice.kind==='price'&&(!t.trigger||t.trigger.auto||t.trigger.kind==='price')&&!(t.trigger&&t.trigger.url===u.watchPrice.url&&(t.trigger.below||0)===(u.watchPrice.below||0))){
        t.trigger=u.watchPrice; t.triggered=null; agentSay(t,'sys','Watching the price: starts again '+triggerText(u.watchPrice)); }
      (Array.isArray(u.asks)?u.asks:[]).forEach(function(q){ agentSay(t,'sys','The local model asked Claude: '+q); });
      const extra=Array.isArray(u.options)&&u.options.length?{options:u.options.map(function(o){ return o.label; })}:{};
      if(u.lane==='local')extra.lane='local';
      if(['gemini','openai','openrouter','xai','groq','cloudflare','nvidia'].indexOf(u.via)!==-1)extra.via=u.via; // agent-chat.js PINNED_CLOUDS
      if(u.lane!=='local'&&typeof u.model==='string'&&u.model)extra.model=u.model.slice(0,80); // which model wrote it (task-panel.js shows it by the name)
      if(t.shot)extra.images=[t.shot];
      if(Array.isArray(u.plan)&&u.plan.length>=2){ t.goalPlan=u.plan; extra.plan=u.plan; } // a goal's steps: Start button (goals.js planBox)
      if(thoughts){
        extra.thoughts=thoughts;
        // only the newest few keep theirs: each is up to 6000 characters, synced with the task
        let kept=0; for(let i=(t.history||[]).length-1;i>=0;i--){ if(t.history[i].thoughts&&++kept>=3)delete t.history[i].thoughts; }
      }
      agentSay(t,'claude',u.note,Object.keys(extra).length?extra:null);
      // what he asked to have kept in his Notes tab (its `notes`): filed here, and the conversation says where
      if(Array.isArray(u.notes)&&u.notes.length&&state.ideas&&typeof uid==='function'){
        let filed=0;
        u.notes.forEach(function(n){ const r=fileAgentNote(state.ideas,n,Date.now(),uid); if(!r)return; filed++; agentSay(t,'sys',(r.had?'Already in your notes':'Saved to your notes')+(r.where?' under '+r.where:'')+': '+r.title); });
        if(filed){ if(typeof persist==='function')persist(); if(typeof renderIdeas==='function')renderIdeas(); }
      }
      if(lateReply){
        t.status='queued'; t.reply=lateReply; t.replyImages=lateImages&&lateImages.length?lateImages:null; t.stuck=null; t.shot=null;
        agentSay(t,'sys','You wrote while it was working: going again with that');
      }
      // what it would like to remember for later (its `pref` lines): shown in the conversation with Keep / Forget
      // (task-panel.js prefsBox), never saved by itself. A page the run read could have planted the line.
      const lines=(Array.isArray(u.pref)?u.pref:[u.pref]).filter(function(l){ return typeof l==='string'&&l.trim(); }).slice(0,6);
      if(lines.length)agentSay(t,'sys','It would like to remember '+(lines.length>1?'these':'this')+' for next time. Keep?',{prefs:lines});
      // sites the local model needed and couldn't open: the to-do on his Human list allows one (local-sites.js finds this task by siteWant)
      (Array.isArray(u.wanted)?u.wanted:[]).slice(0,3).forEach(function(h){ agentSay(t,'sys','It wanted to open '+h+', which isn’t on the sites it may open. A to-do on your To do list allows it; check that off and this runs again.',{siteWant:String(h)}); });
      // a step he said it needn't ask about again (its `allow`): Allow / Keep asking (standing.js), never saved by itself
      if(typeof u.allow==='string'&&u.allow.trim())agentSay(t,'sys','Stop asking before this step? Buying, sending, submitting and booking still wait for your yes.',{allow:u.allow.trim().slice(0,160)});
    }
}
/* A note the Agent was asked to keep ({under, title, text}, agent/task-context.js cleanNotes) goes into his
   Notes (ideas.js keeps them in state.ideas): into the group `under` names; or, when that is one of his notes,
   onto the end of that note; or into a new group by that name; with no `under`, into Unsorted. The same note
   twice (a second run) is kept once. Returns {title, where, had} or null */
function fileAgentNote(ideas,n,now,mkId){
  if(!ideas||!n||!n.title)return null;
  const same=function(a,b){ return String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase(); };
  const title=String(n.title), text=String(n.text||''), under=String(n.under||'').trim();
  const gone=function(g){ return !ideas.groups.some(function(x){ return x.id===g; }); };
  let gid='', where='';
  if(under){
    const g=ideas.groups.find(function(x){ return same(x.name,under); });
    if(g){ gid=g.id; where=g.name; }
    else if(same(ideas.inbox.name||'Unsorted',under)){ where=ideas.inbox.name||'Unsorted'; }
    else {
      const c=ideas.cards.find(function(x){ return same(x.text,under); });
      if(c){ // one of his notes: it goes on the end of that note
        const add=text?title+'\n'+text:title, secs=c.sections||[];
        if(secs.some(function(s){ return String(s.body||'').indexOf(add)!==-1; }))return {title:title,where:c.text,had:true};
        if(secs.length){ const last=secs[secs.length-1]; last.body=(last.body?last.body+'\n\n':'')+add; }
        else c.sections=[{id:mkId(),title:'',body:add}];
        c.updatedAt=now;
        return {title:title,where:c.text};
      }
      const order=ideas.groups.reduce(function(m,x){ return Math.max(m,x.order); },ideas.inbox.order)+1;
      const ng={id:mkId(),name:under,color:['yellow','green','blue','pink','purple'][ideas.groups.length%5],order:order,updatedAt:now};
      ideas.groups.push(ng); gid=ng.id; where=under;
    }
  }
  const inGroup=ideas.cards.filter(function(c){ return (c.group&&!gone(c.group)?c.group:'')===gid; });
  if(inGroup.some(function(c){ return same(c.text,title)&&String((c.sections&&c.sections[0]&&c.sections[0].body)||'')===text; }))return {title:title,where:where,had:true};
  const card={id:mkId(),text:title,group:gid,order:inGroup.reduce(function(m,c){ return Math.max(m,c.order); },-1)+1,updatedAt:now};
  if(text)card.sections=[{id:mkId(),title:'',body:text}];
  ideas.cards.push(card);
  return {title:title,where:where};
}
/* "chapter 8" turned out to be ECN 201's Chapter 8 Homework (agent/find-out.js pin_down_task): his task says so
   now, with its class, name, instructions and link, so this run's answer and every later one start from it.
   His own #tags stay on the title; a due date he set himself stays, the course's goes on one with none */
function applyPinned(t,p){
  if(!p||typeof p!=='object')return;
  const course=String(p.course||'').trim(), title=String(p.title||'').replace(/\s+/g,' ').trim().slice(0,160);
  if(!/^[A-Z]{2,5} \d{3,4}[A-Z]?$/.test(course)||title.length<3)return;
  const due=/^\d{4}-\d{2}-\d{2}$/.test(String(p.due||''))?p.due:null, time=due&&/^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.dueTime||''))?p.dueTime:null;
  const url=/^https:\/\//i.test(String(p.url||''))?String(p.url).slice(0,500):null;
  const details=String(p.details||'').replace(/\s+/g,' ').trim().slice(0,600);
  const was=t.title;
  const tags=(String(was||'').match(/(^|\s)#[a-z]+\b/gi)||[]).map(function(s){ return s.trim(); });
  t.title=[title].concat(tags).join(' ');
  t.tag=course;
  if(!t.due&&due){ t.due=due; t.dueTime=time; }
  const add=[details,url].filter(function(x){ return x&&String(t.notes||'').indexOf(x)===-1; });
  if(add.length)t.notes=add.concat(t.notes?[t.notes]:[]).join('\n\n');
  if(url){ try{ t.site=new URL(url).hostname.toLowerCase(); }catch(e){} }
  agentSay(t,'sys','Found it: “'+String(was||'').trim()+'” is '+course+', '+title+(due?' (due '+due+(time?' '+time:'')+')':'')+'. Your task says so now.');
}
function fmtWhen(ms){
  if(!ms)return '';
  const d=new Date(ms), today=new Date(); today.setHours(0,0,0,0);
  const dd=new Date(d); dd.setHours(0,0,0,0);
  const diff=Math.round((dd-today)/864e5);
  const time=d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(' ','').toLowerCase();
  if(diff===0)return 'today '+time;
  if(diff===-1)return 'yesterday '+time;
  if(diff===1)return 'tomorrow '+time;
  return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+time;
}
// repeating agent tasks: when their time comes, put them back in Claude's queue (desktop only —
// it's the device that runs Claude). Missed runs while the computer was off happen once on start.
// The local model's own computer leaves them to his main one, and steps in for a round that is a few
// minutes late: his computer is off, and that one is always on.
const REPEAT_STANDIN_MS=3*60*1000;
function runDueRepeats(){
  if(!window.desktop||!window.desktop.onAgentResults)return;
  let changed=false; const now=Date.now(), late=window.localWorkerHere?REPEAT_STANDIN_MS:0;
  state.tasks.forEach(function(t){
    if(taskWs(t)!=='agent'||!t.repeat||!t.nextRun||t.nextRun>now-late)return;
    t.nextRun=nextRepeatAt(t.repeat,now);
    changed=true;
    if(!t.done&&(t.status==='working'||t.status==='queued'))return; // a round is already going
    t.done=false; t.status='queued'; t.repeatDue=true; t.reply=null;
    agentSay(t,'sys','Scheduled run ('+repeatText(t.repeat)+')');
  });
  if(changed)touch();
}
if(window.desktop&&window.desktop.onAgentResults)setInterval(runDueRepeats,30*1000);
// is the mini PC reachable? (shown on its tasks; checked now and then while the app is open)
if(window.desktop&&window.desktop.localStatus){ setTimeout(refreshLocalStatus,3000); setInterval(refreshLocalStatus,60*1000); }
// watchdog: a run is killed after 15 min (40 for groceries), so "working" 2 min past that means it was cut off — queue it again
if(window.desktop&&window.desktop.onAgentResults){
  setInterval(function(){
    let changed=false; const cutoff=Date.now()-17*60*1000;
    state.tasks.forEach(function(t){
      const cut=t.lane==='local'?Date.now()-45*60*1000:cutoff; // the mini PC is slow: give it longer
      if(runLimit[t.id]&&Date.now()<runLimit[t.id]+2*60*1000)return; // its run still has time (the runner said how long)
      if(taskWs(t)==='agent'&&!t.done&&t.status==='working'&&(t.lane!=='local'||window.desktop.localStatus)&&(t.updatedAt||0)<cut){ t.status='queued'; changed=true; }
    });
    if(changed)touch();
  },60*1000);
}
// The conversation line for what the Agent asked to remember (agent-results.js, extra.prefs): the lines, and
// Keep / Forget until he has chosen. Keep is what writes them to its memory (appendPrefs); the choice syncs with the task.
function prefsBox(t,h){
  const box=el('div','conv-opts');
  h.prefs.forEach(function(l){
    const bar=String(l).indexOf('|');
    box.appendChild(el('div',null,'• '+(bar>0?String(l).slice(0,bar).trim()+': ':'')+String(bar>0?String(l).slice(bar+1):l).replace(/^\s*-\s*/,'').trim()));
  });
  if(h.prefsKept)box.appendChild(el('div',null,'Kept.'));
  else if(h.prefsDropped)box.appendChild(el('div',null,'Not kept.'));
  else{
    const row=el('div','conv-pref-btns');
    const keep=el('button','ghost mono','Keep'), drop=el('button','ghost mono','Forget');
    keep.addEventListener('click',function(e){ e.stopPropagation(); h.prefsKept=true; appendPrefs(h.prefs); touch(); render(); });
    drop.addEventListener('click',function(e){ e.stopPropagation(); h.prefsDropped=true; touch(); render(); });
    row.appendChild(keep); row.appendChild(drop); box.appendChild(row);
  }
  return box;
}
// New things Claude learned: "Section|text" goes under "## Section" (made if missing); a line that's
// already there (same words, any case) is skipped, so the memory doesn't fill with repeats
async function appendPrefs(lines){
  const p=prefsProfile(); if(!p)return;
  try{
   // the one sync loop (sync.js): compare-and-swap, never overwrite a change made meanwhile
   const r=await syncRowEdit(p,function(d){
    let text=((d&&d.text)||'').replace(/\s+$/,'');
    const norm=function(x){ return String(x).toLowerCase().replace(/[^a-z0-9$]+/g,' ').trim(); };
    let changed=false;
    lines.forEach(function(l){
      const bar=String(l).indexOf('|');
      const section=bar>0?String(l).slice(0,bar).trim():'Other';
      const item=String(bar>0?String(l).slice(bar+1):l).replace(/^\s*-\s*/,'').trim();
      if(!item)return;
      if(text.split('\n').some(function(x){ return norm(x.replace(/^\s*-\s*/,''))===norm(item); }))return; // already known
      const rows=text?text.split('\n'):[];
      const h=rows.findIndex(function(x){ return /^##\s+/.test(x)&&norm(x.replace(/^##\s+/,''))===norm(section); });
      if(h<0){ rows.push('', '## '+section, '- '+item); }
      else { let end=h+1; while(end<rows.length&&!/^##\s+/.test(rows[end]))end++; while(end>h+1&&!rows[end-1].trim())end--; rows.splice(end,0,'- '+item); }
      text=rows.join('\n').replace(/^\n+/,''); changed=true;
    });
    return changed?{v:1,text:text}:null;
   });
   if(!r.done)console.error('prefs append: the list kept changing');
  }catch(e){ console.error('prefs append failed',e); }
}
