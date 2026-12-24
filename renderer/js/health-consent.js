/* May an AI he connected read his health numbers? Asked once, in words, before any of them leave his devices for a
   cloud AI (Google Play and Apple both want a clear yes first). One answer covers his weight and Food plan (Agent
   grocery and meal tasks, Kitchen ideas) and, when Home answers is set to "Everything", his daily numbers.
   - No answer, a "no", or an answer that can't be read all mean the same: nothing is sent.
   - The answer {ok, at} is kept on this device and rides in the agent list's ':macros' row beside the weight itself
     (health.js macroRowText), so the computer that runs the Agent has it. The newest answer wins everywhere.
   - agent/grocery.js healthMaySend is the check on the computer; healthAiOk is the one on the page.
   - Changed any time on the Health tab, Food plan (healthAiRow).
   The pure part is above the page code, for the Agent's side and test/health-consent.test.js. */
'use strict';

const HEALTH_AI_ASK={
  title:'Let your AI use your health data?',
  lines:['Romulus can send some of your health data to the AI you connected (Claude, ChatGPT, Gemini or OpenRouter), or to your own model:',
    '- Your weight and Food plan, when it works on groceries or meals, so the amounts fit you.',
    '- Your last eight days of steps, sleep, workouts, heart rate, weight, calories and food, when you ask about them on Home. This one goes to a cloud AI only if you also set Home answers to “Everything: the quickest AI”.',
    'That company handles it under its own privacy policy. If you don’t allow it, no cloud AI gets any of it: groceries and meals aren’t sized to you, and your own model answers health questions on Home. You can change this any time on the Health tab, under Food plan.'],
  yes:'Allow', no:'Don’t allow'};

// a stored answer, or null when there is none (or it isn't one)
function healthAiClean(x){
  return x&&typeof x==='object'&&typeof x.ok==='boolean'&&Number(x.at)>0?{ok:x.ok,at:Number(x.at)}:null;
}
// the newer of two answers; at the same moment the "no" wins
function healthAiNewer(a,b){
  a=healthAiClean(a); b=healthAiClean(b);
  if(!a||!b)return a||b;
  return a.at===b.at?(a.ok?b:a):a.at>b.at?a:b;
}
function healthAiYes(x){ const a=healthAiClean(x); return !!(a&&a.ok); }

if(typeof module!=='undefined'&&module.exports){
  module.exports={healthAiClean:healthAiClean,healthAiNewer:healthAiNewer,healthAiYes:healthAiYes,HEALTH_AI_ASK:HEALTH_AI_ASK};
}

/* ── the page: this device's copy of the answer, the question, and the switch on the Health tab ── */
const HEALTH_AI_KEY='health.ai.v1';
let healthAiChanged=null; // health-view.js: sync the new answer and redraw
function healthAiNow(){ try{ return healthAiClean(JSON.parse(localStorage.getItem(HEALTH_AI_KEY)||'null')); }catch(e){ return null; } }
function healthAiOk(){ return healthAiYes(healthAiNow()); }
// another device's answer, taken when it is the newer one → what holds now
function healthAiTake(x){
  const a=healthAiNewer(healthAiNow(),x);
  if(a)localStorage.setItem(HEALTH_AI_KEY,JSON.stringify(a));
  return a;
}
function healthAiSet(ok){
  localStorage.setItem(HEALTH_AI_KEY,JSON.stringify({ok:!!ok,at:Date.now()}));
  if(healthAiChanged)healthAiChanged();
}
/* the question → true, false, or null when he closed it without answering (nothing is sent, and it is asked again
   the next time Romulus opens) */
let healthAiAsking=null;
function healthAiAsk(){
  if(healthAiAsking)return healthAiAsking;
  healthAiAsking=new Promise(function(done){
    const back=el('div','day-pop-backdrop'), card=el('div','day-pop health-ai-pop'), was=document.activeElement;
    back.id='healthAiPop';
    card.setAttribute('role','dialog'); card.setAttribute('aria-modal','true'); card.setAttribute('aria-labelledby','healthAiTitle'); card.tabIndex=-1;
    const h=el('h3',null,HEALTH_AI_ASK.title); h.id='healthAiTitle'; card.appendChild(h);
    let ul=null;
    HEALTH_AI_ASK.lines.forEach(function(s){
      if(!/^- /.test(s)){ ul=null; card.appendChild(el('p',null,s)); return; }
      if(!ul){ ul=el('ul'); card.appendChild(ul); }
      ul.appendChild(el('li',null,s.slice(2)));
    });
    const close=function(answer){
      document.removeEventListener('keydown',key,true); back.remove(); healthAiAsking=null;
      if(was&&was.focus)was.focus();
      if(answer!==null)healthAiSet(answer);
      done(answer);
    };
    const key=function(e){ if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(null); } };
    const row=el('div','health-ai-btns');
    [[HEALTH_AI_ASK.no,false],[HEALTH_AI_ASK.yes,true]].forEach(function(x){ // the same look for both: neither is the default
      const b=el('button','ghost mono',x[0]); b.type='button';
      b.addEventListener('click',function(){ close(x[1]); }); row.appendChild(b);
    });
    card.appendChild(row); back.appendChild(card);
    back.addEventListener('click',function(e){ if(e.target===back)close(null); });
    document.addEventListener('keydown',key,true);
    document.body.appendChild(back); card.focus();
  });
  return healthAiAsking;
}
// asked by itself: only while he has not answered, once each time Romulus is open, never over another box
let healthAiOffered=false;
function healthAiOffer(){
  if(healthAiOffered||healthAiNow())return;
  if(document.querySelector('[aria-modal="true"]')){ setTimeout(healthAiOffer,5000); return; }
  healthAiOffered=true; healthAiAsk();
}
// Health tab, Food plan: the answer, and changing it. Turning it on shows the whole question again
function healthAiRow(){
  const wrap=el('div','health-ai-row'), lab=el('label','health-ai-lab'), box=document.createElement('input');
  box.type='checkbox'; box.id='healthAiOn'; box.checked=healthAiOk();
  lab.appendChild(box); lab.appendChild(el('span',null,'Let my AI use my health data'));
  box.addEventListener('change',async function(){
    if(!box.checked){ healthAiSet(false); return; }
    box.checked=(await healthAiAsk())===true;
  });
  wrap.appendChild(lab);
  wrap.appendChild(el('p','settings-hint',healthAiOk()
    ?'Your weight and Food plan go to the AI you connected when it works on groceries or meals, and your daily numbers when you ask on Home with Home answers set to “Everything”. Turn this off to stop.'
    :'Off: no cloud AI gets your weight, your Food plan or your daily numbers.'));
  return wrap;
}
