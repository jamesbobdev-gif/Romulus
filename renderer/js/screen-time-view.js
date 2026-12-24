/* The Screen time tab: one day at a time, how long he was on his devices and doing what. The day's total, a strip
   of the day's 96 quarter hours colored by kind, the week as bars, the kinds, and each program, site or app with a
   menu to say what kind it is (his pick holds on every device). Under that, the switches: record on this
   computer (main/screen-time.js), let his own model look at the screen when a window's name isn't enough, or on
   an Android phone, read the phone's own app usage (ScreenTimePlugin.java). It is off until he turns it on.
   This file also collects what was recorded (every five minutes from a computer; the last two days from a phone
   when the app opens) and syncs it: its own row next to the personal list (':screen'), always sealed, like the
   health totals. The parts with no page in them are in screen-time.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists
   them; this one comes after sync.js, core.js and screen-time.js, and before init.js. */
'use strict';

const SCT_ON_KEY='tasks.screen.on', SCT_SHOTS_KEY='tasks.screen.shots';
const sctUi={day:null,status:null,phone:null,confirmClear:false,takes:0,busy:false,msg:''};
const sctRun={noRowUntil:0}; // sync.js waits after the database refused the ':screen' row
function sctOn(){ try{ return localStorage.getItem(SCT_ON_KEY)==='1'; }catch(e){ return false; } }
function sctShots(){ try{ return localStorage.getItem(SCT_SHOTS_KEY)==='1'; }catch(e){ return false; } }
function sctKeep(key,v){ try{ if(v)localStorage.setItem(key,'1'); else localStorage.removeItem(key); }catch(e){} }
function sctDesk(){ return window.desktop&&typeof window.desktop.screenTimeSet==='function'?window.desktop:null; }
function sctCap(){ const cap=window.Capacitor; return cap&&typeof cap.nativePromise==='function'&&cap.isPluginAvailable&&cap.isPluginAvailable('ScreenTime')?cap:null; }
function sctIsPhone(){ return !!window.Capacitor; }
// this device, as the record names it
function sctMe(){
  let name=''; try{ name=localStorage.getItem('tasks.deviceName')||''; }catch(e){}
  const phone=sctIsPhone();
  return {id:typeof window.deviceId==='function'?window.deviceId():'this-device',k:phone?'phone':'pc',n:name||(phone?'Phone':'Computer')};
}

/* ── sync: the ':screen' row, sealed with the personal list's key whatever the lists are (as health.js does) ── */
function screenProfile(){
  const p=typeof syncState!=='undefined'&&syncState.cfg&&syncState.cfg.personal;
  if(!p||!validProfile(p)||!syncCryptoOk()||Date.now()<sctRun.noRowUntil)return null;
  return {url:p.url,key:p.key,syncKey:p.syncKey+':screen',v2:true};
}
function screenDoc(){ return {v:1,days:state.screen.days,kinds:state.screen.kinds,cleared:state.screen.cleared}; }
function mergeScreen(remoteDoc){
  const r=sctMerge(state.screen,remoteDoc,Date.now());
  state.screen=r.merged;
  return {changedLocal:r.changedLocal,changedRemote:r.changedRemote};
}
function screenHas(){ return Object.keys(state.screen.days).length||Object.keys(state.screen.kinds).length||state.screen.cleared; }
// written down, without waking the whole sync for every few minutes of it
function sctSave(sync){
  if(state.loadFailed)return;
  if(sync)persist(); else store.save(currentDoc());
}

/* ── collecting ── */
// a computer: the minutes main has added up since the last time
async function sctTake(){
  const d=sctDesk(); if(!d||sctUi.busy)return;
  sctUi.busy=true;
  try{
    const r=await d.screenTimeTake(); sctUi.status=r;
    const me=sctMe(), now=Date.now(); let got=false;
    (r.samples||[]).forEach(function(s){ if(sctPut(state.screen,me,s.at,s.label,s.cat,s.sec,now))got=true; });
    if(got){ sctUi.takes++; sctSave(sctUi.takes%3===0); } // a sync every fifteen minutes of use
    if(state.activeTab==='screen')renderScreen();
  }catch(e){}
  finally{ sctUi.busy=false; }
}
// a phone: the last two days from Android's own list (it keeps them, so the app need not have been open)
async function sctPhoneRead(){
  const cap=sctCap(); if(!cap||!sctOn()||sctUi.busy)return;
  sctUi.busy=true;
  try{
    const st=await cap.nativePromise('ScreenTime','status',{}); sctUi.phone={allowed:!!(st&&st.allowed)};
    if(!sctUi.phone.allowed)return;
    const now=Date.now(), today=sctDayKeyOf(now), yest=sctAddDays(today,-1), from=new Date(now); from.setHours(0,0,0,0); from.setDate(from.getDate()-1);
    const r=await cap.nativePromise('ScreenTime','read',{from:from.getTime(),to:now});
    const spans=((r&&r.spans)||[]).map(function(x){
      const c=sctClassify({app:x.pkg,name:x.label,sys:x.sys}); if(!c)return null;
      return c.private?{label:SCT_PRIVATE,cat:'other',start:x.start,end:x.end}:{label:c.label,cat:c.cat,start:x.start,end:x.end};
    }).filter(Boolean);
    const me=sctMe(); let changed=false;
    [yest,today].forEach(function(day){ if(sctSetDay(state.screen,me,day,sctSlotsFrom(spans,day,state.screen.cleared),now))changed=true; });
    if(changed)sctSave(true);
  }catch(e){ sctUi.msg='Couldn’t read this phone’s app usage just now.'; }
  finally{ sctUi.busy=false; if(state.activeTab==='screen')renderScreen(); }
}
async function sctApply(){
  const d=sctDesk();
  if(d){ try{ sctUi.status=await d.screenTimeSet({on:sctOn(),shots:sctShots()}); }catch(e){} }
  if(state.activeTab==='screen')renderScreen();
}

/* ── the tab ── */
function screenEnter(){ sctUi.day=sctDayKeyOf(Date.now()); sctUi.confirmClear=false; sctUi.msg=''; if(sctDesk())sctTake(); else sctPhoneRead(); }
function sctDayLabel(day){
  const today=sctDayKeyOf(Date.now());
  if(day===today)return 'Today';
  if(day===sctAddDays(today,-1))return 'Yesterday';
  const p=day.split('-').map(Number);
  return new Date(p[0],p[1]-1,p[2]).toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'});
}
function sctClock(slot){ return new Date(2000,0,1,Math.floor(slot/4),(slot%4)*15).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}); }
function sctSwitch(label,note,on,onFlip){
  const row=el('label','sct-switch');
  const box=document.createElement('input'); box.type='checkbox'; box.checked=!!on;
  box.addEventListener('change',function(){ buzz('tap'); onFlip(box.checked); });
  const text=el('span','sct-switch-text'); text.appendChild(el('b',null,label)); if(note)text.appendChild(el('span',null,note));
  row.appendChild(box); row.appendChild(text);
  return row;
}
function renderScreen(){
  const view=$('screenView'); if(!view)return;
  const today=sctDayKeyOf(Date.now());
  if(!sctUi.day)sctUi.day=today;
  const day=sctUi.day, kinds=state.screen.kinds, t=sctDayTotals(state.screen.days[day],kinds);
  const any=Object.keys(state.screen.days).length>0;
  view.textContent='';

  // 1. the day
  const head=el('section','sct-card');
  const top=el('div','sct-head'), left=el('div');
  left.appendChild(el('div','sct-k',sctDayLabel(day)));
  left.appendChild(el('div','sct-v',t.total?sctTime(t.total):'Nothing recorded'));
  const parts=[]; if(t.pc)parts.push('Computer '+sctTime(t.pc)); if(t.phone)parts.push('Phone '+sctTime(t.phone));
  if(parts.length>1||(t.devices.length>1))left.appendChild(el('div','sct-sub',parts.join(' · ')));
  top.appendChild(left);
  const nav=el('div','sct-nav');
  const go=function(text,label,to,off){ const b=el('button',text==='today'?'ghost mono':'cal-nav',text); b.setAttribute('aria-label',label); b.disabled=!!off; b.addEventListener('click',function(){ sctUi.day=to; renderScreen(); }); return b; };
  if(day!==today)nav.appendChild(go('today','Back to today',today));
  nav.appendChild(go('‹','The day before',sctAddDays(day,-1)));
  nav.appendChild(go('›','The day after',sctAddDays(day,1),day>=today));
  top.appendChild(nav); head.appendChild(top);
  if(t.slots){
    const strip=el('div','sct-strip'); strip.setAttribute('role','img'); strip.setAttribute('aria-label','The day, a quarter of an hour at a time');
    t.slots.forEach(function(c,i){
      const cell=el('i'); if(c){ cell.style.background=SCT_COLORS[c]; cell.title=sctClock(i)+': '+sctCatName(c); }
      strip.appendChild(cell);
    });
    head.appendChild(strip);
    const ticks=el('div','sct-ticks mono'); [0,6,12,18].forEach(function(h){ ticks.appendChild(el('span',null,new Date(2000,0,1,h).toLocaleTimeString(undefined,{hour:'numeric'}))); });
    head.appendChild(ticks);
  }
  // the week this day is in, Monday first
  const d0=new Date(sctDayStartOf(day)), mon=sctAddDays(day,-((d0.getDay()+6)%7)), week=[];
  for(let i=0;i<7;i++){ const k=sctAddDays(mon,i); week.push({day:k,sec:sctDayTotals(state.screen.days[k],kinds).total}); }
  const wTop=Math.max.apply(null,week.map(function(w){ return w.sec; }).concat([1]));
  const bars=el('div','sct-week');
  week.forEach(function(w){
    const b=el('button','sct-bar'+(w.day===day?' on':'')); b.disabled=w.day>today;
    b.title=sctDayLabel(w.day)+': '+(w.sec?sctTime(w.sec):'nothing');
    const plot=el('span','sct-bar-plot'), fill=el('i'); fill.style.height=(w.sec?Math.max(4,w.sec/wTop*100):0)+'%'; plot.appendChild(fill);
    b.appendChild(plot); b.appendChild(el('span','mono',new Date(sctDayStartOf(w.day)).toLocaleDateString(undefined,{weekday:'narrow'})));
    b.addEventListener('click',function(){ sctUi.day=w.day; renderScreen(); });
    bars.appendChild(b);
  });
  head.appendChild(bars);
  const weekSec=week.reduce(function(s,w){ return s+w.sec; },0);
  if(weekSec)head.appendChild(el('div','sct-sub','This week: '+sctTime(weekSec)));
  view.appendChild(head);

  // 2. what kind of thing
  if(t.total){
    const kc=el('section','sct-card'); kc.appendChild(el('div','mono sct-label','What you were doing'));
    const rows=Object.keys(t.byCat).map(function(c){ return {c:c,sec:t.byCat[c]}; }).sort(function(a,b){ return b.sec-a.sec; });
    rows.forEach(function(r){
      const row=el('div','sct-row');
      const dot=el('i','sct-dot'); dot.style.background=SCT_COLORS[r.c]; row.appendChild(dot);
      row.appendChild(el('span','sct-name',sctCatName(r.c)));
      const track=el('span','sct-track'), fill=el('i'); fill.style.width=Math.max(2,r.sec/rows[0].sec*100)+'%'; fill.style.background=SCT_COLORS[r.c]; track.appendChild(fill); row.appendChild(track);
      row.appendChild(el('span','sct-amt',sctTime(r.sec)));
      kc.appendChild(row);
    });
    view.appendChild(kc);

    // 3. each program, site or app, with his say on what kind it is
    const tc=el('section','sct-card'); tc.appendChild(el('div','mono sct-label','Programs, sites and apps'));
    t.rows.slice(0,25).forEach(function(r){
      const row=el('div','sct-row thing');
      const dot=el('i','sct-dot'); dot.style.background=SCT_COLORS[r.cat]; row.appendChild(dot);
      row.appendChild(el('span','sct-name',r.label));
      if(r.label===SCT_PRIVATE)row.appendChild(el('span','sct-kind-fixed','passwords, banks, private windows'));
      else {
        const pick=document.createElement('select'); pick.className='sct-kind'; pick.setAttribute('aria-label','What '+r.label+' counts as');
        SCT_CATS.forEach(function(c){ const o=document.createElement('option'); o.value=c[0]; o.textContent=c[1]; if(c[0]===r.cat)o.selected=true; pick.appendChild(o); });
        pick.addEventListener('change',function(){ buzz('tap'); state.screen.kinds[r.label]=[pick.value,Date.now()]; sctSave(true); renderScreen(); });
        row.appendChild(pick);
      }
      row.appendChild(el('span','sct-amt',sctTime(r.sec)));
      tc.appendChild(row);
    });
    if(t.rows.length>25)tc.appendChild(el('p','sct-note','And '+(t.rows.length-25)+' more, a few minutes each.'));
    view.appendChild(tc);
  }

  // 4. the switches
  const set=el('section','sct-card'); set.appendChild(el('div','mono sct-label','Recording'));
  const desk=sctDesk(), st=sctUi.status;
  if(desk){
    if(st&&!st.can)set.appendChild(el('p','sct-note','Recording works on Windows and on a Mac. This computer still shows what your other devices recorded.'));
    else {
      set.appendChild(sctSwitch('Record on this computer','Four times a minute, while you are at it, Romulus notes the name of the program and window in front and files it under a kind. The window’s name itself is not kept.',sctOn(),function(v){ sctKeep(SCT_ON_KEY,v); sctApply(); }));
      if(sctOn()&&st&&st.titles)set.appendChild(sctSwitch('Let my own model look at the window when its name isn’t enough',
        st.model?'Only your own model is asked, never a cloud AI. It gets a small picture of that one window, answers with one word, and the picture is dropped. Never while a password manager, a bank, a sign-in page, a private window or Finance is in front.':'Needs your own model (Settings, Your own model). Until then, a window Romulus has no rule for counts as Browsing or Other.',
        sctShots()&&st.model,function(v){ sctKeep(SCT_SHOTS_KEY,v); sctApply(); }));
      if(sctOn()){
        const line=el('p','sct-state'+(st&&st.paused?' paused':''));
        line.appendChild(el('i','sct-live'));
        line.appendChild(document.createTextNode(st&&st.paused?'Paused. ':'Recording on this computer. '));
        const pb=el('button','ghost',st&&st.paused?'Resume':'Pause'); pb.addEventListener('click',async function(){ buzz('tap'); try{ sctUi.status=await desk.screenTimePause(!(st&&st.paused)); }catch(e){} renderScreen(); });
        line.appendChild(pb);
        set.appendChild(line);
        set.appendChild(el('p','sct-note','You can also pause it from the Romulus icon by the clock.'));
      }
    }
  } else if(sctCap()){
    const ok=sctUi.phone&&sctUi.phone.allowed;
    set.appendChild(sctSwitch('Count this phone','Romulus reads the phone’s own list of which app was open and when. It never sees the screen.',sctOn(),function(v){ sctKeep(SCT_ON_KEY,v); if(v)sctPhoneRead(); else renderScreen(); }));
    if(sctOn()&&sctUi.phone&&!ok){
      set.appendChild(el('p','sct-note','One switch left: allow “usage access” for Romulus in the phone’s settings, then come back.'));
      const b=el('button','btn-accent','Open the phone’s settings'); b.addEventListener('click',function(){ buzz('tap'); sctCap().nativePromise('ScreenTime','open',{}).catch(function(){}); });
      set.appendChild(b);
    } else if(sctOn()&&ok)set.appendChild(el('p','sct-state','Counting this phone.'));
  } else if(sctIsPhone()){
    set.appendChild(el('p','sct-note','An iPhone doesn’t let an app see which other apps you use, so this phone adds nothing of its own. It shows what your computers and an Android phone recorded.'));
  } else set.appendChild(el('p','sct-note','Recording happens in the Romulus app on a computer or an Android phone.'));
  if(sctUi.msg)set.appendChild(el('p','sct-note',sctUi.msg));
  set.appendChild(el('p','sct-note','With more than one device on, each quarter of an hour still counts once: a computer only records while you are using it, and time on two devices at once is shared between them, not added up. Between your devices it travels sealed'+(screenProfile()?'.':', once sync is on with encryption.')));
  if(any){
    const del=el('button','ghost sct-del',sctUi.confirmClear?'Yes, delete it on every device':'Delete everything recorded');
    del.addEventListener('click',function(){
      buzz('tap');
      if(!sctUi.confirmClear){ sctUi.confirmClear=true; renderScreen(); return; }
      // the minutes the computer has counted and not yet handed over were recorded before this too: taken and dropped
      const d=sctDesk(); if(d)d.screenTimeTake().catch(function(){ /* nothing was waiting, or recording is off */ });
      sctUi.confirmClear=false; state.screen={days:{},kinds:state.screen.kinds,cleared:Date.now()}; sctSave(true); renderScreen();
    });
    set.appendChild(del);
  }
  view.appendChild(set);
}
function sctDayStartOf(day){ const p=day.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]).getTime(); }

if(typeof window!=='undefined'&&typeof document!=='undefined'&&document.getElementById('screenView')){
  // start-up: tell the computer what he chose here, then collect every five minutes; a phone reads when it comes to the front
  setTimeout(function(){
    if(sctFold(state.screen,Date.now()))sctSave(false);
    if(sctDesk()){
      sctApply();
      setInterval(sctTake,5*60000);
      if(window.desktop.onScreenTimeChanged)window.desktop.onScreenTimeChanged(function(s){ sctUi.status=s; if(state.activeTab==='screen')renderScreen(); });
    } else if(sctCap()){
      sctPhoneRead();
      document.addEventListener('visibilitychange',function(){ if(!document.hidden)sctPhoneRead(); });
      setInterval(function(){ if(!document.hidden)sctPhoneRead(); },15*60000);
    }
  },4000);
}
