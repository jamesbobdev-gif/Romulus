/* Triggers: an Agent task that starts when something happens (agent/triggers.js): an email about X arrives,
   a calendar event is N hours away, a web page says Y. The "Starts when" row in the task panel (task-panel.js)
   sets t.trigger; the desktop app looks every few minutes (main/triggers.js) and what fired is queued here
   with t.triggered, the way a repeat's scheduled round is. An armed task shows as "watching".
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const TRIGGER_LABELS={mail:'email',calendar:'calendar',page:'web page',date:'date',price:'price'};
const TRIGGER_HINTS={mail:'e.g. Acmebank statement · a reply from the landlord',calendar:'e.g. dentist · flight to Denver',page:'e.g. the price is under $40 · says In Stock',date:'e.g. has the refund posted?',price:'the item, e.g. AirPods Pro'};
const triggerDay=function(s){ return new Date(s+'T00:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}); };
function triggerText(tr){
  if(!tr||!tr.kind)return '';
  const what=String(tr.what||'');
  if(tr.kind==='mail')return 'when an email arrives: '+what+(tr.by?' (or on '+triggerDay(tr.by)+' if none has)':'');
  if(tr.kind==='calendar')return (tr.before?tr.before+' h before':'at')+' a calendar event: '+what;
  if(tr.kind==='date')return 'on '+(tr.on?triggerDay(tr.on):'a day')+': '+what;
  if(tr.kind==='price')return 'when the price drops'+(tr.below?' to $'+Number(tr.below).toFixed(2)+' or less':'')+' on '+String(tr.url||'').replace(/^https?:\/\/(www\.)?/,'').split('/')[0]+(what?': '+what:'');
  return 'when '+String(tr.url||'').replace(/^https?:\/\/(www\.)?/,'').slice(0,60)+' says: '+what;
}
const triggerArmed=function(t){ return taskWs(t)==='agent'&&!t.done&&!!(t.trigger&&t.trigger.kind)&&['queued','working','needs-you'].indexOf(t.status)===-1; };
let triggerChecked=0; // when the desktop last looked (shown in the panel)
let triggerPrices={}; // task id → {now, low, first, at, currency}: what each price watch last read (main/triggers.js)
// the line under a price watch: "$39.99 now · lowest $37.50 · $44.99 when it started"
function triggerPriceLine(p){
  if(!p||!(p.now>0))return '';
  const m=function(n){ return !p.currency||p.currency==='USD'?'$'+Number(n).toFixed(2):Number(n).toFixed(2)+' '+p.currency; };
  return m(p.now)+' now'+(p.low<p.now?' · lowest '+m(p.low):'')+(p.first!==p.now?' · '+m(p.first)+' when it started':'');
}
// only a computer looks at the pages (main/triggers.js): a phone has no Watch price button
const triggerCanWatch=function(){ return !!(window.desktop&&window.desktop.triggersTick); };
/* "Watch price" on an option card (task-options.js): an Agent task of its own that waits for that product's price to drop,
   then tells him and offers to buy it (the shopping skill). The same task again for the same page: it says so. */
function watchPriceFrom(o,label){
  const url=String((o&&o.url)||'').trim();
  if(!/^https:\/\/\S+\.\S+/i.test(url))return null;
  const have=state.tasks.find(function(t){ return !t.done&&t.trigger&&t.trigger.kind==='price'&&t.trigger.url===url; });
  if(have){ voiceToast('Already watching that price'); return have; }
  const name=String(label||'').replace(/\s+/g,' ').trim().slice(0,120)||'this item';
  const t={id:uid(),title:'Tell me when the price of '+name+' drops',done:false,due:null,dueTime:null,tag:null,ws:'agent',subs:[],googleEventId:null,created:Date.now(),
    status:'done',note:null,reply:null,options:null,trigger:{kind:'price',url:url.slice(0,500),what:name,since:Date.now()},
    notes:'Watching '+url.slice(0,300)+(o.price?' (it was '+String(o.price).slice(0,20)+' when I started).':'.')+' When it drops: say the new price and what it was, and offer to buy it.'};
  state.tasks.push(t);
  agentSay(t,'sys','Starts '+triggerText(t.trigger)+'. The computer looks every 6 hours.');
  touch();
  voiceToast('Watching the price of '+name);
  return t;
}

if(window.desktop&&window.desktop.triggersTick){
  const trTick=async function(){
    if(!state.tasks.some(triggerArmed))return;
    try{
      const r=await window.desktop.triggersTick();
      if(r&&r.checked)triggerChecked=r.checked;
      if(r&&r.prices&&typeof r.prices==='object')triggerPrices=r.prices;
      if(!r||!Array.isArray(r.fired)||!r.fired.length)return;
      let changed=false;
      r.fired.forEach(function(f){
        const t=state.tasks.find(function(x){ return x.id===f.id; });
        if(!t||!triggerArmed(t))return;
        t.triggered={kind:f.kind,what:String(f.what||'').slice(0,300),link:f.link||null,at:Date.now()};
        t.done=false; t.status='queued'; t.repeatDue=true; t.reply=null;
        if(t.trigger.auto)t.trigger=null; // a case's follow-up is used up: the run sets the next one if it still waits
        agentSay(t,'sys','Triggered: '+t.triggered.what);
        voiceToast('Started: '+t.title,true);
        changed=true;
      });
      if(changed)touch();
    }catch(e){}
  };
  // 90 s after start (sync has loaded the lists by then), then every 5 minutes; an unchanged mailbox costs one tiny call
  setTimeout(trTick,90*1000); setInterval(trTick,5*60*1000);
}
