/* Health: tasks with a goal tick themselves off from the phone's health store, which is Health Connect on Android
   (HealthPlugin.kt) and Apple Health on an iPhone (HealthPlugin.swift): both read-only, both the "Health" plugin.
   A goal is a hashtag, "Walk #steps 8000", "Gym #exercise 30" (minutes, or "1h"), "Bed early #sleep 7h30" (hours),
   or plain words, "Walk 8,000 steps", "Sleep 7 hours", "Work out 30 min". It's ticked off once that day's total gets
   there: the day the task is due, or today when it has no date. Agent tasks never are, and one he unticked by hand
   stays unticked for that day.
   The phone keeps one line per day in state.health:
     {days: {'YYYY-MM-DD': {steps, exerciseMin, sleepMin, at, from,
                            weightKg, restHr, activeKcal, distM, food:{kcal,protein,carbs,fat},
                            workouts:[{type, name, at:'HH:MM', min, distM, kcal, reps, sets, from}]}}}
     a kind he didn't allow is left out, not 0. Nothing here is typed in: it all comes from the phone's store, which
     his watch, scale and apps (Samsung Health, Strava, MyFitnessPal...) write to.
   from: {steps|exercise|sleep: ['Garmin Connect', ...]}, the apps and devices that wrote that number (Samsung Health,
   Fitbit, Garmin, Oura, Strava and the rest all feed Health Connect or Apple Health, so the phone reads them there).
   Sleep counts toward the morning it ended. The days sync through their own row next to the personal list
   (syncKey+':health') so the computer can tick tasks off and show them too. That row always goes up sealed
   (sync-crypto.js), whether or not the lists themselves are end-to-end encrypted, so the server never holds a
   health number it can read. No AI sees them, with one exception he asks for: a question about them on Home is
   answered by his own model on his own computer (home-sources.js), or by another AI only if he chose that in Settings.
   The Health tab shows today's numbers, the goals and how far along each is, and, everywhere, the Food plan: his
   per-day macros (calories, protein, carbs, fat) for a week, two weeks, a month or until he changes it, which the
   Agent builds grocery orders to add up to (agent/grocery.js macroBrief, groceries skill). It's kept on this device
   and in the agent list's ':macros' sync row, so the computer that runs the Agent sees it.
   His weight sits with the Food plan: typed there, or the newest weigh-in the phone's health store has (when he
   allowed that read). It rides in the same ':macros' row as {weight: {lb, at, from}}, and unlike the daily totals
   the Agent does see it, on meal-plan and grocery runs, so "1 g of protein per pound" works the number out.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists
   them. The parts without page globals are also loaded by test/health.test.js. */
'use strict';

const HEALTH_KEEP_DAYS=60;
const HEALTH_FIELD={steps:'steps',exercise:'exerciseMin',sleep:'sleepMin'};
const HEALTH_WORD=/^(steps|exercise|workout|sleep)$/i;
const HEALTH_GOAL=/(^|\s)#(steps|exercise|workout|sleep)\s+(\d+(?:\.\d+)?)\s*(k|h|hrs?|hours?|m|mins?|minutes?)?(?:\s*(\d{1,2})\s*m?(?:ins?)?)?(?=\s|$|[,.;:!?])/i;

// → {kind:'steps'|'exercise'|'sleep', target} (steps, or minutes), or null when the title has no goal
function healthGoal(title){
  const m=HEALTH_GOAL.exec(String(title||'')); if(!m)return healthGoalWords(title);
  const word=m[2].toLowerCase(), kind=word==='workout'?'exercise':word;
  const n=+m[3], unit=(m[4]||'').toLowerCase(), hours=/^h/.test(unit), mins=/^m/.test(unit);
  const extra=m[5]&&hours?+m[5]:0;
  let target;
  if(kind==='steps'){ if(hours||mins)return null; target=unit==='k'?n*1000:n; }
  else if(unit==='k')return null;
  else if(kind==='exercise')target=hours?n*60+extra:n;   // a bare number is minutes
  else target=mins?n:n*60+extra;                         // a bare number is hours
  target=Math.round(target);
  return target>0?{kind:kind,target:target}:null;
}
// the same goal in plain words: "Walk 8,000 steps" / "10k steps", "Sleep 7 hours" / "8h of sleep", "Work out 30 min" /
// "45 minutes of yoga". Within what a day can hold, so "Plan the 3 steps" and "Book a 30 min meeting" aren't goals.
const HEALTH_EX='work ?out|exercise|training|train|gym|cardio|run|jog|walk|hike|yoga|swim|bike|cycle|lift|hiit|pilates|stretch';
const HEALTH_H='h|hr|hrs|hours?';
function healthGoalWords(title){
  const s=String(title||'').toLowerCase().replace(/[’']/g,'');
  let m=s.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*k|\d+)\s*steps?\b/);
  if(m){
    const v=m[1].replace(/[,\s]/g,'');
    const n=/k$/.test(v)?parseFloat(v)*1000:parseFloat(v);
    if(n>=100&&n<=100000)return {kind:'steps',target:Math.round(n)};
  }
  m=s.match(new RegExp('\\bsleep\\b[^\\d]{0,12}(\\d+(?:\\.\\d+)?)\\s*(?:'+HEALTH_H+')\\b'))||
    s.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:'+HEALTH_H+')\\s+(?:of\\s+)?sleep\\b'));
  if(m){ const h=parseFloat(m[1]); if(h>=1&&h<=14)return {kind:'sleep',target:Math.round(h*60)}; }
  const unit='(min|mins|minutes?|'+HEALTH_H+')';
  m=s.match(new RegExp('\\b(?:'+HEALTH_EX+')\\b[^\\d]{0,12}(\\d+(?:\\.\\d+)?)\\s*'+unit+'\\b'))||
    s.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*'+unit+'\\s+(?:of\\s+)?(?:'+HEALTH_EX+')\\b'));
  if(m){
    const v=parseFloat(m[1]), min=/^h/.test(m[2])?v*60:v;
    if(min>=5&&min<=600)return {kind:'exercise',target:Math.round(min)};
  }
  return null;
}
// "#steps 8000" is a goal, not a tag (tagFromWords in quick-add.js skips it)
function isHealthWord(word,rest){ return HEALTH_WORD.test(word)&&/^\s+\d/.test(rest||''); }

function healthMet(goal,day){
  const v=day&&day[HEALTH_FIELD[goal.kind]];
  return typeof v==='number'&&v>=goal.target;
}
function healthFmtMin(m){ const h=Math.floor(m/60), r=m%60; return h&&r?h+'h '+r+'m':h?h+'h':r+'m'; }
function healthSay(goal,day){
  const v=day[HEALTH_FIELD[goal.kind]];
  if(goal.kind==='steps')return v.toLocaleString('en-US')+' steps';
  return healthFmtMin(v)+(goal.kind==='sleep'?' of sleep':' of exercise');
}

// the rest of a day's numbers: [field, smallest, largest, decimals]
const HEALTH_EXTRA=[['weightKg',20,400,1],['restHr',25,200,0],['activeKcal',1,20000,0],['distM',1,500000,0]];
const HEALTH_FOOD=['kcal','protein','carbs','fat'];
const HEALTH_WORKOUT_TYPES=['run','walk','hike','bike','swim','strength','yoga','pilates','hiit','cardio','row','stairs','dance','sport','other'];
const hNum=function(v,lo,hi,dec){ const n=Number(v); if(v===null||v===''||!isFinite(n)||n<lo||n>hi)return undefined; const m=Math.pow(10,dec||0); return Math.round(n*m)/m; };
function healthWorkout(w){
  if(!w||typeof w!=='object')return null;
  const min=hNum(w.min,0,1440); if(min==null)return null;
  const o={type:HEALTH_WORKOUT_TYPES.indexOf(w.type)!==-1?w.type:'other',min:min};
  if(/^\d{2}:\d{2}$/.test(w.at))o.at=w.at;
  if(w.name&&String(w.name).trim())o.name=String(w.name).replace(/\s+/g,' ').trim().slice(0,40);
  [['distM',1,500000],['kcal',1,20000],['reps',1,100000],['sets',1,1000]].forEach(function(x){ const v=hNum(w[x[0]],x[1],x[2]); if(v!=null)o[x[0]]=v; });
  if(w.from&&String(w.from).trim())o.from=String(w.from).replace(/\s+/g,' ').trim().slice(0,40);
  return o;
}
// one day as the phone read it (or as it synced) → the kept day, without `at`
function healthDayClean(d){
  const o={};
  Object.keys(HEALTH_FIELD).forEach(function(kind){ const f=HEALTH_FIELD[kind]; const v=hNum(d[f],0,1e7); if(v!=null)o[f]=v; });
  const from=healthFrom(d.from); if(from)o.from=from;
  HEALTH_EXTRA.forEach(function(x){ const v=hNum(d[x[0]],x[1],x[2],x[3]); if(v!=null)o[x[0]]=v; });
  if(d.food&&typeof d.food==='object'){
    const f={}; HEALTH_FOOD.forEach(function(k){ const v=hNum(d.food[k],1,30000); if(v!=null)f[k]=v; });
    if(Object.keys(f).length)o.food=f;
  }
  if(Array.isArray(d.workouts)){ const w=d.workouts.map(healthWorkout).filter(Boolean).slice(0,12); if(w.length)o.workouts=w; }
  return o;
}
function normHealth(raw){
  const r=raw||{}, days={};
  const src=r.days&&typeof r.days==='object'?r.days:{};
  Object.keys(src).forEach(function(k){
    const d=src[k]; if(!/^\d{4}-\d{2}-\d{2}$/.test(k)||!d||typeof d!=='object')return;
    days[k]=Object.assign({at:+d.at||0},healthDayClean(d));
  });
  return {days:days};
}
// everything on a day but when it was read, in a fixed order: two reads are the same when these match
function healthDayKey(d){
  const c=healthDayClean(d||{});
  return JSON.stringify(Object.keys(c).sort().map(function(k){ return [k,c[k]]; }));
}
// what the phone said fed each number → {steps?, exercise?, sleep?: [names]}, or null when it said nothing.
// At most 6 names a kind, 40 characters each, no repeats.
function healthFrom(raw){
  if(!raw||typeof raw!=='object')return null;
  const out={};
  Object.keys(HEALTH_FIELD).forEach(function(kind){
    if(!Array.isArray(raw[kind]))return;
    const names=[];
    raw[kind].forEach(function(n){ const s=String(n==null?'':n).replace(/\s+/g,' ').trim().slice(0,40); if(s&&names.indexOf(s)===-1&&names.length<6)names.push(s); });
    if(names.length)out[kind]=names;
  });
  return Object.keys(out).length?out:null;
}
// every app behind a day's numbers, once each: ['Samsung Health', 'Garmin Connect']
function healthFromAll(day){
  const all=[];
  if(day&&day.from)Object.keys(HEALTH_FIELD).forEach(function(kind){ (day.from[kind]||[]).forEach(function(n){ if(all.indexOf(n)===-1)all.push(n); }); });
  return all;
}
function healthYmd(d){ return (typeof dayKey==='function'?dayKey:require('./util').dayKey)(d); }
function healthCutoff(now){ const d=new Date(now||Date.now()); d.setHours(0,0,0,0); d.setDate(d.getDate()-HEALTH_KEEP_DAYS); return healthYmd(d); }
function healthPrune(h,now){ const cut=healthCutoff(now); Object.keys(h.days).forEach(function(k){ if(k<cut)delete h.days[k]; }); return h; }

// each day: the newer reading wins. → {merged, changedLocal, changedRemote}
function healthMergeDocs(local,remoteDoc,now){
  const remote=normHealth(remoteDoc), days={};
  Object.keys(local.days).concat(Object.keys(remote.days)).forEach(function(k){
    const a=local.days[k], b=remote.days[k];
    days[k]=!a?b:!b?a:((b.at||0)>(a.at||0)?b:a);
  });
  const merged=healthPrune({days:days},now);
  const canon=function(h){ return JSON.stringify(Object.keys(h.days).sort().map(function(k){ return [k,h.days[k].at,healthDayKey(h.days[k])]; })); };
  return {merged:merged,changedLocal:canon(merged)!==canon(local),changedRemote:canon(merged)!==canon(healthPrune(remote,now))};
}

// The tasks to tick off now: not done, not the Agent's, with a goal the day's total has reached, and not one this
// already ticked off for that day (skip: task id → day; unticking it by hand keeps it unticked). → [{task, goal, day, said}]
function healthDue(tasks,health,today,wsOf,skip){
  const out=[];
  tasks.forEach(function(t){
    if(t.done||(wsOf&&wsOf(t)==='agent'))return;
    const goal=healthGoal(t.title); if(!goal)return;
    const d=t.due||today; if(d>today)return;
    if(skip&&skip[t.id]===d)return;
    const day=health.days[d]; if(!healthMet(goal,day))return;
    out.push({task:t,goal:goal,day:d,said:healthSay(goal,day)});
  });
  return out;
}

/* ── the Food plan (pure, for tests) ── */
const MACRO_KEYS=['kcal','protein','carbs','fat'];
const MACRO_SPANS=[['week','a week',7],['2weeks','2 weeks',14],['month','a month',30],['open','until you change it',0]];
// the day a plan started on, plus its span → the last day it covers ('YYYY-MM-DD'), or null for an open-ended plan
function macroPlanUntil(span,fromYmd){
  const sp=MACRO_SPANS.find(function(x){ return x[0]===span; });
  if(!sp||!sp[2])return null;
  const d=new Date(fromYmd+'T12:00:00'); d.setDate(d.getDate()+sp[2]-1);
  return healthYmd(d);
}
// what's saved → a plan with at least one target, or null. {kcal, protein, carbs, fat (per day), span, from, until, at}
function macroPlanClean(p){
  if(!p||typeof p!=='object')return null;
  const out={};
  MACRO_KEYS.forEach(function(k){ const n=Math.round(Number(p[k])); if(n>0&&n<20000)out[k]=n; });
  if(!Object.keys(out).length)return null;
  out.span=MACRO_SPANS.some(function(x){ return x[0]===p.span; })?p.span:'open';
  out.from=/^\d{4}-\d{2}-\d{2}$/.test(p.from)?p.from:null;
  out.until=/^\d{4}-\d{2}-\d{2}$/.test(p.until)?p.until:null;
  out.at=Number(p.at)>0?Number(p.at):0;
  if(p.source&&String(p.source).trim())out.source=String(p.source).replace(/\s+/g,' ').trim().slice(0,120); // the Agent task that set it
  return out;
}
// days a plan still covers, counting today: null for open-ended, 0 or less once it's over
function macroPlanDaysLeft(p,todayYmd){
  if(!p||!p.until)return null;
  return Math.round((new Date(p.until+'T12:00:00')-new Date(todayYmd+'T12:00:00'))/864e5)+1;
}
// an Agent answer's `macros` on top of the plan he has → the plan to save (cleaned), or null.
// keep: only the numbers it gives change, and a plan still running keeps its span and dates; without a running
// plan it starts today, until he changes it. Otherwise it's a whole new plan from today.
function macroPlanMerge(old,m,todayYmd,now){
  if(!m||typeof m!=='object')return null;
  const live=old&&(macroPlanDaysLeft(old,todayYmd)==null||macroPlanDaysLeft(old,todayYmd)>0)?old:null;
  const next={at:now||Date.now(),source:m.source||''};
  if(m.keep&&live){
    MACRO_KEYS.forEach(function(k){ next[k]=m[k]>0?m[k]:live[k]; });
    const sameSpan=!m.span||m.span===live.span;
    next.span=sameSpan?live.span:m.span;
    const c=macroPlanClean(next); if(!c)return null;
    const keepDates=sameSpan&&!!live.from;
    c.from=keepDates?live.from:todayYmd; c.until=keepDates?live.until:macroPlanUntil(c.span,c.from);
    return c;
  }
  MACRO_KEYS.forEach(function(k){ next[k]=m[k]; });
  next.span=m.span||(m.keep?'open':'week');
  const c=macroPlanClean(next); if(!c)return null;
  c.from=todayYmd; c.until=macroPlanUntil(c.span,c.from);
  return c;
}
// one quiet line: "2,100 kcal · 160 g protein · 200 g carbs · 65 g fat a day · 13 days left (ends Nov 20)"
function macroPlanSay(p,todayYmd){
  if(!p)return '';
  const bits=[];
  if(p.kcal)bits.push(p.kcal.toLocaleString('en-US')+' kcal');
  if(p.protein)bits.push(p.protein+' g protein');
  if(p.carbs)bits.push(p.carbs+' g carbs');
  if(p.fat)bits.push(p.fat+' g fat');
  let s=bits.join(' · ')+' a day';
  const left=macroPlanDaysLeft(p,todayYmd);
  if(left==null)s+=' · until you change it';
  else{
    const end=new Date(p.until+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric'});
    s+=left<=0?' · ended '+end:' · '+(left===1?'last day today':left+' days left')+' (ends '+end+')';
  }
  return s;
}

/* ── his weight (pure, for tests) ── */
const KG_LB=2.20462;
// what's saved → {lb (one decimal), at, from} or null. lb within what a person weighs
function weightClean(w){
  if(!w||typeof w!=='object')return null;
  const lb=Math.round(Number(w.lb)*10)/10;
  if(!(lb>=50&&lb<=900))return null;
  const out={lb:lb,at:Number(w.at)>0?Number(w.at):0};
  if(w.from&&String(w.from).trim())out.from=String(w.from).replace(/\s+/g,' ').trim().slice(0,40);
  return out;
}
// the phone's answer ({kg, at, from}) → a weight, or null; from says which store fed it
function weightFromStore(r,store){
  if(!r||typeof r!=='object'||!(Number(r.kg)>0))return null;
  const app=r.from&&String(r.from).trim();
  return weightClean({lb:Number(r.kg)*KG_LB,at:r.at,from:app&&app!=='This phone'?app:store});
}
// the newer of two (null when neither)
function weightNewer(a,b){ a=weightClean(a); b=weightClean(b); return !a?b:!b?a:(b.at>a.at?b:a); }
// "182 lb, from Withings, Nov 9"
function weightSay(w){
  if(!w)return '';
  return (w.lb%1?w.lb.toFixed(1):String(w.lb))+' lb'+(w.from==='typed in'?', typed in':w.from?', from '+w.from:'')+(w.at?', '+new Date(w.at).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'');
}
/* his plan here against the synced row, as {plan, clearedAt}: the newer of the two, where a stop (clearedAt: when he
   pressed Stop) counts as news too. A device that never had a plan has {plan:null, clearedAt:0} and takes the row's. */
function macroPlanNewer(mine,row){
  const at=function(x){ return x.plan?x.plan.at||0:x.clearedAt||0; };
  return at(row)>at(mine)||(row.plan&&!mine.plan&&!mine.clearedAt)?row:mine;
}
// the ':macros' row's text: the plan (or nothing), his weight, and whether an AI may have them (health-consent.js)
function macroRowText(plan,weight,ai){
  const w=weightClean(weight);
  if(!plan&&!w&&!ai)return '';
  return JSON.stringify(Object.assign({},plan||{},w?{weight:w}:{},ai?{ai:ai}:{}));
}

/* ── the top of the Health tab (pure, for tests) ── */
// this week's exercise minutes, Monday to the day `now` is in → {week, today}
function healthWeek(days,now){
  const d=new Date(now||Date.now()); d.setHours(0,0,0,0);
  const tk=healthYmd(d); d.setDate(d.getDate()-((d.getDay()+6)%7));
  let week=0;
  for(let k=healthYmd(d);k<=tk;d.setDate(d.getDate()+1),k=healthYmd(d)){ const v=days[k]&&days[k].exerciseMin; if(typeof v==='number')week+=v; }
  const t=days[tk]&&days[tk].exerciseMin;
  return {week:week,today:typeof t==='number'?t:0};
}
// the biggest goal of that kind among the to-dos for today (or undated), else the usual one
function healthTarget(tasks,kind,today,fallback,wsOf){
  let best=0;
  (tasks||[]).forEach(function(t){
    if((wsOf&&wsOf(t)==='agent')||(t.due&&t.due!==today))return;
    const g=healthGoal(t.title); if(g&&g.kind===kind&&g.target>best)best=g.target;
  });
  return best||fallback;
}
// one word for last night's sleep against the goal
function healthSleepWord(min,goal){
  if(typeof min!=='number'||!min)return '';
  return min>=goal?'Good':min>=goal-60?'Fair':'Short';
}
function healthPct(v,target){ return target>0&&typeof v==='number'?Math.max(0,Math.min(100,Math.round(100*v/target))):0; }

/* ── the rest of the tab (pure, for tests): everything comes from state.health.days, which the phone fills ── */
const HEALTH_M_MI=1609.344;
function healthYmdAdd(ymd,n){ const d=new Date(ymd+'T12:00:00'); d.setDate(d.getDate()+n); return healthYmd(d); }
const hLb=function(kg){ return Math.round(kg*KG_LB*10)/10; };
const hMi=function(m){ return Math.round(m/HEALTH_M_MI*10)/10; };
// the newest day up to today that has the field, within `within` days → {day, value}, or null
function healthLatest(days,field,today,within){
  const cut=healthYmdAdd(today,-(within||30));
  const k=Object.keys(days).filter(function(d){ return d<=today&&d>cut&&days[d][field]!=null; }).sort().pop();
  return k?{day:k,value:days[k][field]}:null;
}
// the day the top of the tab shows on a computer: today once the phone has sent it, else the phone's newest day
// in the last week, so the cards don't vanish until the phone's first sync of the day → day key, or ''
function healthShownDay(days,today){
  if(days[today])return today;
  const cut=healthYmdAdd(today,-7);
  return Object.keys(days).filter(function(d){ return d<today&&d>cut; }).sort().pop()||'';
}
// the field across the last n days, oldest first, the days without it left out → [{day, value}]
function healthSeries(days,field,today,n){
  const out=[];
  for(let i=n-1;i>=0;i--){ const d=healthYmdAdd(today,-i), v=days[d]&&days[d][field]; if(typeof v==='number')out.push({day:d,value:v}); }
  return out;
}
// every workout in the last `back` days, newest first → [{day, type, min, ...}]
function healthWorkouts(days,today,back){
  const cut=healthYmdAdd(today,-(back||14)), out=[];
  Object.keys(days).filter(function(d){ return d<=today&&d>cut; }).forEach(function(d){ (days[d].workouts||[]).forEach(function(w){ out.push(Object.assign({day:d},w)); }); });
  return out.sort(function(a,b){ return (b.day+(b.at||'')).localeCompare(a.day+(a.at||'')); });
}
// seven days ending on `end` → the totals the week lines and training progress use
function healthWeekSum(days,end){
  const s={runMi:0,runs:0,workouts:0,strength:0,byType:{},kcal:0,sleep:[],steps:[]};
  for(let i=0;i<7;i++){
    const d=days[healthYmdAdd(end,-i)]; if(!d)continue;
    (d.workouts||[]).forEach(function(w){
      s.workouts++; s.byType[w.type]=(s.byType[w.type]||0)+1;
      if(w.type==='run'){ s.runs++; s.runMi+=w.distM?w.distM/HEALTH_M_MI:0; }
      if(w.type==='strength')s.strength++;
    });
    if(d.activeKcal)s.kcal+=d.activeKcal;
    if(typeof d.sleepMin==='number'&&d.sleepMin>0)s.sleep.push(d.sleepMin);
    if(typeof d.steps==='number'&&d.steps>0)s.steps.push(d.steps);
  }
  s.runMi=Math.round(s.runMi*10)/10;
  const avg=function(a){ return a.length?Math.round(a.reduce(function(x,y){ return x+y; },0)/a.length):null; };
  s.avgSleep=avg(s.sleep); s.avgSteps=avg(s.steps); delete s.sleep; delete s.steps;
  return s;
}
/* the last 7 days against the 7 before, in a few plain lines (arithmetic, no AI) → [strings] */
function healthWeekSay(days,today){
  const a=healthWeekSum(days,today), b=healthWeekSum(days,healthYmdAdd(today,-7)), out=[];
  const vs=function(x,y,unit,dec){ if(!y)return ''; const d=Math.round((x-y)*(dec?10:1))/(dec?10:1); return d===0?' (same as the week before)':' ('+Math.abs(d).toLocaleString('en-US')+(unit||'')+(d>0?' more':' less')+' than the week before)'; };
  if(a.workouts||b.workouts)out.push(a.workouts+' workout'+(a.workouts===1?'':'s')+vs(a.workouts,b.workouts));
  if(a.runMi||b.runMi)out.push('Ran '+a.runMi+' mi'+vs(a.runMi,b.runMi,' mi',true));
  if(a.strength||b.strength)out.push(a.strength+' strength session'+(a.strength===1?'':'s')+vs(a.strength,b.strength));
  if(a.kcal)out.push(a.kcal.toLocaleString('en-US')+' active calories'+(b.kcal?vs(a.kcal,b.kcal):''));
  if(a.avgSteps!=null)out.push(a.avgSteps.toLocaleString('en-US')+' steps a day'+(b.avgSteps!=null?vs(a.avgSteps,b.avgSteps):''));
  if(a.avgSleep!=null)out.push(healthFmtMin(a.avgSleep)+' of sleep a night'+(b.avgSleep!=null&&Math.abs(a.avgSleep-b.avgSleep)>=10?vs(a.avgSleep,b.avgSleep,' min'):''));
  const now=healthLatest(days,'weightKg',today,7), then=healthLatest(days,'weightKg',healthYmdAdd(today,-7),14);
  if(now&&then&&now.day!==then.day){ const d=Math.round((hLb(now.value)-hLb(then.value))*10)/10; out.push('Weight '+hLb(now.value)+' lb'+(d===0?', no change':' ('+(d>0?'up ':'down ')+Math.abs(d)+' lb)')); }
  return out;
}
/* the same comparison as rows for the Health tab → [{label, value, delta}]; delta is "+3.3 mi", "-14", "same" or '' */
function healthWeekRows(days,today){
  const a=healthWeekSum(days,today), b=healthWeekSum(days,healthYmdAdd(today,-7)), out=[];
  const n=function(v){ return Number(v).toLocaleString('en-US'); };
  const vs=function(x,y,unit,dec){ if(!y)return ''; const d=Math.round((x-y)*(dec?10:1))/(dec?10:1); return d===0?'same':(d>0?'+':'-')+n(Math.abs(d))+(unit||''); };
  if(a.workouts||b.workouts)out.push({label:'Workouts',value:String(a.workouts),delta:vs(a.workouts,b.workouts)});
  if(a.runMi||b.runMi)out.push({label:'Running',value:a.runMi+' mi',delta:vs(a.runMi,b.runMi,' mi',true)});
  if(a.strength||b.strength)out.push({label:'Strength sessions',value:String(a.strength),delta:vs(a.strength,b.strength)});
  if(a.kcal)out.push({label:'Active calories',value:n(a.kcal),delta:b.kcal?vs(a.kcal,b.kcal):''});
  if(a.avgSteps!=null)out.push({label:'Steps a day',value:n(a.avgSteps),delta:b.avgSteps!=null?vs(a.avgSteps,b.avgSteps):''});
  if(a.avgSleep!=null)out.push({label:'Sleep a night',value:healthFmtMin(a.avgSleep),delta:b.avgSleep!=null?(Math.abs(a.avgSleep-b.avgSleep)>=10?vs(a.avgSleep,b.avgSleep,' min'):'same'):''});
  const now=healthLatest(days,'weightKg',today,7), then=healthLatest(days,'weightKg',healthYmdAdd(today,-7),14);
  if(now&&then&&now.day!==then.day)out.push({label:'Weight',value:hLb(now.value)+' lb',delta:vs(hLb(now.value),hLb(then.value),' lb',true)});
  return out;
}
/* today's logged food against the Food plan → "Protein 142 / 170 g · Calories 1,850 / 2,100", or '' */
function healthFoodSay(day,plan){
  const f=day&&day.food; if(!f)return '';
  const bits=[]; const n=function(v){ return Number(v).toLocaleString('en-US'); };
  [['protein','Protein',' g'],['kcal','Calories',''],['carbs','Carbs',' g'],['fat','Fat',' g']].forEach(function(x){
    if(f[x[0]]==null&&!(plan&&plan[x[0]]))return;
    bits.push(x[1]+' '+n(f[x[0]]||0)+(plan&&plan[x[0]]?' / '+n(plan[x[0]]):'')+x[2]);
  });
  return bits.join(' · ');
}
/* how far along a training goal is, from what the phone recorded → {text, pct?}, or null when the phone has
   nothing that measures it. A distance ("half marathon", "run 5 miles") against the longest run; a weight change
   ("lose 10 pounds") against the weight when he set it; lifting, yoga, swims... by how often this week. */
const HEALTH_RACES=[[/\bultra ?marathon\b/,50000],[/\bhalf ?-?marathon\b/,21097.5],[/\bmarathon\b/,42195],[/\b10 ?k\b/,10000],[/\b5 ?k\b/,5000]];
function healthTraining(title,days,today,setYmd){
  const s=String(title||'').toLowerCase();
  const runs=function(){ return healthWorkouts(days,today,90).filter(function(w){ return w.type==='run'&&w.distM; }); };
  let target=null;
  HEALTH_RACES.some(function(r){ if(r[0].test(s)){ target=r[1]; return true; } return false; });
  const md=s.match(/\b(?:run|jog)\b[^\d]{0,20}(\d+(?:\.\d+)?)\s*(mi|miles?|km|k)\b/);
  if(!target&&md)target=/^mi/.test(md[2])?Number(md[1])*HEALTH_M_MI:Number(md[1])*1000;
  if(target){
    const best=runs().reduce(function(m,w){ return Math.max(m,w.distM); },0);
    const pct=Math.min(100,Math.round(100*best/target));
    return {text:best?'Longest run (90 days): '+hMi(best)+' of '+hMi(target)+' mi':'No runs with a distance yet',pct:pct};
  }
  const mw=s.match(/\b(lose|drop|gain|put on)\s+(\d+(?:\.\d+)?)\s*(lbs?|pounds?|kg|kilos?)\b/);
  if(mw){
    const goal=Number(mw[2])*(/^k/.test(mw[3])?KG_LB:1), losing=/lose|drop/.test(mw[1]);
    const ks=Object.keys(days).filter(function(d){ return days[d].weightKg&&d<=today; }).sort();
    if(!ks.length)return {text:'No weight readings yet'};
    const start=ks.find(function(d){ return d>=(setYmd||ks[0]); })||ks[0], first=hLb(days[start].weightKg), now=hLb(days[ks[ks.length-1]].weightKg);
    const moved=Math.round((losing?first-now:now-first)*10)/10;
    return {text:(losing?'Down ':'Up ')+Math.max(0,moved)+' of '+goal+' lb (now '+now+' lb)',pct:Math.max(0,Math.min(100,Math.round(100*moved/goal)))};
  }
  const kinds=[[/\b(bench|squat|deadlift|lift|lifting|strength|press|pull ?-?ups?|chin ?-?ups?|push ?-?ups?|muscle|stronger|gym|powerlift)/,'strength','strength session'],
    [/\b(run|running|jog)/,'run','run'],[/\byoga\b/,'yoga','yoga session'],[/\bswim/,'swim','swim'],[/\b(bike|cycling|ride)\b/,'bike','ride'],[/\bpilates\b/,'pilates','pilates session'],[/\bhike|hiking\b/,'hike','hike']];
  const k=kinds.find(function(x){ return x[0].test(s); });
  const a=healthWeekSum(days,today), b=healthWeekSum(days,healthYmdAdd(today,-7));
  if(k){ const n=a.byType[k[1]]||0, p=b.byType[k[1]]||0; return {text:n+' '+k[2]+(n===1?'':'s')+' in the last 7 days, '+p+' the 7 before'}; }
  if(/\b(work ?out|workouts?|in shape|fitter|cardio|exercise)\b/.test(s))return {text:a.workouts+' workout'+(a.workouts===1?'':'s')+' in the last 7 days, '+b.workouts+' the 7 before'};
  return null;
}
const HEALTH_TYPE_WORD={run:'Run',walk:'Walk',hike:'Hike',bike:'Ride',swim:'Swim',strength:'Strength',yoga:'Yoga',pilates:'Pilates',hiit:'HIIT',cardio:'Cardio',row:'Row',stairs:'Stairs',dance:'Dance',sport:'Sport',other:'Workout'};
// one workout as a line: "Run · 3.1 mi · 28m · 9:02 /mi · 310 kcal"
function healthWorkoutSay(w){
  const bits=[w.name&&w.type==='other'?w.name:HEALTH_TYPE_WORD[w.type]||'Workout'];
  if(w.distM)bits.push(hMi(w.distM)+' mi');
  bits.push(healthFmtMin(w.min));
  if(w.distM&&(w.type==='run'||w.type==='walk'||w.type==='hike')&&w.min){
    const sec=Math.round(w.min*60/(w.distM/HEALTH_M_MI)); // seconds a mile, rounded once so 9:59.98 reads 10:00
    if(sec>180&&sec<2400)bits.push(Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+' /mi');
  }
  if(w.reps)bits.push((w.sets?w.sets+' sets, ':'')+w.reps+' reps');
  if(w.kcal)bits.push(w.kcal+' kcal');
  return bits.join(' · ');
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={healthProfileOf:healthProfileOf,healthGoal:healthGoal,healthFrom:healthFrom,healthFromAll:healthFromAll,healthGoalWords:healthGoalWords,isHealthWord:isHealthWord,healthMet:healthMet,healthSay:healthSay,normHealth:normHealth,
    healthMergeDocs:healthMergeDocs,healthDue:healthDue,healthCutoff:healthCutoff,
    healthWeek:healthWeek,healthTarget:healthTarget,healthSleepWord:healthSleepWord,healthPct:healthPct,
    macroPlanClean:macroPlanClean,macroPlanUntil:macroPlanUntil,macroPlanDaysLeft:macroPlanDaysLeft,macroPlanSay:macroPlanSay,macroPlanMerge:macroPlanMerge,
    weightClean:weightClean,weightFromStore:weightFromStore,weightNewer:weightNewer,weightSay:weightSay,macroRowText:macroRowText,macroPlanNewer:macroPlanNewer,
    healthDayClean:healthDayClean,healthYmdAdd:healthYmdAdd,healthLatest:healthLatest,healthShownDay:healthShownDay,healthSeries:healthSeries,healthWorkouts:healthWorkouts,healthWeekSum:healthWeekSum,
    healthWeekSay:healthWeekSay,healthWeekRows:healthWeekRows,healthFoodSay:healthFoodSay,healthTraining:healthTraining,healthWorkoutSay:healthWorkoutSay};
}

/* ── the page: sync row, the phone's reads, ticking tasks off, Settings → Health, the Health tab ── */
// health totals never go up in the clear: the row is sealed with the personal list's key under its lookup id
// even when the lists are plain, which is also where it sits once they are encrypted. A device that can't
// encrypt keeps them to itself
function healthProfileOf(p,cryptoOk){
  return p&&p.url&&p.key&&p.syncKey&&cryptoOk?{url:p.url,key:p.key,syncKey:p.syncKey+':health',v2:true}:null;
}
function healthProfile(){
  const p=syncState.cfg&&syncState.cfg.personal;
  return validProfile(p)?healthProfileOf(p,syncCryptoOk()):null;
}
function healthDoc(){ return {v:1,days:state.health.days}; }
function mergeHealth(remoteDoc){
  const r=healthMergeDocs(state.health,remoteDoc);
  state.health=r.merged;
  return {changedLocal:r.changedLocal,changedRemote:r.changedRemote};
}

const HEALTH_AUTO_KEY='tasks.healthAuto.v1'; // task id → the day this ticked it off, so an untick by hand holds for that day
function healthAutoSkip(){ try{ return JSON.parse(localStorage.getItem(HEALTH_AUTO_KEY)||'{}')||{}; }catch(e){ return {}; } }
function healthAutoCheck(){
  const skip=healthAutoSkip(), cut=healthCutoff();
  Object.keys(skip).forEach(function(id){ if(typeof skip[id]!=='string'||skip[id]<cut)delete skip[id]; });
  const due=healthDue(state.tasks.slice(),state.health,healthYmd(new Date()),taskWs,skip);
  if(!due.length)return 0;
  due.forEach(function(x){ setDone(x.task,true); skip[x.task.id]=x.day; });
  try{ localStorage.setItem(HEALTH_AUTO_KEY,JSON.stringify(skip)); }catch(e){}
  touch();
  voiceToast(due.length===1?'Checked off "'+due[0].task.title+'": '+due[0].said+'.':'Checked off '+due.length+' tasks from your health totals.');
  return due.length;
}

const healthCap=function(){ const cap=window.Capacitor; return cap&&typeof cap.nativePromise==='function'&&cap.isPluginAvailable&&cap.isPluginAvailable('Health')?cap:null; };
// which store this phone has: Apple Health on an iPhone, Health Connect on Android
function healthIos(){ const cap=window.Capacitor; return !!(cap&&typeof cap.getPlatform==='function'&&cap.getPlatform()==='ios'); }
function healthStoreName(){ return healthIos()?'Apple Health':'Health Connect'; }
const HEALTH_ON_KEY='tasks.health.on';
function healthOn(){ try{ return localStorage.getItem(HEALTH_ON_KEY)==='1'; }catch(e){ return false; } }
function healthSetOn(v){ try{ if(v)localStorage.setItem(HEALTH_ON_KEY,'1'); else localStorage.removeItem(HEALTH_ON_KEY); }catch(e){} }
const healthRun={last:0,busy:false,noRowUntil:0}; // noRowUntil: sync.js waits after the database refused the :health row

// his weight on this device; the Health tab syncs it with the Food plan (healthWeightChanged)
const WEIGHT_KEY='health.weight.v1';
let healthWeightChanged=null, healthStatus=null; // healthStatus: the plugin's last status() (weight: may it read weight)
function healthWeight(){ try{ return weightClean(JSON.parse(localStorage.getItem(WEIGHT_KEY)||'null')); }catch(e){ return null; } }
function healthWeightKeep(w){ try{ if(w)localStorage.setItem(WEIGHT_KEY,JSON.stringify(w)); else localStorage.removeItem(WEIGHT_KEY); }catch(e){} }

// the phone: today and the days before it from the health store into state.health, then tick off what's reached
async function healthRead(days){
  const cap=healthCap(); if(!cap||!healthOn()||healthRun.busy)return false;
  healthRun.busy=true;
  try{
    const r=await cap.nativePromise('Health','read',{days:days||7});
    const now=Date.now(); let changed=false;
    (r&&Array.isArray(r.days)?r.days:[]).forEach(function(d){
      if(!d||!/^\d{4}-\d{2}-\d{2}$/.test(d.date))return;
      const prev=state.health.days[d.date]||{}, next=Object.assign({at:now},healthDayClean(d));
      if(healthDayKey(prev)!==healthDayKey(next)){ state.health.days[d.date]=next; changed=true; }
    });
    healthRun.last=now;
    if(changed){ healthPrune(state.health); persist(); }
    // a newer weigh-in than the one kept (or typed) becomes his weight
    const w=weightFromStore(r&&r.weight,healthStoreName()), had=healthWeight();
    if(w&&(!had||w.at>had.at)){ healthWeightKeep(w); if(healthWeightChanged)healthWeightChanged(); }
    if(!healthAutoCheck()&&state.activeTab==='health')renderHealth(); // a tick redraws through touch()
    healthDraw();
    return true;
  }finally{ healthRun.busy=false; }
}
// the store's own permission sheet, then the last 30 days. → the plugin's status, or null without a store
async function healthConnect(){
  const cap=healthCap(); if(!cap)return null;
  const s=await cap.nativePromise('Health','connect',{});
  healthStatus=s;
  if(s&&(s.steps||s.exercise||s.sleep)){ healthSetOn(true); await healthRead(30); }
  else healthSetOn(false);
  return s;
}

// Settings → Health's one line: today so far
function healthDraw(){
  const box=$('healthToday'); if(!box)return;
  const t=state.health.days[healthYmd(new Date())];
  if(!t){ box.textContent=''; return; }
  const parts=[];
  if(typeof t.steps==='number')parts.push(t.steps.toLocaleString('en-US')+' steps');
  if(typeof t.exerciseMin==='number')parts.push(healthFmtMin(t.exerciseMin)+' exercise');
  if(typeof t.sleepMin==='number')parts.push(healthFmtMin(t.sleepMin)+' sleep');
  const from=healthFromAll(t);
  box.textContent=parts.length?'Today so far: '+parts.join(' · ')+(from.length?', from '+from.join(', '):'')+(t.at?' (read '+new Date(t.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+')':''):'';
}

if(typeof document!=='undefined')(function(){
  const sec=$('healthSection'); if(!sec)return;
  const cap=healthCap();
  const status=$('healthStatus');
  const say=function(s){ status.textContent=s||''; };
  if(!cap){
    // the computer: it only sees what the phone synced
    $('healthPhone').hidden=true; $('healthDesk').hidden=false;
    sec.addEventListener('toggle',function(){ if(sec.open)healthDraw(); });
    healthDraw();
    return;
  }
  $('healthPhone').hidden=false; $('healthDesk').hidden=true;
  const on=$('healthOn'), manage=$('healthManage'), STORE=healthStoreName();
  $('healthOnText').textContent='Read steps, exercise and sleep from '+STORE;
  manage.textContent=healthIos()?'The Health app':'Health Connect settings';
  function show(s){
    on.checked=healthOn()&&!!(s&&s.granted);
    manage.hidden=!(s&&s.available==='yes'&&(s.steps||s.exercise||s.sleep));
    if(!s)return say('');
    if(s.available==='no')return say(STORE+' isn’t available on this phone.');
    if(s.available==='install')return say('Install or update Health Connect from Google Play.');
    if(!healthOn())return say('');
    if(!s.granted){
      const some=['steps','exercise','sleep'].filter(function(k){ return s[k]; });
      return say(some.length?'Reading '+some.join(' and ')+' only. Allow the rest in '+STORE+'.':'Romulus isn’t allowed to read '+STORE+'.');
    }
    say((healthProfile()?'Reading steps, exercise and sleep.':'Reading steps, exercise and sleep. On this phone only until sync is on.')+
      (healthIos()?' A number that stays blank wasn’t allowed: the Health app, Sharing, Apps, Romulus.':''));
  }
  function refresh(){ cap.nativePromise('Health','status',{}).then(function(s){
    const flip=!!(healthStatus&&healthStatus.more)!==!!(s&&s.more); // the tab's "Allow workouts..." button comes or goes
    healthStatus=s; show(s);
    if(flip&&state.activeTab==='health')renderHealth();
  }).catch(function(){ show(null); }); }
  on.addEventListener('change',async function(){
    const want=this.checked; this.disabled=true;
    try{
      if(!want){ healthSetOn(false); show(await cap.nativePromise('Health','status',{})); if(state.activeTab==='health')renderHealth(); return; }
      say('Reading the last 30 days…');
      show(await healthConnect());
      if(state.activeTab==='health')renderHealth();
    }catch(e){ healthSetOn(false); on.checked=false; say((e&&e.message)||'didn’t work'); }
    finally{ this.disabled=false; }
  });
  manage.addEventListener('click',function(){ cap.nativePromise('Health','openSettings',{}).catch(function(){}); });
  // coming back to the app is when new steps are likely; at most every 10 minutes, and every 30 while it's open
  const tick=function(){ if(healthOn()&&Date.now()-healthRun.last>10*60000)healthRead(7).catch(function(){}); };
  document.addEventListener('visibilitychange',function(){ if(!document.hidden){ refresh(); tick(); } });
  setTimeout(tick,6000); setInterval(tick,30*60000);
  refresh(); healthDraw();
})();
