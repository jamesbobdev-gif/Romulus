/* The cards above the list on the Human tab and at the top of Home: an Agent task waiting on a yes,
   and suggestions (look-ahead ideas, email dates, bills, charges) with Accept / Deny.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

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
