/* Chat apps: message Romulus from Telegram, Discord, Slack, WhatsApp or iMessage (a Mac only), on a computer (Settings → Agent → Chat apps).
   - What he sends there is the same as typing it on Home: it goes through homeSend(), so it becomes a to-do or
     an Agent task by the same rules, joins the Home thread, and the next message carries the conversation on.
     A message that answers a question (a reply to that message in the chat app, or the Agent task from there
     that is waiting on him) goes on that task like a reply typed under it.
   - The Agent's answer to a task he asked for there (t.chat) is sent back to the chat, whichever computer or
     AI ran it. What was already sent is remembered on this device (localStorage), not synced.
   - WhatsApp's messages can't be read from the computer (Meta only delivers to a public web address), so they
     come through the sync server sealed to this computer's key: this page registers the address (wa_register),
     takes the sealed rows every few seconds (wa_take) and hands them to the main process to open.
   The bots' tokens and the listening are in the main process (main/chat-apps.js); this page never sees a token.
   Loads after push.js (pushReplyOnto) and home.js. */
'use strict';

const CHAT_APPS_KEY='chat.apps.v1';
const CHAT_APPS_NAMES={telegram:'Telegram',discord:'Discord',slack:'Slack',whatsapp:'WhatsApp',imessage:'iMessage'};
const CHAT_APPS_FRESH=24*3600*1000; // an answer older than this is not sent (a device that only now linked the chat)

/* ── pure, for tests ── */
// an answer as plain text for a chat app: the lines and links stay, the markdown marks go
function chatAppsPlain(s,max){
  s=String(s||'').replace(/```[a-z]*\n?/gi,'').replace(/!?\[([^\]]*)\]\(([^)\s]+)\)/g,function(_m,label,url){ return label&&label!==url?label+' ('+url+')':url; })
    .replace(/^\s{0,3}#{1,6}\s+/gm,'').replace(/^\s{0,3}>\s?/gm,'').replace(/(\*\*|__|`)/g,'').replace(/^(\s*)[*+]\s+/gm,'$1- ')
    .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  max=max||6000;
  return s.length>max?s.slice(0,max-1).replace(/\s+\S*$/,'')+'…':s;
}
// when a task last had a word said on it, by him or the Agent
function chatAppsLastAt(t){
  return (Array.isArray(t.history)?t.history:[]).reduce(function(m,h){ return h&&h.who!=='sys'&&h.at>m?h.at:m; },t.created||0);
}
// the task whose message he replied to in the chat app, whatever became of it, or null
function chatAppsRepliedTo(tasks,msg,links){
  const id=msg.replyTo!=null&&links&&links.msgs?links.msgs[String(msg.replyTo)]:null;
  return id?(tasks||[]).find(function(x){ return x.id===id; })||null:null;
}
/* the Agent task a message answers, or null (then it is said the way it would be on Home). links: {msgs:{messageId:taskId},
   sent:{taskId:key}}. Only a question that has reached the chat (sent) can be what a plain "yes" is about; and a reply
   to a task that is ticked off is about that one, never about another that happens to be waiting. */
function chatAppsTarget(tasks,msg,links){
  const open=function(t){ return t&&t.ws==='agent'&&!t.done; };
  const replied=chatAppsRepliedTo(tasks,msg,links), sent=(links&&links.sent)||{};
  if(replied)return open(replied)?replied:null;
  const waiting=(tasks||[]).filter(function(t){ return open(t)&&!t.parked&&t.status==='needs-you'&&t.chat&&t.chat.app===msg.app&&sent[t.id]===chatAppsKeyOf(t); });
  waiting.sort(function(a,b){ return chatAppsLastAt(b)-chatAppsLastAt(a); });
  return waiting[0]||null;
}
// which answer this is: the same one is sent once
function chatAppsKeyOf(t){ return t.status+'|'+(t.note||''); }
// the answers that should go to a chat now → [{t, app, key}]. sent: {taskId:key}; linked: {telegram:true, ...}
function chatAppsDue(tasks,sent,linked,now){
  return (tasks||[]).filter(function(t){
    if(!t||t.ws!=='agent'||t.parked||!t.chat||!linked[t.chat.app])return false;
    if(t.status!=='needs-you'&&t.status!=='done')return false;
    if(!String(t.note||'').trim()||now-chatAppsLastAt(t)>CHAT_APPS_FRESH)return false;
    return (sent||{})[t.id]!==chatAppsKeyOf(t);
  }).map(function(t){ return {t:t,app:t.chat.app,key:chatAppsKeyOf(t)}; });
}
// what is sent: the answer, under the task's name when it isn't the one he was just talking about
function chatAppsAnswer(t,withTitle){
  const title=String(t.title||'').replace(/(^|\s)#(legion|research)\b/ig,' ').trim();
  return (withTitle&&title?title+'\n\n':'')+chatAppsPlain(t.note);
}
// the remembered links, kept small: answers for tasks that still exist, the last 200 messages per app
function chatAppsTrim(store,tasks){
  const have={}; (tasks||[]).forEach(function(t){ have[t.id]=1; });
  const out={sent:{},msgs:{},last:Object.assign({},store&&store.last)};
  Object.keys((store&&store.sent)||{}).forEach(function(id){ if(have[id])out.sent[id]=store.sent[id]; });
  Object.keys((store&&store.msgs)||{}).forEach(function(app){
    const m=store.msgs[app]||{}, keys=Object.keys(m).slice(-200); out.msgs[app]={};
    keys.forEach(function(k){ if(have[m[k]])out.msgs[app][k]=m[k]; });
  });
  return out;
}
if(typeof module!=='undefined'&&module.exports)module.exports={chatAppsPlain,chatAppsLastAt,chatAppsRepliedTo,chatAppsTarget,chatAppsKeyOf,chatAppsDue,chatAppsAnswer,chatAppsTrim,CHAT_APPS_FRESH};

/* ── the page (a computer only) ── */
if(typeof document!=='undefined'&&window.desktop&&window.desktop.chatAppsStatus&&document.getElementById('chatAppsSection')){
  const chatApps={status:{},queue:[],busy:false,sending:false,offUntil:{},note:{},wa:{hook:'',ok:false,why:'',url:'',taking:false,off:false}};
  const chatAppsLoad=function(){ try{ const s=JSON.parse(localStorage.getItem(CHAT_APPS_KEY)||'{}'); return {sent:s.sent||{},msgs:s.msgs||{},last:s.last||{}}; }catch(e){ return {sent:{},msgs:{},last:{}}; } };
  const chatAppsSave=function(s){ try{ localStorage.setItem(CHAT_APPS_KEY,JSON.stringify(chatAppsTrim(s,state.tasks))); }catch(e){} };
  const chatAppsLinked=function(){ const s=chatApps.status||{}, o={}; Object.keys(CHAT_APPS_NAMES).forEach(function(a){ o[a]=!!(s[a]&&s[a].linked); }); return o; };
  const chatAppsSay=function(app,text,replyTo,taskId){
    return window.desktop.chatAppsSend(app,text,replyTo||null).then(function(r){
      if(r&&r.ids&&taskId){ const s=chatAppsLoad(); s.msgs[app]=s.msgs[app]||{}; r.ids.forEach(function(id){ s.msgs[app][String(id)]=taskId; }); chatAppsSave(s); }
      return r||{error:'failed'};
    },function(e){ return {error:(e&&e.message)||'failed'}; });
  };

  // one message from the chat, said the way it would be on Home
  const chatAppsSayOnHome=async function(text){
    const inp=$('homeInput'), was=inp.value, focus=document.activeElement;
    for(let i=0;i<20&&homeBusy;i++)await new Promise(function(r){ setTimeout(r,250); }); // he is sending one himself right now
    inp.value=text;
    let entry=null; try{ entry=await homeSend(); }catch(e){}
    inp.value=was; if(focus&&focus!==inp&&focus.focus){ try{ focus.focus(); }catch(e){} }
    return entry;
  };
  const chatAppsTake=async function(msg){
    const app=msg.app, text=String(msg.text||'').trim().slice(0,2000);
    if(!text){ if(msg.other)chatAppsSay(app,'I can only read text here for now. Type it and I’ll take it from there.',msg.mid); return; }
    const store=chatAppsLoad();
    const links={msgs:store.msgs[app]||{},sent:store.sent}, target=chatAppsTarget(state.tasks,msg,links);
    if(target){
      const t=liveTask(target);
      pushReplyOnto(t,text,agentSay); t.chat={app:app};
      delete store.sent[t.id]; store.last[app]=t.id; chatAppsSave(store); touch();
      return;
    }
    if(chatAppsRepliedTo(state.tasks,msg,links)){ chatAppsSay(app,'That one is finished. For something new, send it as a new message instead of a reply.',msg.mid); return; }
    const entry=await chatAppsSayOnHome(text);
    if(!entry){ chatAppsSay(app,'That didn’t go through. Send it again.',msg.mid); return; }
    const t=entry.id?state.tasks.find(function(x){ return x.id===entry.id; }):null;
    if(!t){ chatAppsSay(app,entry.text||'Done.',msg.mid); return; }
    if(taskWs(t)!=='agent'){ // his own to-do: say where it went
      const st=homeStatus(t);
      chatAppsSay(app,(entry.same?'You already had this one. ':'')+'On your list'+(st.chip&&st.chip[1]?', '+st.chip[1]:'')+': '+t.title,msg.mid,null);
      return;
    }
    t.chat={app:app};
    const s2=chatAppsLoad(); delete s2.sent[t.id]; s2.last[app]=t.id; chatAppsSave(s2); touch();
    if(!entry.reply&&!entry.same)chatAppsSay(app,homeAiMissing()?'I have it, but no AI is connected on the computer yet. I’ll answer here once one is.':'On it. I’ll answer here.',msg.mid,t.id);
  };
  const chatAppsPump=async function(){
    if(chatApps.busy)return; chatApps.busy=true;
    try{ while(chatApps.queue.length){ try{ await chatAppsTake(chatApps.queue.shift()); }catch(e){} } }
    finally{ chatApps.busy=false; }
  };

  // the Agent's answers, back to the chat they were asked in
  const chatAppsSendDue=async function(){
    if(chatApps.sending)return;
    const linked=chatAppsLinked(); if(!Object.keys(linked).some(function(a){ return linked[a]; }))return;
    const due=chatAppsDue(state.tasks,chatAppsLoad().sent,linked,Date.now()); if(!due.length)return;
    chatApps.sending=true;
    try{
      for(const d of due){
        if(Date.now()<(chatApps.offUntil[d.app]||0))continue; // that app said no just now; the others still get theirs
        const s=chatAppsLoad();
        const r=await chatAppsSay(d.app,chatAppsAnswer(d.t,s.last[d.app]!==d.t.id),null,d.t.id);
        if(r.error&&!r.gone){ chatApps.offUntil[d.app]=Date.now()+60000; continue; } // no connection, or the service said no: again in a minute (gone: it never will be let through)
        const s2=chatAppsLoad(); s2.sent[d.t.id]=d.key; chatAppsSave(s2);
      }
    }finally{ chatApps.sending=false; }
  };

  /* ── WhatsApp: its messages come through the sync server ── */
  const chatAppsSyncP=function(){
    const c=typeof syncState!=='undefined'&&syncState.cfg, p=c&&(c.personal||c.agent);
    return p&&p.url&&p.key&&p.syncKey&&!syncKeyLocked(p)?p:null;
  };
  const chatAppsAccount=async function(p){ return String(await syncRowKey(p)).replace(/:.*$/,''); };
  // tell the sync server which address is this computer's (again after a new start: it costs one small call)
  const chatAppsWaRegister=async function(){
    const st=(chatApps.status||{}).whatsapp, wa=chatApps.wa; if(!st||!st.hook||wa.hook===st.hook)return;
    const p=chatAppsSyncP();
    if(!p){ wa.ok=false; wa.why='Turn on sync first (Settings, Sync): WhatsApp messages reach this computer through your sync server.'; return; }
    try{
      wa.ok=await syncRpc(p,'wa_register',{p_row_key:await chatAppsAccount(p),p_hook:st.hook,p_verify_hash:st.verifyHash,p_take_hash:st.takeHash,p_pubkey:st.pub})===true;
      wa.why=wa.ok?'':'The sync server didn’t take it. Let a sync finish, then open Settings again.';
      wa.url=p.url.replace(/\/+$/,'')+'/functions/v1/whatsapp?h='+st.hook; if(wa.ok){ wa.hook=st.hook; wa.off=false; }
    }catch(e){ wa.ok=false; wa.why=/HTTP 404/.test(String(e&&e.message))?'This sync server doesn’t have WhatsApp set up yet.':'Couldn’t reach the sync server. It will try again.'; }
  };
  const chatAppsWaTake=async function(){
    const st=(chatApps.status||{}).whatsapp, wa=chatApps.wa, p=chatAppsSyncP();
    if(!st||!p||!wa.ok||wa.off||wa.taking||wa.hook!==st.hook)return;
    wa.taking=true;
    try{
      const rows=await syncRpc(p,'wa_take',{p_hook:st.hook,p_take:st.take});
      if(Array.isArray(rows)&&rows.length)await window.desktop.chatAppsWaOpen(rows);
    }catch(e){ if(/HTTP 404/.test(String(e&&e.message)))wa.off=true; }
    finally{ wa.taking=false; }
  };
  const chatAppsWaForget=async function(){
    const p=chatAppsSyncP(); chatApps.wa.hook=''; chatApps.wa.ok=false;
    if(p){ try{ await syncRpc(p,'wa_unregister',{p_row_key:await chatAppsAccount(p)}); }catch(e){} }
  };
  const chatAppsCopy=function(label,value){
    const b=el('button','home-link',label); b.type='button';
    b.addEventListener('click',function(){ navigator.clipboard.writeText(value).then(function(){ b.textContent='Copied'; setTimeout(function(){ b.textContent=label; },2500); },function(){ b.textContent='Couldn’t copy'; }); });
    return b;
  };

  /* ── Settings ── */
  const box=$('chatAppsSection'), list=$('chatAppsList');
  const chatAppsLink=function(text,url){ const a=el('a',null,text); a.href=url; a.target='_blank'; a.rel='noopener'; return a; };
  const chatAppsHint=function(parts){ const p=el('p','settings-hint'); p.style.margin='0 0 6px'; parts.forEach(function(x){ p.appendChild(typeof x==='string'?document.createTextNode(x):x); }); return p; };
  const chatAppsInput=function(ph,max,w){ const i=el('input','settings-inp mono'); i.type='text'; i.placeholder=ph; i.maxLength=max; i.spellcheck=false; i.autocomplete='off'; i.style.maxWidth=w+'px'; i.style.margin='0'; return i; };
  const chatAppsCall=async function(btn,fn,app){
    btn.disabled=true; chatApps.note[app]=null;
    try{ const r=await fn(); if(r&&r.error)chatApps.note[app]=r; else if(r)chatApps.status=r; }
    catch(e){ chatApps.note[app]={error:'That didn’t work. Try again.'}; }
    chatAppsDraw();
  };
  const chatAppsRow=function(app,st){
    const wrap=el('div','chat-app'); wrap.style.marginTop='10px';
    const head=el('div','settings-row'); head.appendChild(el('strong',null,CHAT_APPS_NAMES[app])); wrap.appendChild(head);
    const note=chatApps.note[app], err=(st&&st.error)||(note&&note.error);
    if(st){
      const who=app==='telegram'?'@'+st.bot:st.bot, wa=chatApps.wa;
      if(app==='imessage')wrap.appendChild(chatAppsHint(['Connected through the Messages app on this Mac, listening to '+st.name+'. Text this Mac’s iMessage address from there (or text yourself) and Romulus answers while this Mac is on.']));
      else if(app==='whatsapp'&&st.linked)wrap.appendChild(chatAppsHint(['Connected through '+who+'. Message that number and Romulus answers there while this computer is on. WhatsApp only lets it answer within 24 hours of your last message.']));
      else if(app==='whatsapp'&&!wa.ok)wrap.appendChild(chatAppsHint([wa.why||'Setting up the address WhatsApp will deliver to…']));
      else if(app==='whatsapp'){
        wrap.appendChild(chatAppsHint(['Last step. In your Meta app, open WhatsApp, Configuration. Under Webhook, paste this address as the Callback URL and this token as the Verify token, press Verify and save, then switch on “messages” in the list under it.']));
        const codes=el('div','settings-row'); codes.appendChild(chatAppsCopy('Copy the address',wa.url)); codes.appendChild(chatAppsCopy('Copy the token',st.verify)); wrap.appendChild(codes);
        wrap.appendChild(chatAppsHint(['Then send '+who+' a message from your own WhatsApp. This connects when the first one arrives.']));
      }
      else if(st.linked)wrap.appendChild(chatAppsHint(['Connected through your bot '+who+(st.name?(app==='slack'?' in ':', linked to ')+st.name:'')+'. Message it and Romulus answers there while this computer is on.']));
      else if(app==='telegram')wrap.appendChild(chatAppsHint(['Now open ',chatAppsLink(who,'https://t.me/'+st.bot),' in Telegram and send it this code: ',el('strong','mono',st.code||'......'),'. Only the chat that sends it is linked.']));
      const row=el('div','settings-row'), off=el('button','ghost mono danger','Disconnect'); off.type='button';
      off.addEventListener('click',function(){ chatAppsCall(off,async function(){ if(app==='whatsapp')await chatAppsWaForget(); return window.desktop.chatAppsDisconnect(app); },app); });
      row.appendChild(off);
      if(app==='whatsapp'&&!st.signed){ // without the app secret, anyone who learned the address could post as him
        wrap.appendChild(chatAppsHint(['One more thing keeps this safe: paste your Meta app’s secret (App settings, Basic, App secret). It stays on this computer, and with it only messages WhatsApp itself signed are taken as yours.']));
        const srow=el('div','settings-row'), sec=chatAppsInput('App secret',64,260), sgo=el('button','ghost mono','Save'); sgo.type='button'; sec.type='password';
        sgo.addEventListener('click',function(){ chatAppsCall(sgo,function(){ return window.desktop.chatAppsConnect('whatsapp',{appSecret:sec.value,secretOnly:true}); },app); });
        srow.appendChild(sec); srow.appendChild(sgo); wrap.appendChild(srow);
      }
      if(app==='whatsapp'&&st.error){ // Meta's first access token lasts a day: a new one goes in here, the address stays
        const tok=chatAppsInput('New access token',600,260), go=el('button','ghost mono','Save'); go.type='button'; tok.type='password';
        go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('whatsapp',{token:tok.value,again:true}); },app); });
        row.insertBefore(go,off); row.insertBefore(tok,go);
      }
      wrap.appendChild(row);
    }else if(app==='telegram'){
      wrap.appendChild(chatAppsHint(['In Telegram, message ',chatAppsLink('@BotFather','https://t.me/BotFather'),', send /newbot, and paste the token it gives you here. The bot is yours alone.']));
      const row=el('div','settings-row'), tok=chatAppsInput('Bot token',100,300), go=el('button','ghost mono','Connect'); go.type='button'; tok.type='password';
      go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('telegram',{token:tok.value}); },app); });
      tok.addEventListener('keydown',function(e){ if(e.key==='Enter')go.click(); });
      row.appendChild(tok); row.appendChild(go); wrap.appendChild(row);
    }else if(app==='imessage'){
      wrap.appendChild(chatAppsHint(['Apple only lets a Mac do this. Romulus reads the Messages app on this Mac and answers through it, so first give it Full Disk Access (System Settings, Privacy & Security). Then type the phone number or email you send iMessages from: only messages from it are read.']));
      const row=el('div','settings-row'), addr=chatAppsInput('Your number or email',254,260), go=el('button','ghost mono','Connect'); go.type='button';
      go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('imessage',{address:addr.value}); },app); });
      addr.addEventListener('keydown',function(e){ if(e.key==='Enter')go.click(); });
      row.appendChild(addr); row.appendChild(go); wrap.appendChild(row);
    }else if(app==='whatsapp'){
      wrap.appendChild(chatAppsHint(['WhatsApp only allows this through Meta’s business tools, so it takes more steps than the others. On ',chatAppsLink('Meta’s developer page','https://developers.facebook.com/apps/'),', make an app, add WhatsApp to it and open API Setup. Add your own number there as a recipient. Then paste the access token and the phone number ID from that page, and type your own WhatsApp number with its country code.']));
      const row=el('div','settings-row'), tok=chatAppsInput('Access token',600,200), pid=chatAppsInput('Phone number ID',20,150), num=chatAppsInput('Your number, e.g. 1 555 123 4567',24,210), go=el('button','ghost mono','Connect'); go.type='button'; tok.type='password'; pid.inputMode='numeric'; num.inputMode='tel';
      go.addEventListener('click',function(){ chatAppsCall(go,async function(){ const r=await window.desktop.chatAppsConnect('whatsapp',{token:tok.value,phoneId:pid.value,number:num.value}); if(r&&!r.error){ chatApps.status=r; await chatAppsWaRegister(); } return r; },app); });
      row.appendChild(tok); row.appendChild(pid); row.appendChild(num); row.appendChild(go); wrap.appendChild(row);
    }else if(app==='slack'){
      const copy=el('button','home-link','Copy the setup text'); copy.type='button';
      copy.addEventListener('click',function(){
        window.desktop.chatAppsSlackManifest().then(function(text){ return navigator.clipboard.writeText(text); }).then(function(){ copy.textContent='Copied'; setTimeout(function(){ copy.textContent='Copy the setup text'; },2500); },function(){ copy.textContent='Couldn’t copy'; });
      });
      wrap.appendChild(chatAppsHint([copy,'. On ',chatAppsLink('Slack’s app page','https://api.slack.com/apps'),', press Create New App, From a manifest, pick your workspace and paste it. Then Install App, and copy the Bot User OAuth Token. Your member ID: in Slack, open your profile, the three dots, Copy member ID.']));
      const row=el('div','settings-row'), tok=chatAppsInput('Bot token (xoxb-...)',120,260), uidIn=chatAppsInput('Your member ID',16,170), go=el('button','ghost mono','Connect'); go.type='button'; tok.type='password';
      go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('slack',{token:tok.value,userId:uidIn.value}); },app); });
      row.appendChild(tok); row.appendChild(uidIn); row.appendChild(go); wrap.appendChild(row);
    }else{
      wrap.appendChild(chatAppsHint(['On ',chatAppsLink('Discord’s developer page','https://discord.com/developers/applications'),', make an application, open Bot, press Reset Token and copy it. Add the bot to a server you are in. Your user ID: in Discord, Settings, Advanced, turn on Developer Mode, then right-click your name and Copy User ID.']));
      const row=el('div','settings-row'), tok=chatAppsInput('Bot token',120,260), uidIn=chatAppsInput('Your user ID',22,170), go=el('button','ghost mono','Connect'); go.type='button'; tok.type='password'; uidIn.inputMode='numeric';
      go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('discord',{token:tok.value,userId:uidIn.value}); },app); });
      row.appendChild(tok); row.appendChild(uidIn); row.appendChild(go); wrap.appendChild(row);
    }
    if(err){ const p=chatAppsHint([err]); p.style.color='var(--late)'; if(note&&note.invite){ p.appendChild(document.createTextNode(' ')); p.appendChild(chatAppsLink('Add the bot to a server',note.invite)); } wrap.appendChild(p); }
    return wrap;
  };
  const chatAppsDraw=function(){
    list.textContent='';
    Object.keys(CHAT_APPS_NAMES).forEach(function(app){
      if(app==='imessage'&&!(chatApps.status||{}).mac)return;
      list.appendChild(chatAppsRow(app,(chatApps.status||{})[app]||null));
    });
    if(chatApps.status&&chatApps.status.mac===false){ const p=chatAppsHint(['iMessage is here too when Romulus runs on a Mac: Apple doesn’t let other computers send it.']); p.style.marginTop='10px'; list.appendChild(p); }
  };
  const chatAppsRefresh=function(){
    return window.desktop.chatAppsStatus().then(function(s){ chatApps.status=s||{}; chatAppsDraw(); return chatAppsWaRegister().then(chatAppsDraw); },function(){});
  };

  box.hidden=false; chatAppsDraw();
  window.desktop.onChatAppsMessage(function(msg){ if(msg&&CHAT_APPS_NAMES[msg.app]){ chatApps.queue.push(msg); chatAppsPump(); } });
  window.desktop.onChatAppsChanged(function(){ chatAppsRefresh(); });
  // listening starts with the first status call: once the lists are loaded, so a message has somewhere to go
  setTimeout(function(){ chatAppsRefresh(); setInterval(chatAppsSendDue,4000); setInterval(chatAppsWaTake,10000); },5000);
  setInterval(function(){ if((chatApps.status||{}).whatsapp&&!chatApps.wa.ok)chatAppsRefresh(); },120000); // sync was off or the server out of reach: try the address again
}
