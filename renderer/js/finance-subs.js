/* Finance tab, the Subscriptions card: price rises, new ones and everything that charges each month
   (finance-insights.js subscriptionCheck), the discounts he could get told once, and cancelling one through
   an Agent task.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* Subscriptions (finance-insights.js subscriptionCheck): price rises first, then ones that just started (a free
   trial turning paid looks like that), then everything that charges each month and since when */
function finSubsCard(s,cur,deals){
  const box=el('div','fin-card fin-chart');
  box.appendChild(el('h3',null,'Subscriptions'));
  (deals||[]).forEach(function(x){
    const p=el('p','fin-deal',finDealText(x,cur)+' ');
    const a=el('a','fin-cancel-link','Sign up ↗'); a.href=x.url; a.target='_blank'; a.rel='noopener';
    a.title='Opens '+new URL(x.url).hostname.replace(/^www\./,'')+'. You’ll be asked to prove it there';
    p.appendChild(a); box.appendChild(p);
  });
  const since=function(ms){ return new Date(ms).toLocaleDateString(undefined,{month:'short',year:'numeric'}); };
  const alert=function(text,name){ const p=el('p','fin-alert',text+' '); p.appendChild(finCancelLink(name)); box.appendChild(p); };
  (s.trials||[]).forEach(function(x){
    alert(x.name+' charged '+finMoney(x.first,cur)+' on '+finDate(x.firstWhen/1000)+', then '+finMoney(x.then,cur)+' on '+finDate(x.thenWhen/1000)+
      '. That looks like a trial that turned into a subscription, and it usually repeats every month. If you didn’t mean to sign up, cancel it, and ask your card about disputing the charge.',x.name);
  });
  s.raised.forEach(function(x){
    alert('▲ '+x.name+' went from '+finMoney(x.from,cur)+' to '+finMoney(x.to,cur)+' ('+finDate(x.when/1000)+').',x.name);
  });
  s.fresh.forEach(function(x){
    alert('New: '+x.name+' started charging '+finMoney(x.amount,cur)+' on '+finDate(x.when/1000)+'. If it was a free trial, it’s paid now.',x.name);
  });
  if(!s.subs.length)box.appendChild(el('p','fin-note','No subscriptions yet.'));
  else box.appendChild(el('p','fin-note','About '+finMoney(s.total,cur)+' a month across '+s.subs.length+(s.subs.length===1?' subscription.':' subscriptions.')+' Hover one to see how long it’s been charging.'));
  s.subs.forEach(function(x){
    const r=el('div','fin-acct');
    r.title=x.name+': charging since '+since(x.since)+', last on '+finDate(x.last/1000);
    const who=el('span','fin-desc'); who.appendChild(el('span',null,x.name)); who.appendChild(el('span','fin-sub','since '+since(x.since)+(x.months>=12?' · over a year':'')));
    r.appendChild(who);
    r.appendChild(el('span','fin-amt',finMoney(x.monthly,cur)+'/mo'));
    r.appendChild(finCancelLink(x.name,true));
    r.appendChild(finCancelButton(x.name));
    box.appendChild(r);
  });
  const flags=s.raised.length+s.fresh.length+(s.trials||[]).length+(deals||[]).length;
  return finFoldable(box,'subs','Subscriptions',(flags?flags+(flags===1?' to look at · ':' to look at · '):'')+finMoney(s.total,cur)+'/mo');
}
/* who he is, for discounts (finance-insights.js discountCheck), from what's already on this device: a student
   when he paid tuition this year, uses the School list, or his notes about himself (Settings, synced ':prefs')
   say so; EBT when Finance → EBT is on. Nothing here leaves the device */
let finPrefsStudent=null; // from his notes, read once per start
function finWho(txs){
  if(finPrefsStudent===null){
    finPrefsStudent=false;
    const p=typeof prefsProfile==='function'?prefsProfile():null;
    if(p&&typeof syncPullRow==='function')syncPullRow(p).then(function(r){
      if(/\b(i am|i'm|im) (a )?(college |university |grad |full[- ]time |part[- ]time )?student\b|\b(at|go to|attend|enrolled (at|in)) (a |the )?(community )?(college|university)\b|\bstudent at\b/i.test(String(r&&r.doc&&r.doc.text||''))){
        finPrefsStudent=true; if(typeof renderFinance==='function')renderFinance();
      }
    }).catch(function(){});
  }
  const school=state.tasks.some(function(t){ return taskWs(t)==='school'&&Date.now()-(t.created||0)<200*86400000; });
  return {student:paysTuition(txs)||school||finPrefsStudent,ebt:typeof ebtOn==='function'&&ebtOn()};
}
function finDealText(x,cur){
  const as=x.who==='ebt'?'Since you use EBT, ':'As a student, ';
  return as+'you may qualify for '+x.program+(x.price!=null?' at about '+finMoney(x.price,cur)+' a month':'')+'. You paid '+x.name+' '+finMoney(x.pays,cur)+
    ' last time'+(x.saveYear?', so that’s about '+finMoney(x.saveYear,cur)+' a year back.':'.');
}
/* each discount told once on this device ('fin.dealsTold'): a notification (the phone's, or the computer's
   plus a toast). The first time Finance is drawn counts too: that's right after he connects his bank */
function finTellDeals(deals,cur){
  if(!deals||!deals.length)return;
  let told={}; try{ told=JSON.parse(localStorage.getItem('fin.dealsTold')||'{}')||{}; }catch(e){}
  const fresh=deals.filter(function(x){ return !told[x.id]; });
  if(!fresh.length)return;
  fresh.forEach(function(x){ told[x.id]=Date.now(); });
  try{ localStorage.setItem('fin.dealsTold',JSON.stringify(told)); }catch(e){}
  const x=fresh[0];
  const title=fresh.length>1?fresh.length+' discounts you may qualify for':(x.who==='ebt'?'EBT discount: ':'Student discount: ')+x.program.replace(/ \(.*\)$/,'');
  const body=fresh.length>1?fresh.map(function(y){ return y.program.replace(/ \(.*\)$/,''); }).join(', ')+'. Open Finance → Subscriptions to sign up.'
    :finDealText(x,cur)+' Open Finance → Subscriptions to sign up.';
  const call=typeof ebtPhoneNotes==='function'?ebtPhoneNotes():null;
  if(call)call('requestPermissions').then(function(){ return call('schedule',{notifications:[{id:ebtNoteId('deal|'+x.id),title:title,body:body,schedule:{at:new Date(Date.now()+3000)}}]}); });
  else{
    try{ if(window.Notification&&Notification.permission!=='denied')new Notification(title,{body:body,silent:false}); }catch(e){}
    if(typeof voiceToast==='function')voiceToast(title);
  }
}
/* a link to where it's cancelled (finance-insights.js cancelPage): the company's own page, or a web search for
   its cancel steps. It opens in his browser; only the name is in the link */
function finCancelLink(name,short){
  const p=cancelPage(name), a=el('a','fin-cancel-link',short?'site ↗':p.known?'Cancel page ↗':'How to cancel ↗');
  a.href=p.url; a.target='_blank'; a.rel='noopener';
  a.title=p.known?'Open '+new URL(p.url).hostname.replace(/^www\./,'')+' to cancel or change '+cancelName(name):'Search the web for how to cancel '+cancelName(name);
  return a;
}
/* cancel, on a subscription or a monthly bill: an Agent task of its own (agent/skills/life-admin.md finds the cancel
   steps, fills the form and stops before the last click). Only the company's name leaves Finance: no amounts, no accounts */
function finCancelTask(name){ return state.tasks.find(function(t){ return t.cancelFor===name&&!t.done; }); }
// the last cancel task for it that finished: the Agent reported done, or he checked it off
function finCancelledTask(name){
  return state.tasks.filter(function(t){ return t.cancelFor===name&&(t.done||t.status==='done'); }).sort(function(a,b){ return (b.updatedAt||0)-(a.updatedAt||0); })[0];
}
/* the button on a row: cancel → cancelling (on the Agent tab) → cancelled, with the day and the Agent's last note on hover.
   A cancelled one still charging can be handed over again; that asks first */
function finCancelButton(name){
  const open=finCancelTask(name), was=open?null:finCancelledTask(name);
  const cb=el('button','ghost mono',open?'cancelling':was?'cancelled':'cancel');
  const day=was?finDate((was.updatedAt||was.created)/1000):'';
  const last=was?(was.history||[]).filter(function(h){ return h.who==='claude'; }).slice(-1)[0]:null;
  const note=was?String((last&&last.text)||was.note||'').replace(/\s+/g,' ').slice(0,200):'';
  cb.title=open?'On your Agent tab':was?'Cancelled '+day+(note?': '+note:''):'Have the Agent cancel '+name;
  cb.addEventListener('click',function(){
    if(finCancelSub(name,was?'This was cancelled on '+day+'. If it is still charging, the Agent can try again.':null)){ cb.textContent='cancelling'; cb.title='On your Agent tab'; }
  });
  return cb;
}
function finCancelSub(name,lead){
  if(finCancelTask(name)){ voiceToast('Already on your Agent tab'); return false; }
  if(!confirm((lead?lead+'\n\n':'')+'Cancel '+name+'?\n\nThe Agent gets only the name "'+name+'" (no amounts or accounts from Finance), finds how to cancel it and gets it ready.\n\nIt stops before the final cancel click, and never takes a retention offer for you.'))return false;
  const nt={id:uid(),title:'Cancel my '+name+' subscription',done:false,due:null,dueTime:null,tag:null,ws:'agent',subs:[],googleEventId:null,
    created:Date.now(),status:'queued',note:null,reply:null,options:null,history:[],cancelFor:name,
    notes:'He wants to stop paying for '+name+'. Find the company’s own cancel steps, get the cancellation ready and stop before the final confirm. If they offer a discount or pause to stay, list it as a choice.'};
  agentSay(nt,'sys','Cancelling '+name+': the Agent finds the steps and stops before the last click.');
  state.tasks.push(nt);
  buzz('send'); touch();
  voiceToast('Cancel task added on your Agent tab');
  return true;
}
