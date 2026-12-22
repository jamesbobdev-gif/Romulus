/* School: course calendar links brought into the School list, the weekly class sweep, tidying the list after an import,
   and the saved school links in Settings. Split from wiring.js; loads after wiring-log.js and just before wiring.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* Course calendars: Blackboard / D2L iCal links → School list (desktop only; the links stay in its
   config). Each item keeps its id (from the feed's own UID), so a re-import never adds copies. What the
   feed last said per item is remembered here, so: a deadline the teacher moves is followed unless he set
   his own date; one he deleted (or finished and cleared) isn't brought back; one the school takes down comes off;
   one gone two days past its deadline (school-overdue.js) comes back if the school puts it on a day to come. */
async function importCourseFeeds(){
  if(!window.desktop||!window.desktop.feedsFetch)return null;
  const r=await window.desktop.feedsFetch();
  const seen=feedSeenRead(); // what the feed last said per item (school-overdue.js, which reads it too)
  const ws=schoolConfigured()?'school':'personal';
  const byId={}; state.tasks.forEach(function(t){ byId[t.id]=t; });
  const tombed={}; state.tombstones.forEach(function(x){ tombed[x.id]=1; });
  const norm=function(s){ return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(); };
  const today=formatDate(new Date());
  let added=0, moved=0, sited=0;
  r.items.forEach(function(e){
    const was=seen[e.id], now=e.due+' '+(e.dueTime||'');
    seen[e.id]=now;
    const t=byId[e.id];
    if(t){
      if(e.source&&t.ws==='school'&&t.site!==e.source){ t.site=e.source; sited++; } // which school site it's on (agent/course-sites.js)
      if(e.wrongTag&&t.tag===e.wrongTag){ t.tag=null; sited++; } // a department name the feed once gave as its class
      if(was&&was!==now&&!t.done&&(t.due+' '+(t.dueTime||''))===was){ t.due=e.due; t.dueTime=e.dueTime; moved++; }
      return;
    }
    // taken off once its deadline was two days gone (the sweep in school-overdue.js, or by hand), and the school has
    // since put it on a day to come (a quiz reopened): it's back on
    if(tombed[e.id]&&was&&was!==now&&e.due>=today&&pastSaving(schoolDeadline(null,was),new Date()))state.tombstones=state.tombstones.filter(function(x){ return x.id!==e.id; });
    else if(was||tombed[e.id])return;
    // he already put it on a list himself: same day, same name
    if(state.tasks.some(function(x){ return x.due===e.due&&norm(x.title)===norm(e.title); }))return;
    const n={id:e.id,title:e.title,done:false,due:e.due,dueTime:e.dueTime,tag:e.course||null,ws:ws,subs:[],googleEventId:null,created:Date.now()};
    if(ws==='school'){ n.kind=e.kind; n.notes=[e.notes,e.url].filter(Boolean).join('\n\n')||null; if(e.source)n.site=e.source; }
    state.tasks.push(n); added++;
  });
  try{ localStorage.setItem(FEED_SEEN_KEY,JSON.stringify(seen)); }catch(e){}
  /* gone from the school's calendar (the teacher deleted it, or put it back up as a new entry): an upcoming one
     he hasn't touched (no date of his own, no steps, no plan) comes off. Only when every link answered in full,
     so a feed that hiccups never empties the list */
  const live={}; r.items.forEach(function(e){ live[e.id]=1; });
  const vanished=r.complete?state.tasks.filter(function(t){
    return /^ics-/.test(t.id)&&!live[t.id]&&seen[t.id]&&!t.done&&t.due&&t.due>=today&&
      (t.due+' '+(t.dueTime||''))===seen[t.id]&&!(t.subs&&t.subs.length)&&!t.plan;
  }).map(function(t){ return t.id; }):[];
  const tidy=tidySchool(r,vanished);
  if(added||moved||sited||tidy.merged||tidy.labeled||tidy.removed||tidy.gone)touch();
  ensureClassSweep(Array.from(new Set(r.items.map(function(e){ return e.source; }).filter(Boolean))));
  return {added:added,moved:moved,count:r.items.length,errors:r.errors,tidy:tidy};
}
/* The class sweep (agent/class-sweep.js): once a week the local model goes through every class on Blackboard /
   D2L and brings back the work the calendar links miss (a class run from Connect or a syllabus never shows
   up on them). Its finds come in here, the way calendar items do: each keeps its id ("bbs-…", from the class
   and the name), a date the course moves is followed unless he set his own, one he deleted isn't brought
   back, and one the calendar or he already has (same class or none, a day apart, same name give or take)
   isn't added again; an untagged calendar item it matches gets the class instead. */
const SWEEP_SEEN_KEY='tasks.sweepSeen';
function importClassItems(items){
  if(!Array.isArray(items)||!items.length)return {added:0,moved:0,labeled:0};
  let seen={}; try{ seen=JSON.parse(localStorage.getItem(SWEEP_SEEN_KEY)||'{}')||{}; }catch(e){}
  const ws=schoolConfigured()?'school':'personal';
  const tombed={}; state.tombstones.forEach(function(x){ tombed[x.id]=1; });
  let added=0, moved=0, labeled=0;
  items.forEach(function(e){
    if(!e||!/^bbs-[0-9a-f]{20}$/.test(String(e.id||''))||!e.title||!e.course)return;
    const was=seen[e.id], now=(e.due||'')+' '+(e.dueTime||'');
    seen[e.id]=now;
    const t=state.tasks.find(function(x){ return x.id===e.id; });
    if(t){
      if(was!=null&&was!==now&&!t.done&&((t.due||'')+' '+(t.dueTime||''))===was){ t.due=e.due||null; t.dueTime=e.dueTime||null; moved++; }
      return;
    }
    if(tombed[e.id]||was!=null)return;
    const twin=state.tasks.find(function(x){
      if(taskWs(x)!=='school'&&x.ws!=='school'&&!(x.tag&&x.tag===e.course))return false;
      if(x.tag&&x.tag!==e.course)return false;
      if(!!x.due!==!!e.due||(x.due&&Math.abs((new Date(x.due+'T12:00')-new Date(e.due+'T12:00'))/864e5)>1))return false;
      return sameAssignment(x.title,e.title);
    });
    if(twin){ if(!twin.tag){ twin.tag=e.course; labeled++; } return; }
    const n={id:e.id,title:e.title,done:false,due:e.due||null,dueTime:e.dueTime||null,tag:e.course,ws:ws,subs:[],googleEventId:null,created:Date.now()};
    if(ws==='school'){ n.kind=e.kind||'regular'; n.notes=[e.notes,e.url].filter(Boolean).join('\n\n')||null; if(e.source)n.site=e.source; }
    state.tasks.push(n); added++;
  });
  try{ localStorage.setItem(SWEEP_SEEN_KEY,JSON.stringify(seen)); }catch(e){}
  if(added||moved||labeled)touch();
  return {added:added,moved:moved,labeled:labeled};
}
/* Work the sweep saw turned in on the class site ("1 / 1" attempts, Submitted): its open School item is checked
   off, and an Agent task made from it. Same class (or none), same name give or take, within a day when both
   have dates. Each is checked off once: if he opens it again, a later sweep leaves it alone. */
const SWEEP_DONE_KEY='tasks.sweepDone';
// the kind of work a title names: a quiz is never its homework twin ("Quiz: Star Life and Death" / "Homework: …")
function workKind(s){ const m=String(s||'').toLowerCase().match(/\b(quiz|homework|hw|test|exam|midterm|final|discussion|reply|assignment|worksheet|lab|project|essay|paper)\b/); return m?(m[1]==='hw'?'homework':m[1]):null; }
function markClassDone(items){
  if(!Array.isArray(items)||!items.length)return {checked:0,titles:[]};
  let already={}; try{ already=JSON.parse(localStorage.getItem(SWEEP_DONE_KEY)||'{}')||{}; }catch(e){}
  const checked=[];
  items.forEach(function(e){
    if(!e||!e.course||!e.title)return;
    const t=state.tasks.find(function(x){
      if(x.done||already[x.id])return false;
      if(x.ws!=='school'&&!(taskWs(x)==='agent'&&x.fromWs==='school'))return false;
      if(x.tag&&x.tag!==e.course)return false;
      if(e.due&&x.due&&Math.abs((new Date(x.due+'T12:00')-new Date(e.due+'T12:00'))/864e5)>1)return false;
      const a=workKind(x.title), b=workKind(e.title);
      if(a&&b&&a!==b)return false;
      return sameAssignment(x.title,e.title);
    });
    if(!t)return;
    already[t.id]=Date.now(); setDone(t,true); checked.push((t.tag?t.tag+': ':'')+t.title);
  });
  try{ localStorage.setItem(SWEEP_DONE_KEY,JSON.stringify(already)); }catch(e){}
  if(checked.length)touch();
  return {checked:checked.length,titles:checked};
}
/* the sweep's task: one, made once on a computer with a course calendar and a local model (the same id
   everywhere, so two computers don't make two). Every Sunday morning; delete it and it stays gone */
function ensureClassSweep(hosts){
  if(typeof localStat==='undefined'||!localStat||!localStat.model)return;
  if(state.tasks.some(function(x){ return x.id==='class-sweep'; })||state.tombstones.some(function(x){ return x.id==='class-sweep'; }))return;
  const schools=(hosts||[]).filter(function(h){ return /blackboard|d2l|brightspace/i.test(h); });
  if(!schools.length)return;
  const repeat={every:'week',day:0,at:'07:00'};
  const t={id:'class-sweep',classSweep:true,title:'Check my classes for work the school calendar misses',done:false,due:null,dueTime:null,tag:null,ws:'agent',subs:[],googleEventId:null,
    created:Date.now(),status:'queued',note:null,reply:null,options:null,history:[],lane:'local',repeat:repeat,nextRun:nextRepeatAt(repeat,Date.now()),
    notes:'My classes are on: '+schools.map(function(h){ return 'https://'+h+(/blackboard/i.test(h)?'/ultra/course':'/d2l/home'); }).join(' and ')};
  agentSay(t,'sys','Weekly class sweep: '+localModelName()+' goes through every class on your course sites and adds the work your school calendar link misses to your School list. Runs now, then every Sunday at 7:00 AM.');
  state.tasks.push(t); touch();
}
/* Tidy the School list after each import, so each assignment is there once and labeled with its course:
   - course names and loose codes as tags ("Astronomy", "ecn322") become the code ("PHYS 1010", "ECN 322");
     a title that starts with the code gives the tag, and the code comes off the title (the chip shows it)
   - a task added by hand (or by Claude) that the course calendar also has, same course, within a day, same
     name give or take ("ECN 322 Homework 3" / "Homework 3"), is folded into the calendar one: its course,
     type, notes and plan carry over and the hand-made copy goes. Two calendar items are never merged:
     the school lists them separately, so they're separate things ("Chapter 19" / "Ch 19: Reading …")
   - Blackboard's feed doesn't say the course, but it numbers one course's items in a run, so a calendar item
     gets the course of its tagged neighbours: tag one "Ch 3 Quiz" and the rest of that class follows
   - "… - Available" / extra "Availability Ends" entries (no longer imported) are taken off if untouched */
const COURSE_RX=/^\s*([A-Za-z]{2,5})[ -]?(\d{3,4}[A-Za-z]?)\b/;
function courseTag(s){ const m=String(s||'').match(/^\s*([A-Za-z]{2,5})[ -]?(\d{3,4}[A-Za-z]?)\s*$/); return m?m[1].toUpperCase()+' '+m[2].toUpperCase():null; }
function schoolWords(title){
  const s=String(title||'').toLowerCase().replace(/&/g,' and ').replace(/\bch\b\.?/g,'chapter').replace(/\bhw\b/g,'homework')
    .replace(/\b[a-z]{2,5}[ -]?\d{3,4}[a-z]?\b/g,' ').replace(/\bsec(tion)?\.?\s*\d+/g,' ').replace(/[^a-z0-9]+/g,' ');
  const skip={the:1,a:1,an:1,and:1,of:1,assignment:1,proctored:1,due:1};
  return new Set(s.split(' ').filter(function(w){ return w&&!skip[w]; }));
}
function sameAssignment(a,b){
  const A=schoolWords(a), B=schoolWords(b);
  const nums=function(S){ return Array.from(S).filter(function(w){ return /^\d+$/.test(w); }).sort().join(','); };
  if(nums(A)!==nums(B))return false; // Homework 3 is never Homework 4
  const small=A.size<=B.size?A:B, big=small===A?B:A;
  let common=0; small.forEach(function(w){ if(big.has(w))common++; });
  if(small.size>=2&&common===small.size)return true;
  return common>=2&&common/(A.size+B.size-common)>=0.6;
}
function tidySchool(r,vanished){
  const out={merged:0,labeled:0,removed:0,gone:0};
  const daysApart=function(a,b){ return Math.abs((new Date(a+'T12:00')-new Date(b+'T12:00'))/864e5); };
  const drop=function(t){
    if(t.googleEventId&&window.desktop&&window.desktop.gcalDeleteEvent)window.desktop.gcalDeleteEvent(t.googleEventId,t.calRef);
    state.tasks=state.tasks.filter(function(x){ return x.id!==t.id; }); state.expanded.delete(t.id);
    state.tombstones.push({id:t.id,deletedAt:Date.now()});
  };
  // 1. entries the feed no longer counts as assignments
  const gone={}; (r.dropped||[]).forEach(function(id){ gone[id]=1; });
  state.tasks.filter(function(t){ return gone[t.id]&&!t.done&&!(t.subs&&t.subs.length); }).forEach(function(t){ drop(t); out.removed++; });
  // and those no longer on the school's calendar at all (importCourseFeeds picked them)
  (vanished||[]).forEach(function(id){ const t=state.tasks.find(function(x){ return x.id===id; }); if(t){ drop(t); out.gone++; } });
  const school=function(){ return state.tasks.filter(function(t){ return taskWs(t)==='school'&&!t.done; }); };
  // 2. course names → codes, learned from the feeds ("PHYS-1010-…-Astronomy-…" → astronomy = PHYS 1010)
  const alias={};
  r.items.forEach(function(e){ if(e.course&&courseTag(e.course)&&e.courseName)alias[e.courseName.toLowerCase()]=courseTag(e.course); });
  const label=function(t,tag){ if(tag&&t.tag!==tag){ t.tag=tag; out.labeled++; } };
  // every task's tag, done ones and other lists too, or a stale "Astronomy" chip sits beside "PHYS 1010"
  state.tasks.forEach(function(t){
    const raw=String(t.tag||'').trim();
    if(raw)label(t,courseTag(raw)||alias[raw.toLowerCase()]||raw);
  });
  school().forEach(function(t){
    const m=String(t.title||'').match(COURSE_RX);
    const code=m&&courseTag(m[1]+' '+m[2]);
    if(code&&(!t.tag||t.tag===code)){
      label(t,code);
      const rest=t.title.slice(m[0].length).replace(/^\s*[-–:]\s*/,'').replace(/^Sec(?:tion)?\.?\s*\d+\s*[-–:]\s*/i,'').replace(/(.{3,})\s+[-–]\s+Assignment$/i,'$1').trim();
      if(rest.length>=3){ t.title=rest; out.labeled++; }
    }
    // "Exam Reflection Assignment" was once filed as an exam
    if(t.kind==='exam'&&/\b(reflection|review|wrapper|corrections?|prep|practice)\b/i.test(t.title)){ t.kind='regular'; out.labeled++; }
  });
  // 3. hand-made copies of calendar items: within a day; or, same course and exactly the same name, within
  // a week (a date typed in by hand that's off; the calendar's date wins). Run again once step 4 has
  // labeled more calendar items, for that second kind
  const same=function(a,b){ return Array.from(schoolWords(a)).sort().join(' ')===Array.from(schoolWords(b)).sort().join(' '); };
  const fold=function(){ const feedTasks=school().filter(function(t){ return /^ics-/.test(t.id); });
  school().filter(function(t){ return !/^ics-/.test(t.id)&&t.due; }).forEach(function(h){
    const hits=feedTasks.filter(function(f){
      if(!f.due)return false;
      const gap=daysApart(f.due,h.due);
      return (gap<=1&&(!f.tag||!h.tag||f.tag===h.tag)&&sameAssignment(f.title,h.title))||(gap<=7&&f.tag&&f.tag===h.tag&&same(f.title,h.title));
    });
    if(!hits.length)return;
    hits.forEach(function(f){
      if(!f.tag&&h.tag)f.tag=h.tag;
      if(schoolKind(f)==='regular'&&schoolKind(h)!=='regular')f.kind=h.kind;
      if(h.notes&&String(f.notes||'').indexOf(h.notes)<0)f.notes=h.notes+(f.notes?'\n\n'+f.notes:'');
      if(!f.plan&&h.plan){ f.plan=h.plan; f.planSet=h.planSet; }
      if(h.subs&&h.subs.length)f.subs=(f.subs||[]).concat(h.subs);
    });
    // one match: keep whichever name says more ("Homework: Gas Giants, Rings, and Moons" over "Homework: Gas Giants")
    if(hits.length===1&&schoolWords(h.title).size>schoolWords(hits[0].title).size)hits[0].title=h.title;
    drop(h); out.merged++;
  }); };
  // 4. Blackboard: untagged items take the course of their numbered neighbours (when they all agree)
  const bbNum=function(uid){ const m=String(uid||'').match(/GradableItem-_(\d+)_/); return m?+m[1]:null; };
  const num={}; r.items.forEach(function(e){ const n=bbNum(e.uid); if(n!=null)num[e.id]=n; });
  const spread=function(){ const known=school().filter(function(t){ return t.tag&&num[t.id]!=null&&courseTag(t.tag); });
  school().filter(function(t){ return !t.tag&&num[t.id]!=null; }).forEach(function(t){
    const near={}; known.forEach(function(k){ if(Math.abs(num[k.id]-num[t.id])<=25)near[k.tag]=1; });
    const tags=Object.keys(near); if(tags.length===1)label(t,tags[0]);
  }); };
  fold(); spread(); fold();
  return out;
}
if(window.desktop&&window.desktop.feedsFetch){
  // each saved school link is a row with Remove, like the accounts above it; adding is the School choice in the picker
  const feedsDraw=function(urls){
    urls=urls||[];
    const box=$('feedsList'); box.innerHTML='';
    $('feedsSection').hidden=!urls.length;
    urls.forEach(function(u){
      let host=u; try{ host=new URL(u).hostname; }catch(e){}
      const el=document.createElement('div'); el.className='cal-acct';
      el.innerHTML='<div class="cal-acct-head"><b>'+escapeHtml(host)+'</b><span class="mono">School due dates</span><button class="ghost mono danger" data-remove>Remove</button></div>';
      el.querySelector('[data-remove]').addEventListener('click',async function(){
        if(this.dataset.armed!=='1'){ this.dataset.armed='1'; this.textContent='Remove?'; return; }
        const left=urls.filter(function(x){ return x!==u; });
        try{
          const s=await window.desktop.feedsSave(left);
          if(!s.ok){ $('feedsStatus').textContent=s.error; return; }
          $('feedsStatus').textContent='';
          feedsDraw(left);
          if(left.length)$('feedsStatus').textContent=feedsSay(await importCourseFeeds());
        }catch(e){ $('feedsStatus').textContent='couldn’t remove: '+e.message; }
      });
      box.appendChild(el);
    });
  };
  window.feedsDraw=feedsDraw;
  window.desktop.feedsGet().then(feedsDraw).catch(function(){});
  const feedsSay=function(r){
    if(!r)return '';
    const d=r.tidy||{};
    const parts=[r.count+' upcoming'+(r.added?', '+r.added+' added':'')+(r.moved?', '+r.moved+' moved':'')+
      (d.merged?', '+d.merged+' duplicates merged':'')+(d.removed?', '+d.removed+' extras removed':'')+(d.gone?', '+d.gone+' no longer listed removed':'')+(d.labeled?', labels fixed':'')];
    return parts.concat(r.errors).join(' · ');
  };
  // a little after start (sync has loaded the lists by then), then every 3 hours
  const feedsTick=function(){ importCourseFeeds().then(function(r){ if(r&&(r.added||r.moved||r.errors.length||(r.tidy&&(r.tidy.merged||r.tidy.removed||r.tidy.labeled||r.tidy.gone))))$('feedsStatus').textContent=feedsSay(r); }).catch(function(){}); };
  setTimeout(feedsTick,20000); setInterval(feedsTick,3*60*60*1000);
}
