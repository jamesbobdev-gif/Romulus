/* The Health tab itself (moved out of health.js, which keeps the goals, the phone's reads, sync and the Food plan's
   pure parts): an Ask box (a question about his numbers, answered by Home's quick answer), today's numbers, the
   week in plain words, goals, training, where the numbers come from, the last 7 days, workouts, trends and the
   Food plan form.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists
   them; this one comes right after health.js. */
'use strict';

/* ── the Ask box at the top of the tab (pure, for tests) ── */
// his question as Home is handed it. Home answers at once, from the health numbers and on his own model, only a
// question with a health word and a "my" or an "I" in it (home.js homeQuick, home-sources.js); one asked here that
// has neither gets "(my health)" before its last mark, so it is not mistaken for a plain question or a to-do.
// topicsOf: home-sources.js homeSrcTopics
function healthAskWords(q,topicsOf){
  const s=String(q||'').replace(/\s+/g,' ').trim(); if(!s)return '';
  const health=typeof topicsOf==='function'&&topicsOf(s).indexOf('health')>=0;
  if(health&&/\b(?:my|i|i'm|im|me)\b/i.test(s))return s;
  return s.replace(/\s*([?.!]*)$/,function(m,p){ return ' (my health)'+(p||'?'); });
}
// the questions offered under the box: the ones his numbers can answer, the Food plan's when he has one
function healthAskIdeas(days,today,plan){
  const has=function(f){ return Object.keys(days||{}).some(function(d){ return d<=today&&days[d][f]!=null; }); };
  const out=[];
  if(has('sleepMin'))out.push('How did I sleep this week?');
  if(has('steps'))out.push('How many steps did I average this week?');
  if(has('workouts')||has('exerciseMin'))out.push('Am I working out more than last week?');
  if(has('restHr'))out.push('How is my resting heart rate trending?');
  if(has('weightKg'))out.push('How has my weight changed this month?');
  if(plan&&plan.protein)out.push('Am I getting enough protein for my plan?');
  if(!out.length)out.push('How did I sleep this week?','How active was I this week?');
  return out.slice(0,4);
}
// the apps and devices behind the last n days' numbers and workouts, the busiest first: ['Garmin Connect', 'Oura']
function healthSources(days,today,n){
  const count={}, add=function(name){ const s=String(name||'').trim(); if(s)count[s]=(count[s]||0)+1; };
  for(let i=0;i<(n||14);i++){
    const d=days&&days[healthYmdAdd(today,-i)]; if(!d)continue;
    healthFromAll(d).forEach(add);
    (d.workouts||[]).forEach(function(w){ add(w.from); });
  }
  return Object.keys(count).sort(function(a,b){ return count[b]-count[a]||a.localeCompare(b); });
}
if(typeof module!=='undefined'&&module.exports)module.exports={healthAskWords:healthAskWords,healthAskIdeas:healthAskIdeas,healthSources:healthSources};

/* the Health tab: today's numbers and the goals (from the phone's totals, synced to a computer), and the Food plan */
let healthUi=null, healthSetPlan=null; // healthSetPlan: an Agent answer's `macros` → the Food plan (agent-results.js)
let healthPlan=null; // healthPlan() → the Food plan as this device has it, or null (kitchen.js sizes meal ideas to it)
function renderHealth(){ if(healthUi)healthUi.draw(); }

if(typeof window!=='undefined'&&typeof document!=='undefined'&&document.getElementById('healthView')){
  const view=$('healthView');
  const MACRO_KEY='health.macros.v1'; // this device's copy of the plan
  let plan=null, planSync={loadedAt:undefined,pulled:false,msg:''}, planEdit=false, msg='';
  try{ plan=macroPlanClean(JSON.parse(localStorage.getItem(MACRO_KEY)||'null')); }catch(e){ plan=null; }
  const macrosProfile=function(){ // the agent list's ':macros' row: the Agent's computer reads it before a grocery run
    const a=typeof syncState!=='undefined'&&syncState.cfg&&syncState.cfg.agent;
    return typeof validProfile==='function'&&validProfile(a)?{url:a.url,key:a.key,syncKey:a.syncKey+':macros',v2:a.v2}:null;
  };
  const CLEARED_KEY='health.macros.cleared'; // when Stop was pressed, here or on another device (0: there is a plan, or never was one)
  let clearedAt=0; try{ clearedAt=plan?0:Number(localStorage.getItem(CLEARED_KEY))||0; }catch(e){ /* no storage here: as if never stopped */ }
  const keepLocal=function(){ try{ if(plan){ clearedAt=0; localStorage.setItem(MACRO_KEY,JSON.stringify(plan)); }else localStorage.removeItem(MACRO_KEY); localStorage.setItem(CLEARED_KEY,String(clearedAt)); }catch(e){ /* kept until the app closes */ } };
  // the plan Stop dropped, kept on this device so Undo can bring it back
  const STOPPED_KEY='health.macros.stopped';
  const stoppedGet=function(){ try{ return macroPlanClean(JSON.parse(localStorage.getItem(STOPPED_KEY)||'null')); }catch(e){ return null; } };
  const stoppedKeep=function(p){ try{ if(p)localStorage.setItem(STOPPED_KEY,JSON.stringify(p)); else localStorage.removeItem(STOPPED_KEY); }catch(e){} };
  // what the synced row holds, taken here where it is newer: the plan (or its stop), his weight, his answer about AIs
  const takeRow=function(r){
    let raw=null; try{ raw=JSON.parse(r.doc&&r.doc.text||'null'); }catch(e){ /* not a row this can read: what is here stands */ }
    const now=macroPlanNewer({plan:plan,clearedAt:clearedAt},{plan:macroPlanClean(raw),clearedAt:r.doc&&r.doc.clearedAt||0});
    if(now.plan!==plan||now.clearedAt!==clearedAt){ plan=now.plan; clearedAt=now.clearedAt; keepLocal(); }
    const mine=healthWeight(), w=weightNewer(mine,raw&&raw.weight);
    if(w&&(!mine||w.at>mine.at))healthWeightKeep(w);
    return {raw:raw,w:w,ai:healthAiTake(raw&&raw.ai)};
  };
  // the synced copy: another device's newer plan wins over this device's
  const pullPlan=async function(){
    const p=macrosProfile(); if(!p)return true;
    try{
      const r=await syncPullRow(p); planSync.loadedAt=r.updatedAt; planSync.pulled=true;
      const got=takeRow(r), raw=got.raw, w=got.w, ai=got.ai, rai=healthAiClean(raw&&raw.ai);
      // his weight or his answer about AIs (health-consent.js) is newer here than in the row: push it back
      if((w&&!(raw&&weightClean(raw.weight)&&weightClean(raw.weight).at>=w.at))||(ai&&!(rai&&rai.at>=ai.at)))setTimeout(function(){ pushPlan(); },0);
      planSync.msg='';
      return true;
    }catch(e){ planSync.msg='not synced yet ('+e.message+')'; return false; }
  };
  const pushPlan=async function(){
    const p=macrosProfile();
    if(!p){ planSync.msg='kept on this device: turn sync on so the Agent’s computer sees it'; return; }
    try{
      for(let i=0;i<3;i++){
        if(!planSync.pulled||i){
          const r=await syncPullRow(p); planSync.loadedAt=r.updatedAt; planSync.pulled=true;
          takeRow(r); // changed on another device meanwhile: the newer of each goes back up, never this older one
        }
        const text=macroRowText(plan,healthWeight(),healthAiNow());
        const doc=clearedAt?{v:1,text:text,clearedAt:clearedAt}:{v:1,text:text};
        if(await syncPushCas(p,doc,planSync.loadedAt)){ planSync.msg='saved'; break; } // false: changed elsewhere meanwhile, read again
        // no row, and the server won't make one: it doesn't know ':macros' yet (supabase/migrations/20261117_sync_macros_key.sql)
        if(!planSync.loadedAt&&!(await syncPullRow(p)).updatedAt){ planSync.msg='saved here only: the sync server needs one update before the Agent’s computer can see it (paste supabase/migrations/20261117_sync_macros_key.sql into its SQL Editor and press Run)'; break; }
        if(i===2)planSync.msg='couldn’t save: it kept changing elsewhere';
      }
    }catch(e){ planSync.msg='saved here; not synced yet ('+e.message+')'; }
  };
  // ask whether an AI may have them (health-consent.js), once there is something it could be given
  const offerAi=function(){
    const all=typeof window.homeSrcModeNow==='function'&&window.homeSrcModeNow()==='cloud'&&Object.keys(state.health.days).length>0;
    if(plan||healthWeight()||all)healthAiOffer();
  };
  healthAiChanged=function(){ pushPlan().then(function(){ if(state.activeTab==='health'&&!planEdit)draw(); }); if(state.activeTab==='health'&&!planEdit)draw(); };
  const today=function(){ return healthYmd(new Date()); };
  const fmt=function(kind,v){ return typeof v!=='number'?'–':kind==='steps'?v.toLocaleString('en-US'):healthFmtMin(v); };
  // the top: this week's exercise as a ring, and today's steps, exercise and last night's sleep as three pills
  const NS='http://www.w3.org/2000/svg';
  const svg=function(tag,attrs,parent){ const n=document.createElementNS(NS,tag); Object.keys(attrs).forEach(function(k){ n.setAttribute(k,attrs[k]); }); if(parent)parent.appendChild(n); return n; };
  const ring=function(week,todayMin,target){
    const pct=healthPct(week,target), card=el('div','health-tile health-ring-card');
    card.appendChild(el('div','health-tile-k','This week'));
    const box=el('div','health-ring');
    box.setAttribute('role','img'); box.setAttribute('aria-label','Exercise this week: '+week+' of '+target+' minutes, '+pct+' percent');
    const s=svg('svg',{viewBox:'0 0 120 120'},box), R=52, C=2*Math.PI*R;
    svg('circle',{cx:60,cy:60,r:R,class:'health-ring-track'},s);
    if(week>0)svg('circle',{cx:60,cy:60,r:R,class:'health-ring-arc','stroke-dasharray':(Math.min(1,week/(target||1))*C)+' '+C,transform:'rotate(-90 60 60)'},s);
    const mid=el('div','health-ring-mid');
    mid.appendChild(el('div','health-tile-v',pct+'%'));
    mid.appendChild(el('div','health-tile-s',week+' of '+target+' min'));
    box.appendChild(mid);
    card.appendChild(box);
    card.appendChild(el('div','health-tile-s health-ring-today',todayMin?'+'+todayMin+' min today':'Exercise since Monday'));
    return card;
  };
  const pill=function(kind,label,value,sub,pct){
    const c=el('div','health-tile health-pill');
    const head=el('div','health-pill-head');
    head.appendChild(el('div','health-tile-k',label));
    if(sub)head.appendChild(el('div','health-tile-s',sub));
    c.appendChild(head);
    c.appendChild(el('div','health-tile-v',value));
    if(pct!==null){ const bar=el('div','health-bar'), fill=el('div','health-fill'); fill.style.width=pct+'%'; bar.appendChild(fill); c.appendChild(bar); }
    return c;
  };
  // the date words for a day the phone sent: "Nov 19"
  const hDay=function(d){ return new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'}); };
  const drawTop=function(t,day){
    const tk=today(), w=healthWeek(state.health.days,Date.now());
    // an earlier day's numbers (today's haven't come from the phone yet) say which day they're from
    const old=day&&day!==tk, on=old?', '+hDay(day):'';
    // a week's aim: 7 of his daily exercise goal, or the usual 150 minutes
    const exDaily=healthTarget(state.tasks,'exercise',tk,0,taskWs), exGoal=exDaily||30;
    const stepGoal=healthTarget(state.tasks,'steps',tk,10000,taskWs), sleepGoal=healthTarget(state.tasks,'sleep',tk,7*60,taskWs);
    const top=el('div','health-top');
    top.appendChild(ring(w.week,w.today,exDaily?exDaily*7:150));
    const pills=el('div','health-pills');
    const steps=t&&t.steps, ex=t&&t.exerciseMin, sl=t&&t.sleepMin;
    // which apps wrote each number: the phone itself, a watch, Samsung Health, Garmin, Oura...
    const from=function(p,kind,v){ const f=t&&t.from&&t.from[kind]; if(f&&f.length&&typeof v==='number'){ const x=el('div','health-tile-s',f.join(', ')); x.title='From '+f.join(', '); p.appendChild(x); } return p; };
    pills.appendChild(from(pill('steps',old?'Steps'+on:'Steps today',fmt('steps',steps),'of '+fmt('steps',stepGoal),healthPct(steps,stepGoal)),'steps',steps));
    pills.appendChild(from(pill('exercise',old?'Exercise'+on:'Exercise today',fmt('exercise',ex),'of '+fmt('exercise',exGoal),healthPct(ex,exGoal)),'exercise',ex));
    pills.appendChild(from(pill('sleep',old?'Sleep, night before '+hDay(day):'Sleep last night',fmt('sleep',sl),healthSleepWord(sl,sleepGoal),healthPct(sl,sleepGoal)),'sleep',sl));
    top.appendChild(pills);
    return top;
  };
  // today's numbers: on the phone with Connect or Manage above them; on a computer what the phone synced
  const drawNumbers=function(){
    // a connected phone reads its own today; a computer shows the phone's newest day until today's arrives
    const cap=healthCap(), live=!!(cap&&healthOn()), sd=live?today():healthShownDay(state.health.days,today());
    const t=(sd&&state.health.days[sd])||null, wrap=el('div','health-numbers');
    if(cap){
      const head=el('div','health-head');
      if(!healthOn()){
        const btn=el('button','btn-accent','Connect '+healthStoreName());
        btn.addEventListener('click',async function(){
          btn.disabled=true; msg='';
          try{ const s=await healthConnect(); if(s&&!(s.steps||s.exercise||s.sleep))msg=s.available==='no'?healthStoreName()+' isn’t available on this phone.':s.available==='install'?'Install or update Health Connect from Google Play, then try again.':'Romulus isn’t allowed to read '+healthStoreName()+'.'; }
          catch(e){ msg=(e&&e.message)||'didn’t work'; }
          draw();
        });
        head.appendChild(btn);
      } else {
        const mng=el('button','ghost mono','Manage'); mng.title=healthIos()?'The Health app: Sharing, Apps, Romulus':'Health Connect’s settings for Romulus';
        mng.addEventListener('click',function(){ cap.nativePromise('Health','openSettings',{}).catch(function(e){ msg=(e&&e.message)||'Couldn’t open '+healthStoreName()+'.'; draw(); }); });
        head.appendChild(mng);
      }
      wrap.appendChild(head);
      if(msg)wrap.appendChild(el('p','settings-hint',msg));
      else if(!healthOn())wrap.appendChild(el('p','settings-hint','Not connected.'));
    }
    if(t||live){
      if(!live&&sd!==today())wrap.appendChild(el('p','settings-hint','Open Romulus on your phone for today’s numbers. These are from '+hDay(sd)+'.'));
      wrap.appendChild(drawTop(t,sd));
      // the rest of the day, and the latest weight: only the ones the phone has something for
      const days=state.health.days, tk=today(), extra=el('div','health-tiles health-tiles-more');
      const wk=healthLatest(days,'weightKg',tk,30), wkept=healthWeight(), hr=healthLatest(days,'restHr',tk,7);
      const tile=function(k,v,s){ const c=el('div','health-tile'); c.appendChild(el('div','health-tile-k',k)); c.appendChild(el('div','health-tile-v',v)); if(s)c.appendChild(el('div','health-tile-s',s)); extra.appendChild(c); };
      const when=function(d){ return d===tk?'today':new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'}); };
      if(t&&t.activeKcal)tile('Active calories',t.activeKcal.toLocaleString('en-US'),when(sd));
      if(t&&t.distM)tile(sd===tk?'Distance today':'Distance, '+when(sd),hMi(t.distM)+' mi','walking, running, riding');
      if(hr)tile('Resting heart rate',hr.value+' bpm',when(hr.day));
      if(wk)tile('Weight',hLb(wk.value)+' lb',when(wk.day));
      else if(wkept)tile('Weight',(wkept.lb%1?wkept.lb.toFixed(1):wkept.lb)+' lb',wkept.at?when(healthYmd(new Date(wkept.at))):'');
      if(extra.childNodes.length)wrap.appendChild(extra);
      // a phone that only allowed the first three: ask once more for the rest
      if(cap&&healthOn()&&healthStatus&&healthStatus.more){
        const more=el('button','ghost mono health-more','Allow workouts, weight, heart rate and food');
        more.title='Opens '+healthStoreName()+'’s permission screen';
        more.addEventListener('click',async function(){
          more.disabled=true;
          try{ await healthConnect(); }catch(e){ msg=(e&&e.message)||'didn’t work'; }
          draw();
        });
        wrap.appendChild(more);
      }
      // Apple Health never says which reads were allowed: a kind said no to simply comes back empty
      if(cap&&healthIos()&&(!t||typeof t.steps!=='number'||typeof t.exerciseMin!=='number'||typeof t.sleepMin!=='number'))
        wrap.appendChild(el('p','settings-hint','Blank means nothing logged, or not allowed: Health app, Sharing, Apps, Romulus.'));
    }
    return wrap;
  };
  // the goal to-dos due today or undated, ticked today or still open, with how far along each is
  const drawGoals=function(){
    const wrap=el('div','health-goals-sec'), tk=today();
    const goals=state.tasks.filter(function(t){
      return taskWs(t)!=='agent'&&(!t.due||t.due===tk)&&(!t.done||(t.doneAt&&healthYmd(new Date(t.doneAt))===tk))&&healthGoal(t.title);
    });
    if(!goals.length)return null;
    wrap.appendChild(el('h3','settings-subhead','Goals'));
    const ul=el('div','health-goals'), day=state.health.days[tk]||{};
    goals.forEach(function(t){
      const gl=healthGoal(t.title), v=day[HEALTH_FIELD[gl.kind]];
      const row=el('div','health-goal'+(t.done?' done':''));
      row.appendChild(el('span','health-goal-t',t.title));
      row.appendChild(el('span','mono health-goal-v',t.done?'Done':fmt(gl.kind,v)+' / '+fmt(gl.kind,gl.target)));
      const bar=el('div','health-bar'), fill=el('div','health-fill');
      fill.style.width=(t.done?100:Math.min(100,Math.round(100*(typeof v==='number'?v:0)/gl.target)))+'%';
      bar.appendChild(fill); row.appendChild(bar);
      ul.appendChild(row);
    });
    wrap.appendChild(ul);
    return wrap;
  };
  const drawPlan=function(){
    const card=el('div','health-plan');
    const head=el('div','health-plan-head');
    head.appendChild(el('h3','settings-subhead','Daily targets')); // the page itself is called Food plan
    const spanSel=el('select','health-plan-span'); spanSel.setAttribute('aria-label','How long the plan runs');
    MACRO_SPANS.forEach(function(x){ const o=el('option',null,x[0]==='open'?'Until you change it':'For '+x[1]); o.value=x[0]; spanSel.appendChild(o); });
    spanSel.value=plan?plan.span:'week';
    head.appendChild(spanSel);
    card.appendChild(head);
    const row=el('div','health-plan-row'), inputs={};
    [['kcal','Calories','kcal'],['protein','Protein','g'],['carbs','Carbs','g'],['fat','Fat','g']].forEach(function(x){
      const f=el('label','health-plan-field');
      f.appendChild(el('span','health-tile-k',x[1]));
      const inp=document.createElement('input'); inp.type='number'; inp.min='0'; inp.step='1'; inp.inputMode='numeric'; inp.placeholder='–';
      inp.value=plan&&plan[x[0]]?plan[x[0]]:''; inputs[x[0]]=inp;
      inp.addEventListener('input',function(){ planEdit=true; });
      f.appendChild(inp); f.appendChild(el('span','health-plan-unit',x[2]+' a day'));
      row.appendChild(f);
    });
    card.appendChild(row);
    // his weight: typed here, or the phone's newest weigh-in; the Agent uses it for per-pound targets
    const w=healthWeight(), wrow=el('div','health-plan-row health-weight-row');
    const wf=el('label','health-plan-field');
    wf.appendChild(el('span','health-tile-k','Weight'));
    const winp=document.createElement('input'); winp.type='number'; winp.min='50'; winp.max='900'; winp.step='0.1'; winp.inputMode='decimal'; winp.placeholder='–';
    winp.value=w?String(w.lb):''; winp.addEventListener('input',function(){ planEdit=true; });
    wf.appendChild(winp); wf.appendChild(el('span','health-plan-unit','lb'));
    wrow.appendChild(wf);
    const wsay=el('span','settings-hint health-weight-say',w?weightSay(w)+'.':'Type it, or let your phone fill it in.');
    wrow.appendChild(wsay);
    // a phone that's connected but wasn't allowed to read weight (connected before weight was asked for)
    const hcap=healthCap();
    if(hcap&&healthOn()&&healthStatus&&healthStatus.available==='yes'&&!healthStatus.weight&&!healthStatus.more){ // `more` has its own button up top
      const allow=el('button','ghost mono','Read it from '+healthStoreName());
      allow.addEventListener('click',async function(){ allow.disabled=true; try{ await healthConnect(); }catch(e){} draw(); });
      wrow.appendChild(allow);
    }
    card.appendChild(wrow);
    const say=el('p','settings-hint health-plan-say');
    say.textContent=plan?macroPlanSay(plan,today())+(healthAiOk()?'. The Agent buys groceries to match.':'. The Agent can’t see it until you allow it below.')
      :'Set what you eat a day and the Agent buys groceries to match.';
    card.appendChild(say);
    if(plan&&plan.source)card.appendChild(el('p','settings-hint health-plan-src','Set by the Agent from “'+plan.source+'”.'));
    // what a food app logged today, against the plan
    const ate=healthFoodSay(state.health.days[today()],plan);
    if(ate)card.appendChild(el('p','health-plan-ate','Logged today: '+ate));
    const foot=el('div','health-plan-foot');
    const st=el('span','settings-hint health-plan-st',planSync.msg); foot.appendChild(st);
    const save=el('button','btn-accent','Save plan'); foot.appendChild(save);
    const stop=el('button','ghost mono','Stop'); stop.hidden=!plan; stop.title='Drop the plan: orders go back to your usual list'; foot.appendChild(stop);
    const was=plan?null:stoppedGet();
    const undo=el('button','ghost mono','Undo stop'); undo.hidden=!was; undo.title='Bring back the plan you stopped'; foot.appendChild(undo);
    card.appendChild(foot);
    card.appendChild(healthAiRow());
    undo.addEventListener('click',async function(){
      if(!was)return;
      const back=Object.assign({},was,{at:Date.now()}); // newer than the stop, so every device takes it
      plan=macroPlanClean(back)||back; planEdit=false; keepLocal(); stoppedKeep(null);
      undo.disabled=true; await pushPlan(); draw();
    });
    save.addEventListener('click',async function(){
      // the weight he typed, when it differs from the kept one
      const typed=winp.value.trim()?weightClean({lb:winp.value,at:Date.now(),from:'typed in'}):null;
      if(winp.value.trim()&&!typed){ planSync.msg='that weight doesn’t look right (pounds)'; st.textContent=planSync.msg; return; }
      const wNow=healthWeight(), wChanged=typed&&(!wNow||wNow.lb!==typed.lb);
      if(wChanged)healthWeightKeep(typed);
      const next={span:spanSel.value,at:Date.now()};
      MACRO_KEYS.forEach(function(k){ next[k]=inputs[k].value; });
      const c=macroPlanClean(next);
      if(!c&&wChanged){ planEdit=false; save.disabled=true; planSync.msg='saving…'; st.textContent=planSync.msg; await pushPlan(); draw(); offerAi(); return; }
      if(!c){ planSync.msg='give at least one number'; st.textContent=planSync.msg; return; }
      const t=today();
      c.from=plan&&plan.span===c.span&&plan.from&&macroPlanDaysLeft(plan,t)>0?plan.from:t; // the same span again keeps its dates
      c.until=macroPlanUntil(c.span,c.from);
      plan=c; planEdit=false; keepLocal(); stoppedKeep(null);
      save.disabled=true; planSync.msg='saving…'; st.textContent=planSync.msg;
      await pushPlan(); if(typeof buzz==='function')buzz('send'); draw(); offerAi();
    });
    stop.addEventListener('click',async function(){
      stoppedKeep(plan); plan=null; clearedAt=Date.now(); planEdit=false; keepLocal();
      stop.disabled=true; await pushPlan(); draw();
    });
    return card;
  };
  // training goals the phone can't count ("Bench 225", "Run a half marathon"): to-dos tagged health, which is what
  // saying one in the add box makes (tab-route.js). Each opens its to-do, where he ticks it off or changes it.
  const drawTraining=function(){
    const wrap=el('div','health-goals-sec');
    const list=state.tasks.filter(function(t){ return !t.done&&taskWs(t)!=='agent'&&t.tag==='health'&&!healthGoal(t.title); })
      .sort(function(a,b){ return String(a.due||'9999').localeCompare(String(b.due||'9999'))||(a.created||0)-(b.created||0); });
    wrap.appendChild(el('h3','settings-subhead','Training'));
    if(!list.length){ wrap.appendChild(el('p','settings-hint','Say a goal, like “I want to bench 225 by March”.')); return wrap; }
    const ul=el('div','health-goals'), tk=today();
    list.forEach(function(t){
      const row=el('button','health-goal health-train');
      row.type='button'; row.title='Open this to-do';
      row.appendChild(el('span','health-goal-t',t.title));
      row.appendChild(el('span','mono health-goal-v',t.due?(typeof dateInfo==='function'?dateInfo(t.due,t.dueTime).text:t.due):''));
      // how far along, from what the phone recorded (healthTraining)
      const p=healthTraining(t.title,state.health.days,tk,t.created?healthYmd(new Date(t.created)):null);
      if(p){
        row.appendChild(el('span','health-train-p',p.text));
        if(typeof p.pct==='number'){ const bar=el('div','health-bar'), fill=el('div','health-fill'); fill.style.width=p.pct+'%'; bar.appendChild(fill); row.appendChild(bar); }
      }
      row.addEventListener('click',function(){ if(typeof openTaskById==='function')openTaskById(t.id); });
      ul.appendChild(row);
    });
    wrap.appendChild(ul);
    return wrap;
  };
  // the last 7 days against the 7 before: workouts, miles, calories, steps, sleep, weight (healthWeekRows),
  // one row each: what it is, the number, and the change in a small chip
  const drawWeek=function(){
    const rows=healthWeekRows(state.health.days,today());
    if(!rows.length)return null;
    const wrap=el('div','health-goals-sec');
    const head=el('div','health-week-head');
    head.appendChild(el('h3','settings-subhead','Last 7 days'));
    if(rows.some(function(r){ return r.delta; }))head.appendChild(el('span','mono health-week-vs','vs the week before'));
    wrap.appendChild(head);
    const box=el('div','health-week');
    rows.forEach(function(r){
      const row=el('div','health-week-row');
      row.appendChild(el('span','health-week-k',r.label));
      row.appendChild(el('span','health-week-v',r.value));
      row.appendChild(el('span','mono health-week-d'+(r.delta[0]==='+'?' up':r.delta[0]==='-'?' down':''),r.delta||''));
      box.appendChild(row);
    });
    wrap.appendChild(box);
    return wrap;
  };
  // every workout from the last two weeks, whichever app or watch recorded it
  const drawWorkouts=function(){
    const list=healthWorkouts(state.health.days,today(),14);
    const wrap=el('div','health-goals-sec');
    wrap.appendChild(el('h3','settings-subhead','Workouts'+(list.length?' ('+list.length+')':'')));
    if(!list.length){ wrap.appendChild(el('p','settings-hint','Workouts from your watch or apps show up here.')); return wrap; }
    const ul=el('div','health-workouts');
    list.slice(0,20).forEach(function(w){
      const row=el('div','health-workout');
      const d=new Date(w.day+'T12:00:00');
      row.appendChild(el('span','mono health-workout-d',d.toLocaleDateString('en-US',{weekday:'short'})+' '+d.getDate()+(w.at?' · '+w.at:'')));
      row.appendChild(el('span','health-workout-t',healthWorkoutSay(w)));
      if(w.from)row.appendChild(el('span','health-workout-s',w.from));
      ul.appendChild(row);
    });
    wrap.appendChild(ul);
    return wrap;
  };
  // a small line for a number over time (weight, resting heart rate, sleep), in the accent color
  const spark=function(series,fmtV){
    const box=el('div','health-spark');
    if(series.length<2){ box.appendChild(el('span','settings-hint',series.length?fmtV(series[0].value):'')); return box; }
    const vals=series.map(function(x){ return x.value; }), lo=Math.min.apply(null,vals), hi=Math.max.apply(null,vals), W=240, H=44;
    const pts=series.map(function(x,i){ return Math.round(i*W/(series.length-1))+','+Math.round(H-4-(hi===lo?0.5:(x.value-lo)/(hi-lo))*(H-8)); }).join(' ');
    const s=svg('svg',{viewBox:'0 0 '+W+' '+H,preserveAspectRatio:'none',class:'health-spark-svg','aria-hidden':'true'},box);
    svg('polyline',{points:pts},s);
    box.appendChild(el('span','health-spark-r',fmtV(vals[0])+' → '+fmtV(vals[vals.length-1])+' · low '+fmtV(lo)+', high '+fmtV(hi)));
    return box;
  };
  const drawTrends=function(){
    const days=state.health.days, tk=today();
    const wt=healthSeries(days,'weightKg',tk,60).map(function(x){ return {day:x.day,value:hLb(x.value)}; });
    const hr=healthSeries(days,'restHr',tk,30), sl=healthSeries(days,'sleepMin',tk,30).filter(function(x){ return x.value>0; });
    const st=healthSeries(days,'steps',tk,30).filter(function(x){ return x.value>0; });
    if(!wt.length&&!hr.length&&sl.length<2&&st.length<2)return null;
    const wrap=el('div','health-goals-sec');
    wrap.appendChild(el('h3','settings-subhead','Trends'));
    const row=function(label,s,f){ if(!s.length)return; const r=el('div','health-trend'); r.appendChild(el('span','health-tile-k',label)); r.appendChild(spark(s,f)); wrap.appendChild(r); };
    row('Weight, 60 days',wt,function(v){ return v+' lb'; });
    row('Resting heart rate, 30 days',hr,function(v){ return v+' bpm'; });
    if(sl.length>=2)row('Sleep, 30 days',sl,healthFmtMin);
    if(st.length>=2)row('Steps, 30 days',st,function(v){ return v.toLocaleString('en-US'); });
    return wrap;
  };
  /* Ask about your health: his question goes to Home's quick answer (home.js homeSend), which reads the health
     numbers and, unless he chose otherwise in Settings, answers on his own model only. The last few questions and
     answers are kept on this device and shown here; the same ones are in the Home conversation. */
  const ASK_KEY='health.ask.v1';
  let asks=[], askMsg=''; try{ asks=JSON.parse(localStorage.getItem(ASK_KEY)||'[]'); if(!Array.isArray(asks))asks=[]; }catch(e){ asks=[]; }
  asks.forEach(function(a){ if(a&&a.wait){ delete a.wait; a.home=true; } }); // one still waiting when the app closed: its answer is on Home
  const askKeep=function(){ asks=asks.slice(-6); try{ localStorage.setItem(ASK_KEY,JSON.stringify(asks)); }catch(e){} };
  const goHome=function(){ if(typeof switchTab==='function')switchTab('home'); };
  const askSend=async function(q){
    q=String(q||'').trim();
    if(!q||typeof homeSend!=='function'||!$('homeInput'))return;
    if(typeof homeBusy!=='undefined'&&homeBusy){ askMsg='Romulus is still on the last one. Try again in a moment.'; draw(); return; }
    askMsg='';
    const item={q:q,at:Date.now(),wait:true}; asks.push(item); askKeep(); draw();
    const inp=$('homeInput'), draft=inp.value, words=healthAskWords(q,typeof homeSrcTopics==='function'?homeSrcTopics:null);
    inp.value=words;
    let e=null; try{ e=await homeSend(); }catch(x){ e=null; }
    if(inp.value===words||!inp.value)inp.value=draft; // what he had typed on Home stays there
    delete item.wait;
    if(e&&e.quick&&e.text){ item.text=e.text; if(e.failed)item.failed=true; }
    else item.home=true; // given to the Agent, or Home asked him how to take it
    askKeep();
    if(state.activeTab==='health')draw();
  };
  const askPrivacy=function(){
    const mode=typeof window.homeSrcModeNow==='function'?window.homeSrcModeNow():'split';
    return mode==='cloud'?'Answered from your numbers by the quickest AI you have set up. Change that in Settings, Home answers.'
      :'Answered from your numbers by your own model. Your health numbers are not sent to a cloud AI.';
  };
  const drawAsk=function(){
    const card=el('section','health-ask');
    card.appendChild(el('h2','health-ask-h','Ask about your health'));
    card.appendChild(el('p','settings-hint health-ask-p',askPrivacy()));
    const shown=asks.slice(-2);
    if(shown.length){
      const log=el('div','health-ask-log');
      shown.forEach(function(a){
        log.appendChild(el('div','health-ask-q',a.q));
        const ans=el('div','health-ask-a'+(a.failed?' failed':''));
        if(a.wait)ans.appendChild(el('span','health-ask-wait','Looking at your numbers…'));
        else if(a.text)ans.appendChild(typeof richText==='function'?richText(a.text):document.createTextNode(a.text));
        else{
          ans.appendChild(el('span','settings-hint','Sent to Home.'));
          const b=el('button','ghost mono health-ask-open','Open Home'); b.type='button';
          b.addEventListener('click',goHome); ans.appendChild(b);
        }
        log.appendChild(ans);
      });
      card.appendChild(log);
    }
    const form=el('form','health-ask-form');
    const inp=document.createElement('input'); inp.type='text'; inp.className='health-ask-in'; inp.enterKeyHint='send';
    inp.placeholder='How did I sleep this week?'; inp.setAttribute('aria-label','Ask about your health');
    const btn=el('button','btn-accent','Ask'); btn.type='submit';
    form.appendChild(inp); form.appendChild(btn);
    form.addEventListener('submit',function(ev){ ev.preventDefault(); const q=inp.value; inp.value=''; askSend(q); });
    card.appendChild(form);
    if(askMsg)card.appendChild(el('p','settings-hint',askMsg));
    const chips=el('div','health-chips');
    healthAskIdeas(state.health.days,today(),plan).forEach(function(q){
      const c=el('button','health-chip',q); c.type='button';
      c.addEventListener('click',function(){ askSend(q); });
      chips.appendChild(c);
    });
    card.appendChild(chips);
    if(asks.length>2||asks.some(function(a){ return a.home; })){
      const more=el('button','ghost mono health-ask-all','See the whole conversation on Home'); more.type='button';
      more.addEventListener('click',goHome); card.appendChild(more);
    }
    return card;
  };
  // the last 7 days in a few plain sentences (healthWeekSay, arithmetic, no AI)
  const drawWeekSay=function(){
    const lines=healthWeekSay(state.health.days,today());
    if(!lines.length)return null;
    const wrap=el('div','health-goals-sec');
    wrap.appendChild(el('h3','settings-subhead','Your week'));
    const ul=el('ul','health-says');
    lines.slice(0,5).forEach(function(s){ ul.appendChild(el('li','health-say',s)); });
    wrap.appendChild(ul);
    return wrap;
  };
  // where the numbers come from: the phone's health store, and the apps and devices that wrote to it
  const drawSources=function(){
    const wrap=el('div','health-goals-sec');
    wrap.appendChild(el('h3','settings-subhead','Connected'));
    const cap=healthCap(), days=state.health.days, tk=today();
    const last=Object.keys(days).reduce(function(m,d){ return Math.max(m,days[d].at||0); },0);
    const row=el('div','health-src');
    row.appendChild(el('span','health-src-n',cap?healthStoreName():'Your phone'));
    const state1=cap?(healthOn()?'Connected':'Not connected'):(last?'Synced':'Nothing synced yet');
    row.appendChild(el('span','mono health-src-s'+(cap&&!healthOn()||!cap&&!last?'':' on'),state1));
    wrap.appendChild(row);
    if(last)wrap.appendChild(el('p','settings-hint health-src-when','Last read '+new Date(last).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+'.'));
    else if(!cap)wrap.appendChild(el('p','settings-hint health-src-when','Turn on Health in Romulus on your phone (Settings, Health). Its numbers show here once it syncs.'));
    const apps=healthSources(days,tk,14);
    if(apps.length){
      const box=el('div','health-src-apps');
      apps.slice(0,8).forEach(function(a){ box.appendChild(el('span','health-src-app',a)); });
      wrap.appendChild(box);
    }
    return wrap;
  };
  // three pages, a row of names over them like Finance's: Today (the numbers and what he's aiming at), Activity
  // (the week, workouts and trends) and the Food plan. The one he was on is kept on this device.
  const PAGES=[['today','Today'],['activity','Activity'],['food','Food plan']];
  const page=function(){ try{ const p=localStorage.getItem('healthPage'); return PAGES.some(function(x){ return x[0]===p; })?p:'today'; }catch(e){ return 'today'; } };
  const draw=function(){
    view.innerHTML='';
    const on=page();
    const nav=el('div','fp-nav health-nav'); nav.setAttribute('role','tablist');
    PAGES.forEach(function(x){
      const b=el('button','fp-tab'+(x[0]===on?' on':''),x[1]); b.type='button'; b.setAttribute('role','tab'); b.setAttribute('aria-selected',String(x[0]===on));
      b.addEventListener('click',function(){ try{ localStorage.setItem('healthPage',x[0]); }catch(e){} draw(); });
      nav.appendChild(b);
    });
    view.appendChild(nav);
    const add=function(n){ if(n)view.appendChild(n); };
    if(on==='today'){ add(drawAsk()); add(drawNumbers()); add(drawWeekSay()); add(drawGoals()); add(drawTraining()); add(drawSources()); }
    else if(on==='activity'){
      const week=drawWeek(), workouts=drawWorkouts(), trends=drawTrends();
      add(week); add(workouts); add(trends);
      if(!week&&!trends)view.insertBefore(el('p','settings-hint','The week, workouts and trends show here once your phone has sent a few days.'),workouts);
    }
    else add(drawPlan());
  };
  // the Agent wrote a meal plan (agent/skills/meal-plan.md, `macros`): its targets become the plan, from today;
  // with keep ("1 g of protein per pound") only those numbers change and the rest of the plan stays
  healthSetPlan=function(m,source){
    const c=macroPlanMerge(plan,Object.assign({},m,{source:source||''}),today());
    if(!c)return '';
    plan=c; planEdit=false; keepLocal();
    pushPlan().then(function(){ if(state.activeTab==='health')draw(); offerAi(); });
    if(state.activeTab==='health')draw();
    return macroPlanSay(c,today());
  };
  healthUi={draw:draw};
  // the phone read a newer weigh-in: sync it, and show it unless he's mid-edit
  healthWeightChanged=function(){ pushPlan().then(function(){ if(state.activeTab==='health'&&!planEdit)draw(); }); };
  healthPlan=function(){ return plan; };
  // the synced copy, once sync has started; and again each time the tab opens
  setTimeout(async function(){ const read=await pullPlan(); if(state.activeTab==='health')draw(); if(read)offerAi(); },6000); // not read: another device may have the answer
  // back in the app: an answer changed on another device holds here too, before anything is asked
  document.addEventListener('visibilitychange',function(){ if(!document.hidden&&planSync.pulled)pullPlan(); });
  $('tabHealth').addEventListener('click',function(){ if(planSync.pulled)pullPlan().then(function(){ if(state.activeTab==='health'&&!planEdit)draw(); }); });
}
