/* Your apps: on first launch he taps the apps he already uses, then Romulus walks him through each one, one
   screen at a time ("App 2 of 5: Todoist"). Each app is one or more of the ways Romulus already connects:
     cal      a calendar or email account (the Calendars & email picker in connect-accounts.js, window.openConnect)
     import   his tasks brought over from that app (the import card in task-import.js, window.openImport)
     agent    the Agent may use it (agent/apps-catalog.js, signed in to right here through window.desktop.appsConnect)
     zapier   the Agent reaches it through Zapier (connect Zapier here, then turn the app on at zapier.com)
     chat     message Romulus from it (Settings → Agent → Chat apps, chat-apps.js)
   The picker draws inside the welcome card the first time (welcome.js), and in its own card when opened again
   (window.openAppOnboard: Settings, Home). Where a step finishes in Settings, a bar at the bottom brings him back.
   Which apps he picked and how far he got waits in localStorage, so a restart picks up where he left off.
   Nothing here connects anything on its own: every step is a button he presses.
   onbAvailable(), onbActWords() and ONB_APPS are plain and load in node for the tests (test/app-onboard.test.js).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const ONB_KEY='tasks.appOnboard.v1';
const ONB_APPS=[
  // calendar and email
  { id:'google', name:'Gmail and Google Calendar', group:'Calendar and email', acts:[{kind:'cal',pick:'google'}] },
  { id:'outlook', name:'Outlook', group:'Calendar and email', acts:[{kind:'cal',pick:'microsoft'}] },
  { id:'icloud', name:'Apple Calendar', group:'Calendar and email', acts:[{kind:'cal',pick:'icloud'}] },
  { id:'school', name:'Canvas, Blackboard or D2L', group:'Calendar and email', acts:[{kind:'cal',pick:'school'}] },
  // tasks and notes
  { id:'todoist', name:'Todoist', group:'Tasks and notes', acts:[{kind:'import',source:'Todoist'},{kind:'agent',app:'todoist',ask:'what’s due in Todoist this week'}] },
  { id:'ticktick', name:'TickTick', group:'Tasks and notes', acts:[{kind:'import',source:'TickTick'},{kind:'agent',app:'ticktick',ask:'add this to TickTick'}] },
  { id:'gtasks', name:'Google Tasks', group:'Tasks and notes', acts:[{kind:'import',source:'Google Tasks'}] },
  { id:'mstodo', name:'Microsoft To Do', group:'Tasks and notes', acts:[{kind:'import',source:'Microsoft To Do'}] },
  { id:'reminders', name:'Apple Reminders', group:'Tasks and notes', acts:[{kind:'import',source:'Apple Reminders'}] },
  { id:'things', name:'Things', group:'Tasks and notes', acts:[{kind:'import',source:'A plain list'}] },
  { id:'notion', name:'Notion', group:'Tasks and notes', acts:[{kind:'agent',app:'notion',ask:'add these notes to Notion'},{kind:'import',source:'Notion'}] },
  { id:'trello', name:'Trello', group:'Tasks and notes', acts:[{kind:'import',source:'Trello'},{kind:'zapier',name:'Trello'}] },
  { id:'asana', name:'Asana', group:'Tasks and notes', acts:[{kind:'import',source:'Asana'},{kind:'zapier',name:'Asana'}] },
  { id:'evernote', name:'Evernote', group:'Tasks and notes', acts:[{kind:'agent',app:'evernote',ask:'find my Evernote note about the trip'}] },
  { id:'clickup', name:'ClickUp', group:'Tasks and notes', acts:[{kind:'agent',app:'clickup'}] },
  { id:'linear', name:'Linear', group:'Tasks and notes', acts:[{kind:'agent',app:'linear'}] },
  { id:'airtable', name:'Airtable', group:'Tasks and notes', acts:[{kind:'agent',app:'airtable'}] },
  // chat
  { id:'telegram', name:'Telegram', group:'Message Romulus from', acts:[{kind:'chat',app:'telegram'}] },
  { id:'discord', name:'Discord', group:'Message Romulus from', acts:[{kind:'chat',app:'discord'}] },
  { id:'slack', name:'Slack', group:'Message Romulus from', acts:[{kind:'chat',app:'slack'}] },
  { id:'whatsapp', name:'WhatsApp', group:'Message Romulus from', acts:[{kind:'chat',app:'whatsapp'}] },
  { id:'imessage', name:'iMessage', group:'Message Romulus from', acts:[{kind:'chat',app:'imessage'}] },
  // files and the rest
  { id:'gdrive', name:'Google Drive', group:'Files and more', acts:[{kind:'zapier',name:'Google Drive'}] },
  { id:'dropbox', name:'Dropbox', group:'Files and more', acts:[{kind:'agent',app:'dropbox',ask:'find the lease PDF in my Dropbox'}] },
  { id:'github', name:'GitHub', group:'Files and more', acts:[{kind:'agent',app:'github',ask:'what issues are open on GitHub'}] },
  { id:'canva', name:'Canva', group:'Files and more', acts:[{kind:'agent',app:'canva'}] },
  { id:'figma', name:'Figma', group:'Files and more', acts:[{kind:'zapier',name:'Figma'}] },
  { id:'calendly', name:'Calendly', group:'Files and more', acts:[{kind:'agent',app:'calendly',ask:'who booked a Calendly time this week'}] },
  { id:'strava', name:'Strava', group:'Files and more', acts:[{kind:'agent',app:'strava',ask:'how far did I run on Strava this month'}] },
  { id:'spotify', name:'Spotify', group:'Files and more', acts:[{kind:'zapier',name:'Spotify'}] },
  { id:'stripe', name:'Stripe', group:'Files and more', acts:[{kind:'agent',app:'stripe'}] },
  { id:'paypal', name:'PayPal', group:'Files and more', acts:[{kind:'agent',app:'paypal'}] },
  { id:'zapier', name:'Zapier', group:'Files and more', acts:[{kind:'agent',app:'zapier',ask:'add a row to my Google Sheet through Zapier'}] }
];

/* what this device can set up → the apps worth showing, each with only the steps that work here.
   caps: { cal, agent, chat, mac } (a phone has calendars and importing, the Agent's apps live on the computer) */
function onbAvailable(caps){
  const c=caps||{};
  const ok=function(a){
    if(a.kind==='cal')return !!c.cal;
    if(a.kind==='agent'||a.kind==='zapier')return !!c.agent;
    if(a.kind==='chat')return !!c.chat&&(a.app!=='imessage'||!!c.mac);
    return a.kind==='import';
  };
  return ONB_APPS.map(function(app){ return {id:app.id,name:app.name,group:app.group,acts:app.acts.filter(ok)}; })
    .filter(function(app){ return app.acts.length>0; });
}
// the words for one step of an app: { line, btn }. zapierOn: Zapier is already connected
function onbActWords(app,a,zapierOn){
  const n=app.name;
  if(a.kind==='cal'){
    if(a.pick==='google')return {line:'Sign in once and your Google Calendar shows next to your tasks. Romulus can also spot dates in your Gmail.',btn:'Connect Google'};
    if(a.pick==='microsoft')return {line:'Your Outlook calendar next to your tasks.',btn:'Connect Outlook'};
    if(a.pick==='icloud')return {line:'Your Apple Calendar next to your tasks.',btn:'Connect Apple Calendar'};
    if(a.pick==='school')return {line:'Assignment due dates from your school’s calendar show up as to-dos.',btn:'Add my school calendar'};
    return {line:'Your calendar next to your tasks.',btn:'Connect it'};
  }
  if(a.kind==='import'){
    if(a.source==='A plain list')return {line:'Copy your to-dos out of '+n+' and paste them in. Each line becomes a task.',btn:'Bring my tasks over'};
    return {line:'Bring the tasks you have in '+n+' into Romulus. You’ll see how to get them out of '+n+' first.',btn:'Bring my tasks over'};
  }
  if(a.kind==='agent'){
    const ask=a.ask||'what’s in my '+n;
    if(a.app==='zapier')return {line:'Zapier reaches thousands of other apps. Connect it, then try a task like “'+ask+'”. Every change waits for your yes.',btn:'Sign in to Zapier'};
    return {line:'Let the Agent use '+n+'. Then try a task like “'+ask+'”. It asks before it changes anything there.',btn:'Sign in to '+n};
  }
  if(a.kind==='zapier'){
    return zapierOn
      ?{line:'Romulus reaches '+n+' through Zapier, which is connected. Turn '+n+' on at zapier.com and the Agent can use it.',btn:'Open zapier.com'}
      :{line:'Romulus reaches '+n+' through Zapier. Connect Zapier here, then turn '+n+' on at zapier.com.',btn:'Sign in to Zapier'};
  }
  if(a.kind==='chat')return {line:'Message Romulus from '+n+' the way you’d text a friend, and get answers back there. It takes a bot you make yourself: the steps are in Settings.',btn:'Show me the steps'};
  return {line:'',btn:'Set it up'};
}
// a step's key in the saved progress
function onbActKey(app,a){ return app.id+':'+a.kind; }

if(typeof module!=='undefined'&&module.exports){ module.exports={ONB_APPS,onbAvailable,onbActWords,onbActKey}; }
else if(typeof document!=='undefined'&&document.getElementById('onbCard'))(function(){
  const desk=window.desktop||null;
  const caps={
    cal:!!(desk&&desk.calOverview)||!!window.phoneCal,
    agent:!!(desk&&desk.appsConnect&&desk.appsStatus),
    chat:!!(desk&&desk.chatAppsConnect),
    mac:/Macintosh|Mac OS X/.test(navigator.userAgent||'')
  };
  const apps=onbAvailable(caps);
  const byId=function(id){ return apps.find(function(a){ return a.id===id; })||null; };
  const card=$('onbCard'), ret=$('onbReturn');
  let agentApps=null;        // window.desktop.appsStatus(): which Agent apps are connected
  let busy='';               // the step waiting on a sign-in
  let toSettings=false;      // a step opened Settings: bring him back when it closes

  /* ── saved progress: { ids:[app ids], at, done:{key:1}, paused } ── */
  const load=function(){ try{ const s=JSON.parse(localStorage.getItem(ONB_KEY)||'null'); if(s&&Array.isArray(s.ids))return s; }catch(e){} return null; };
  const save=function(s){ try{ if(s)localStorage.setItem(ONB_KEY,JSON.stringify(s)); else localStorage.removeItem(ONB_KEY); }catch(e){} };
  let run=load();
  if(run)run.ids=run.ids.filter(byId);

  const agentOn=function(id){ const a=agentApps&&agentApps.apps.find(function(x){ return x.id===id; }); return !!(a&&a.connected); };
  const agentInfo=function(id){ return (agentApps&&agentApps.apps.find(function(x){ return x.id===id; }))||null; };
  const refreshAgent=function(){
    if(!caps.agent)return Promise.resolve();
    return desk.appsStatus().then(function(s){ agentApps=s; },function(){});
  };
  // a step counts as done once it is: the Agent's apps are checked, the rest once he pressed its button
  const actDone=function(app,a){
    if(a.kind==='agent')return agentOn(a.app);
    return !!(run&&run.done[onbActKey(app,a)]);
  };
  const mark=function(app,a){ if(!run)return; run.done[onbActKey(app,a)]=1; save(run); };

  /* ── picking ── */
  let picked=[];
  function drawPicker(host,onGo){
    host.textContent='';
    const groups=[];
    apps.forEach(function(a){ if(groups.indexOf(a.group)<0)groups.push(a.group); });
    const go=el('button','btn-accent onb-go'); go.type='button';
    const sayGo=function(){
      go.disabled=!picked.length;
      go.textContent=picked.length?'Set up '+(picked.length===1?'this app':'these '+picked.length+' apps'):'Tap the apps you use';
    };
    groups.forEach(function(g){
      host.appendChild(el('div','onb-head',g));
      const row=el('div','onb-tiles'); host.appendChild(row);
      apps.filter(function(a){ return a.group===g; }).forEach(function(a){
        const b=el('button','onb-tile',a.name); b.type='button';
        b.setAttribute('aria-pressed',picked.indexOf(a.id)>=0?'true':'false');
        b.addEventListener('click',function(){
          const i=picked.indexOf(a.id);
          if(i>=0)picked.splice(i,1); else picked.push(a.id);
          b.setAttribute('aria-pressed',i>=0?'false':'true');
          sayGo();
        });
        row.appendChild(b);
      });
    });
    const foot=el('div','onb-foot'); foot.appendChild(go); host.appendChild(foot);
    go.addEventListener('click',function(){
      if(!picked.length)return;
      // in the order they are listed, so calendars come first and chat apps last
      const ids=apps.map(function(a){ return a.id; }).filter(function(id){ return picked.indexOf(id)>=0; });
      run={ids:ids,at:0,done:{}}; save(run);
      if(onGo)onGo();
      showRun();
    });
    sayGo();
  }

  /* ── one app at a time ── */
  function showRun(){
    card.hidden=false;
    refreshAgent().then(drawRun);
    drawRun();
    requestAnimationFrame(function(){ card.scrollIntoView({block:'start',behavior:'smooth'}); });
  }
  function close(){ card.hidden=true; ret.hidden=true; toSettings=false; if(typeof drawSyncNudge==='function')drawSyncNudge(); }
  function goTo(i){ run.at=i; delete run.paused; save(run); busy=''; drawRun(); requestAnimationFrame(function(){ card.scrollIntoView({block:'start',behavior:'smooth'}); }); }

  function drawRun(){
    if(!run||card.hidden)return;
    card.textContent='';
    if(run.at>=run.ids.length){ drawEnd(); return; }
    const app=byId(run.ids[run.at]);
    const top=el('div','onb-progress');
    top.appendChild(el('span','','App '+(run.at+1)+' of '+run.ids.length));
    const dots=el('span','onb-dots');
    run.ids.forEach(function(_id,i){ dots.appendChild(el('i',i<run.at?'past':i===run.at?'now':'')); });
    top.appendChild(dots); card.appendChild(top);
    card.appendChild(el('b','',app.name));
    app.acts.forEach(function(a){ card.appendChild(actRow(app,a)); });
    const foot=el('div','onb-foot');
    const back=el('button','ghost mono','Back'); back.type='button'; back.hidden=run.at===0;
    back.addEventListener('click',function(){ goTo(run.at-1); });
    const allDone=app.acts.every(function(a){ return actDone(app,a); });
    const last=run.at===run.ids.length-1;
    const next=el('button',allDone?'btn-accent':'ghost mono',allDone?(last?'Finish':'Next app'):(last?'Skip and finish':'Skip for now')); next.type='button';
    next.addEventListener('click',function(){ goTo(run.at+1); });
    const later=el('button','home-link onb-later','Finish later'); later.type='button';
    later.addEventListener('click',function(){ run.paused=1; save(run); close(); });
    foot.appendChild(back); foot.appendChild(next); foot.appendChild(later);
    card.appendChild(foot);
  }

  function actRow(app,a){
    const zapOn=agentOn('zapier');
    const w=onbActWords(app,a,zapOn);
    const done=actDone(app,a);
    const row=el('div','onb-act'+(done?' done':''));
    row.appendChild(el('p','',w.line));
    const acts=el('div','onb-act-btns'); row.appendChild(acts);
    const st=el('span','onb-st');
    const say=function(t,bad){ st.textContent=t||''; st.classList.toggle('bad',!!bad); };
    const key=onbActKey(app,a);

    if(a.kind==='agent'){
      const info=agentInfo(a.app);
      if(done){ say('Connected'); }
      else if(info&&info.auth==='token'){
        // no browser sign-in for this one: a token made in the app itself
        const k=el('input','settings-inp'); k.type='password'; k.autocomplete='off'; k.placeholder=info.tokenHint||'Paste a token from '+app.name;
        const b=el('button','btn-accent','Connect'); b.type='button';
        b.addEventListener('click',async function(){
          const v=k.value.trim(); if(!v){ k.focus(); return; }
          b.disabled=true; say('Asking '+app.name+'…');
          let r=null; try{ r=await desk.appsToken(a.app,v); }catch(e){ r={ok:false}; }
          if(r&&r.status)agentApps=r.status;
          if(r&&r.ok){ mark(app,a); drawRun(); } else { b.disabled=false; say('Didn’t connect: '+((r&&r.error)||'try again'),true); }
        });
        acts.appendChild(k); acts.appendChild(b);
      } else {
        const b=el('button','btn-accent',busy===key?'Finish in your browser…':w.btn); b.type='button'; b.disabled=!!busy;
        b.addEventListener('click',function(){ signIn(app,a,a.app,key); });
        acts.appendChild(b);
      }
    }
    else if(a.kind==='zapier'){
      if(zapOn){
        const l=el('a','btn-accent onb-link',w.btn); l.href='https://zapier.com/app/home'; l.target='_blank'; l.rel='noopener';
        l.addEventListener('click',function(){ mark(app,a); setTimeout(drawRun,50); });
        acts.appendChild(l);
        if(done)say('Opened. Turn '+app.name+' on there, and it’s ready');
      } else {
        const b=el('button','btn-accent',busy===key?'Finish in your browser…':w.btn); b.type='button'; b.disabled=!!busy;
        b.addEventListener('click',function(){ signIn(app,a,'zapier',key); });
        acts.appendChild(b);
      }
    }
    else {
      const b=el('button',done?'ghost mono':'btn-accent',done?'Open it again':w.btn); b.type='button';
      b.addEventListener('click',function(){
        mark(app,a);
        if(a.kind==='cal'){ toSettings=true; if(window.openConnect)window.openConnect(a.pick); else openSettingsAt('calGroup','gcalSection'); }
        else if(a.kind==='chat'){ toSettings=true; openSettingsAt('agentGroup','chatAppsSection'); }
        else if(a.kind==='import'&&window.openImport){ window.openImport(a.source); }
        drawRun(); drawReturn();
      });
      acts.appendChild(b);
      if(done)say(a.kind==='import'?'Pick the file below, then come back for the next app':'Opened in Settings');
    }
    acts.appendChild(st);
    return row;
  }

  // the app's own sign-in in the browser; the step ticks itself off when it comes back connected
  async function signIn(app,a,id,key){
    busy=key; drawRun();
    let r=null; try{ r=await desk.appsConnect(id); }catch(e){ r={ok:false,error:'something went wrong'}; }
    busy='';
    if(r&&r.status)agentApps=r.status; else await refreshAgent();
    if(r&&r.ok)mark(app,a);
    drawRun();
    if(!(r&&r.ok)){
      const st=card.querySelectorAll('.onb-st'), i=byId(run.ids[run.at]).acts.indexOf(a);
      if(st[i]){ st[i].textContent='Didn’t connect: '+((r&&r.error)||'try again'); st[i].classList.add('bad'); }
    }
  }

  function drawEnd(){
    const set=[], left=[];
    run.ids.forEach(function(id){
      const app=byId(id);
      (app.acts.some(function(a){ return actDone(app,a); })?set:left).push(app.name);
    });
    card.appendChild(el('b','',set.length?'You’re set up':'Nothing connected yet'));
    if(set.length)card.appendChild(el('p','onb-end','Set up: '+set.join(', ')+'.'));
    if(left.length)card.appendChild(el('p','onb-end','Skipped: '+left.join(', ')+'. You can come back to them from Settings, under Set up my apps.'));
    const foot=el('div','onb-foot');
    const ok=el('button','btn-accent','Done'); ok.type='button';
    ok.addEventListener('click',function(){ save(null); run=null; close(); });
    const more=el('button','ghost mono','Add more apps'); more.type='button';
    more.addEventListener('click',function(){ openPicker(); });
    foot.appendChild(ok); foot.appendChild(more); card.appendChild(foot);
  }

  /* ── back from Settings ── a bar while Settings is open, and the card in view once it closes */
  function drawReturn(){
    const open=document.body.classList.contains('settings-open');
    ret.hidden=!(toSettings&&open&&run&&!card.hidden);
    if(!ret.hidden)$('onbReturnText').textContent='Setting up your apps: '+(run.at+1)+' of '+run.ids.length;
  }
  $('onbReturnBtn').addEventListener('click',function(){ setSettingsOpen(false); });
  new MutationObserver(function(){
    const open=document.body.classList.contains('settings-open');
    if(!open&&toSettings){
      toSettings=false; ret.hidden=true;
      if(typeof switchTab==='function'&&$('listView').hidden)switchTab('list');
      refreshAgent().then(drawRun);
      requestAnimationFrame(function(){ card.scrollIntoView({block:'start',behavior:'smooth'}); });
    }
    drawReturn();
  }).observe(document.body,{attributes:true,attributeFilter:['class']});

  /* ── opening it ── */
  function openPicker(){
    if(typeof setSettingsOpen==='function')setSettingsOpen(false);
    if(typeof switchTab==='function'&&$('listView').hidden)switchTab('list');
    picked=run?run.ids.slice():[];
    card.hidden=false; card.textContent='';
    card.appendChild(el('b','','Which apps do you use?'));
    card.appendChild(el('p','','Tap them, and Romulus walks you through connecting each one.'));
    const host=el('div','onb-pick'); card.appendChild(host);
    drawPicker(host);
    const cancel=el('button','home-link onb-later','Not now'); cancel.type='button';
    cancel.addEventListener('click',function(){ if(run&&run.at<run.ids.length){ drawRun(); } else close(); });
    host.querySelector('.onb-foot').appendChild(cancel);
    requestAnimationFrame(function(){ card.scrollIntoView({block:'start',behavior:'smooth'}); });
  }
  // Settings, Home and the end screen open it: halfway through, it carries on; otherwise it asks again
  window.openAppOnboard=function(){
    if(run&&run.at<run.ids.length){
      if(typeof setSettingsOpen==='function')setSettingsOpen(false);
      if(typeof switchTab==='function'&&$('listView').hidden)switchTab('list');
      delete run.paused; save(run); showRun();
    }
    else openPicker();
  };
  const settingsBtn=$('onbSettingsBtn'); if(settingsBtn)settingsBtn.addEventListener('click',function(){ window.openAppOnboard(); });

  // first launch: the picker is the welcome card's first question
  const welcome=$('welcomeCard'), welcomeHost=$('welcomeApps');
  if(welcome&&!welcome.hidden&&welcomeHost&&!run){
    drawPicker(welcomeHost,function(){ if(typeof markWelcomed==='function')markWelcomed(); });
  } else if(welcomeHost){ welcomeHost.hidden=true; }
  // halfway through when the app last closed: carry on
  if(run&&!run.paused&&run.at<run.ids.length)showRun();
})();
