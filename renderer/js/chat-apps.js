/* Chat apps: message Romulus from Telegram or Discord, on a computer (Settings → Agent → Chat apps).
   - What he sends there is the same as typing it on Home: it goes through homeSend(), so it becomes a to-do or
     an Agent task by the same rules, joins the Home thread, and the next message carries the conversation on.
     A message that answers a question (a reply to that message in the chat app, or the Agent task from there
     that is waiting on him) goes on that task like a reply typed under it.
   - The Agent's answer to a task he asked for there (t.chat) is sent back to the chat, whichever computer or
     AI ran it. What was already sent is remembered on this device (localStorage), not synced.
   The bots' tokens and the listening are in the main process (main/chat-apps.js); this page never sees a token.
   Loads after push.js (pushReplyOnto) and home.js. */
'use strict';

const CHAT_APPS_KEY='chat.apps.v1';
const CHAT_APPS_NAMES={telegram:'Telegram',discord:'Discord'};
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
// the Agent task a message answers, or null (then it is said the way it would be on Home). links: {msgs:{messageId:taskId}}
function chatAppsTarget(tasks,msg,links){
  const open=function(t){ return t&&t.ws==='agent'&&!t.done; };
  const byMsg=msg.replyTo!=null&&links&&links.msgs?links.msgs[String(msg.replyTo)]:null;
  if(byMsg){ const t=(tasks||[]).find(function(x){ return x.id===byMsg; }); if(open(t))return t; }
  const waiting=(tasks||[]).filter(function(t){ return open(t)&&!t.parked&&t.status==='needs-you'&&t.chat&&t.chat.app===msg.app; });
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
if(typeof module!=='undefined'&&module.exports)module.exports={chatAppsPlain,chatAppsLastAt,chatAppsTarget,chatAppsKeyOf,chatAppsDue,chatAppsAnswer,chatAppsTrim,CHAT_APPS_FRESH};

/* ── the page (a computer only) ── */
if(typeof document!=='undefined'&&window.desktop&&window.desktop.chatAppsStatus&&document.getElementById('chatAppsSection')){
  const chatApps={status:{},queue:[],busy:false,sending:false,offUntil:0,note:{}};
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
    const target=chatAppsTarget(state.tasks,msg,{msgs:store.msgs[app]||{}});
    if(target){
      const t=liveTask(target);
      pushReplyOnto(t,text,agentSay); t.chat={app:app};
      delete store.sent[t.id]; store.last[app]=t.id; chatAppsSave(store); touch();
      return;
    }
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
    if(chatApps.sending||Date.now()<chatApps.offUntil)return;
    const linked=chatAppsLinked(); if(!Object.keys(linked).some(function(a){ return linked[a]; }))return;
    const due=chatAppsDue(state.tasks,chatAppsLoad().sent,linked,Date.now()); if(!due.length)return;
    chatApps.sending=true;
    try{
      for(const d of due){
        const s=chatAppsLoad();
        const r=await chatAppsSay(d.app,chatAppsAnswer(d.t,s.last[d.app]!==d.t.id),null,d.t.id);
        if(r.error){ chatApps.offUntil=Date.now()+60000; break; } // no connection, or the service said no: again in a minute
        const s2=chatAppsLoad(); s2.sent[d.t.id]=d.key; chatAppsSave(s2);
      }
    }finally{ chatApps.sending=false; }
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
      const who=app==='telegram'?'@'+st.bot:st.bot;
      if(st.linked)wrap.appendChild(chatAppsHint(['Connected through your bot '+who+(st.name?', linked to '+st.name:'')+'. Message it and Romulus answers there while this computer is on.']));
      else if(app==='telegram')wrap.appendChild(chatAppsHint(['Now open ',chatAppsLink(who,'https://t.me/'+st.bot),' in Telegram and send it this code: ',el('strong','mono',st.code||'......'),'. Only the chat that sends it is linked.']));
      const row=el('div','settings-row'), off=el('button','ghost mono danger','Disconnect'); off.type='button';
      off.addEventListener('click',function(){ chatAppsCall(off,function(){ return window.desktop.chatAppsDisconnect(app); },app); });
      row.appendChild(off); wrap.appendChild(row);
    }else if(app==='telegram'){
      wrap.appendChild(chatAppsHint(['In Telegram, message ',chatAppsLink('@BotFather','https://t.me/BotFather'),', send /newbot, and paste the token it gives you here. The bot is yours alone.']));
      const row=el('div','settings-row'), tok=chatAppsInput('Bot token',100,300), go=el('button','ghost mono','Connect'); go.type='button'; tok.type='password';
      go.addEventListener('click',function(){ chatAppsCall(go,function(){ return window.desktop.chatAppsConnect('telegram',{token:tok.value}); },app); });
      tok.addEventListener('keydown',function(e){ if(e.key==='Enter')go.click(); });
      row.appendChild(tok); row.appendChild(go); wrap.appendChild(row);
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
    Object.keys(CHAT_APPS_NAMES).forEach(function(app){ list.appendChild(chatAppsRow(app,(chatApps.status||{})[app]||null)); });
  };
  const chatAppsRefresh=function(){
    return window.desktop.chatAppsStatus().then(function(s){ chatApps.status=s||{}; chatAppsDraw(); },function(){});
  };

  box.hidden=false; chatAppsDraw();
  window.desktop.onChatAppsMessage(function(msg){ if(msg&&CHAT_APPS_NAMES[msg.app]){ chatApps.queue.push(msg); chatAppsPump(); } });
  window.desktop.onChatAppsChanged(function(){ chatAppsRefresh(); });
  // listening starts with the first status call: once the lists are loaded, so a message has somewhere to go
  setTimeout(function(){ chatAppsRefresh(); setInterval(chatAppsSendDue,4000); },5000);
}
