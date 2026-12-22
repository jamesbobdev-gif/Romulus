/* The panel under an open task: its notes, date, repeat, subtasks, and for an Agent task its conversation
   and what it is doing. Built by buildPanel for a row that is open (task-row.js).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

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
