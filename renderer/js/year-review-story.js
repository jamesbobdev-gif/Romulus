/* Year in review, the story: the year told one full screen at a time before the page of numbers
   (year-review-view.js), the way Spotify Wrapped does it: one big moment per screen in its own color, numbers
   that count up, bars that grow, a name for the kind of year it was (yearPersona in year-review.js), and one
   last screen with the whole year at a glance, fireworks going off behind it. Each screen is a tall card (the whole screen on a phone) in a
   flat, loud pair of colors with big shapes that pop in; the card's look is all in year-review.css (.yrs). It moves on by itself; tap the right side to go on, the left to
   go back, hold to pause, and Skip (or Esc) drops to the numbers. With "reduce motion" on, nothing moves and
   it waits for a tap. Money screens show only with made-up data or with Finance already unlocked, hidden from
   screenshots like the page's own money cards, and the story closes if Finance locks.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const yrStory={ open:false, slides:[], i:0, root:null, card:null, stage:null, segs:[], prev:null, next:null, raf:0, elapsed:0, last:0, paused:false, downAt:0, money:false };
const YRS_MS=7000; // how long one screen stays

// a tick on the phone (core.js buzz)
function yrsBuzz(kind){ if(typeof buzz==='function')buzz(kind); }
function yrsCalm(){ return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches; }
// one line of a screen; they come in one after another
function yrsLine(slide,cls,text){ const n=el('div','yrs-in '+cls,text); n.style.setProperty('--i',slide.childElementCount); slide.appendChild(n); return n; }
// a number that counts up when its screen comes on
function yrsCount(slide,cls,to,fmt){ const n=yrsLine(slide,cls+' yrs-count',(fmt||yrNum)(to)); n._count={to:to,fmt:fmt||yrNum}; return n; }
function yrsCols(slide,vals,labels){
  const top=Math.max.apply(null,vals.concat([1])), peak=vals.indexOf(Math.max.apply(null,vals));
  const box=yrsLine(slide,'yrs-cols');
  vals.forEach(function(v,i){
    const col=el('span','yrs-col'+(i===peak&&v>0?' peak':'')), bar=el('i');
    bar.style.height=(v>0?Math.max(3,v/top*100):0)+'%'; bar.style.setProperty('--i',i);
    col.appendChild(bar); col.appendChild(el('b',null,labels[i])); box.appendChild(col);
  });
}
// a numbered list, biggest first: rows of {name, value}
function yrsRank(slide,rows){
  const box=yrsLine(slide,'yrs-rank');
  rows.forEach(function(r,i){
    const row=el('div','yrs-rank-row'); row.style.setProperty('--i',i);
    row.appendChild(el('span','yrs-rank-n',String(i+1))); row.appendChild(el('span','yrs-rank-name',r.name)); row.appendChild(el('span','yrs-rank-v',r.value));
    box.appendChild(row);
  });
}

/* the screens for one year. d: { y, soFar, t (tasksYear), a (agentYear), hr (hoursYear), sc (screenYear), m (moneyYear or null), cur, persona }
   → [{tone, el}] */
function yrStorySlides(d){
  const out=[], t=d.t, a=d.a, hr=d.hr, m=d.m, y=d.y;
  const add=function(tone,fill){ const s=el('div','yrs-slide'); fill(s); out.push({tone:tone,el:s}); };
  const wd=t.byWeekday.indexOf(Math.max.apply(null,t.byWeekday));
  const month=t.busiestMonth>=0?YR_MONTH_NAMES[t.busiestMonth]:'';

  add('ink',function(s){
    yrsLine(s,'yrs-eyebrow','Romulus presents');
    yrsLine(s,'yrs-huge',String(y));
    yrsLine(s,'yrs-line',d.soFar?'Your year so far.':'Your year, looked back on.');
    yrsLine(s,'yrs-small',yrsCalm()?'Tap the right side to go on, the left to go back.':'Tap to go on. Hold to pause.');
  });
  out[0].roll=String(y);
  add('blue',function(s){
    yrsLine(s,'yrs-eyebrow',d.soFar?'Since January 1':'In twelve months');
    yrsCount(s,'yrs-huge',t.total);
    yrsLine(s,'yrs-line',(t.total===1?'thing':'things')+' checked off, on '+yrPlural(t.activeDays,'day')+'.');
    if(t.lastYear&&!d.soFar){
      const ch=Math.round((t.total-t.lastYear)/t.lastYear*100);
      yrsLine(s,'yrs-small',ch===0?'Exactly as many as in '+(y-1)+'.':Math.abs(ch)+'% '+(ch>0?'more':'fewer')+' than in '+(y-1)+'.');
    }
  });
  if(month)add('ember',function(s){
    yrsLine(s,'yrs-eyebrow','Your busiest month');
    yrsLine(s,'yrs-big',month);
    yrsCols(s,t.byMonth,YR_MONTH_NAMES.map(function(n){ return n.slice(0,1); }));
    yrsLine(s,'yrs-line',yrPlural(t.byMonth[t.busiestMonth],'thing')+' done in '+month+' alone.');
  });
  if(t.streak.days>=3)add('green',function(s){
    yrsLine(s,'yrs-eyebrow','Your best run');
    yrsCount(s,'yrs-huge',t.streak.days);
    yrsLine(s,'yrs-line','days in a row, '+yrDayText(t.streak.from)+' to '+yrDayText(t.streak.to)+'.');
    if(t.bestDay&&t.bestDay.count>1)yrsLine(s,'yrs-small','Your biggest single day was '+yrDayText(t.bestDay.day)+': '+t.bestDay.count+' done.');
  });
  else if(t.bestDay&&t.bestDay.count>1)add('green',function(s){
    yrsLine(s,'yrs-eyebrow','Your biggest day');
    yrsLine(s,'yrs-big',yrDayText(t.bestDay.day));
    yrsLine(s,'yrs-line',t.bestDay.count+' things done in one day.');
  });
  add('violet',function(s){
    yrsLine(s,'yrs-eyebrow','Your day of the week');
    yrsLine(s,'yrs-big',YR_DAYS[wd]+'s');
    yrsCols(s,t.byWeekday,YR_DAYS.map(function(n){ return n.slice(0,1); }));
    yrsLine(s,'yrs-line','More got done on '+YR_DAYS[wd]+'s than any other day.');
    if(t.peakHour>=0)yrsLine(s,'yrs-small','And your best hour was around '+new Date(2000,0,1,t.peakHour).toLocaleTimeString(undefined,{hour:'numeric'})+'.');
  });
  const lists=YR_LISTS.filter(function(k){ return t.byList[k]; }).map(function(k){ return {name:YR_LIST_NAMES[k],n:t.byList[k]}; }).sort(function(x,z){ return z.n-x.n; });
  if(lists.length>1||t.topTags.length)add('gold',function(s){
    if(t.topTags.length){
      yrsLine(s,'yrs-eyebrow','Your top tags');
      yrsRank(s,t.topTags.map(function(g){ return {name:'#'+g.name,value:yrNum(g.count)}; }));
      yrsLine(s,'yrs-small',lists[0].name+' was your biggest list: '+Math.round(lists[0].n/t.total*100)+'% of everything you did.');
    } else {
      yrsLine(s,'yrs-eyebrow','Where it got done');
      yrsRank(s,lists.map(function(l){ return {name:l.name,value:yrNum(l.n)}; }));
    }
  });
  if(a.answers)add('blue',function(s){
    yrsLine(s,'yrs-eyebrow','The Agent');
    yrsCount(s,'yrs-huge',a.answers);
    yrsLine(s,'yrs-line',(a.answers===1?'answer':'answers')+' across '+yrPlural(a.tasks,'task')+'.');
    const bits=[];
    if(a.byWho[0])bits.push(yrWho(a.byWho[0].name)+' wrote the most: '+yrNum(a.byWho[0].count)+'.');
    if(a.local)bits.push(Math.round(a.local/a.answers*100)+'% never left your own computers.');
    if(bits.length)yrsLine(s,'yrs-small',bits.join(' '));
  });
  if(hr.total)add('green',function(s){
    yrsLine(s,'yrs-eyebrow','Hours');
    yrsCount(s,'yrs-huge',hr.total);
    yrsLine(s,'yrs-line','hours logged on '+yrPlural(hr.days,'day')+'.');
    const kinds=[['School',hr.byKind.school],['Work',hr.byKind.work]].filter(function(k){ return k[1]; });
    if(kinds.length>1)yrsLine(s,'yrs-small',kinds.map(function(k){ return k[0]+' '+yrNum(k[1])+' h'; }).join(' · '));
  });
  if(m&&(m.in||m.out))add('ink',function(s){
    const whole=function(v){ return finMoney(Math.round(v),d.cur).replace(/\.00$/,''); };
    yrsLine(s,'yrs-eyebrow','Money');
    yrsCount(s,'yrs-big',Math.abs(m.net),whole);
    yrsLine(s,'yrs-line',m.net>=0?'kept: what came in minus what went out.':'more went out than came in.');
    if(m.places[0])yrsLine(s,'yrs-small','You spent the most at '+m.places[0].name+': '+whole(m.places[0].total)+'.');
  });
  if(d.persona)add('ember',function(s){
    yrsLine(s,'yrs-eyebrow','The kind of year it was');
    yrsLine(s,'yrs-big',d.persona.name);
    yrsLine(s,'yrs-line',d.persona.line);
  });
  // screen time, last before the year at a glance: the hours on his devices and what they went to (screen-time.js)
  const sc=d.sc;
  if(sc&&sc.total){
    add('violet',function(s){
      yrsLine(s,'yrs-eyebrow','Screen time');
      yrsCount(s,'yrs-huge',sc.total);
      yrsLine(s,'yrs-line','hours on your devices, about '+sc.perDay+' a day.');
      yrsCols(s,sc.byMonth,YR_MONTH_NAMES.map(function(n){ return n.slice(0,1); }));
      if(sc.byCat[0])yrsLine(s,'yrs-small','Most of it went to '+sc.byCat[0].name.toLowerCase()+': '+yrNum(sc.byCat[0].value)+' hours.');
    });
    if(sc.top.length>1)add('gold',function(s){
      yrsLine(s,'yrs-eyebrow','Where the hours went');
      yrsRank(s,sc.top.map(function(r){ return {name:r.name,value:yrNum(r.value)+' h'}; }));
      if(sc.phoneShare>=0.05&&sc.phoneShare<=0.95)yrsLine(s,'yrs-small',Math.round(sc.phoneShare*100)+'% of it was on your phone.');
    });
  }
  add('ink',function(s){
    s.classList.add('end');
    const head=yrsLine(s,'yrs-sum-head');
    head.appendChild(el('div','yrs-big',String(y))); head.appendChild(el('span',null,d.soFar?'So far':'In review'));
    if(d.persona)yrsLine(s,'yrs-persona',d.persona.name);
    const cols=yrsLine(s,'yrs-sum-cols');
    const list=function(title,rows){
      const box=el('div'); box.appendChild(el('h4',null,title));
      const ol=el('ol'); rows.slice(0,5).forEach(function(r,k){ const li=el('li'); li.appendChild(el('em',null,String(k+1))); li.appendChild(el('span',null,r)); ol.appendChild(li); });
      box.appendChild(ol); cols.appendChild(box);
    };
    if(t.topTags.length)list('Top tags',t.topTags.map(function(g){ return '#'+g.name; }));
    else list('Top lists',lists.map(function(l){ return l.name; }));
    list('Best of',[month,YR_DAYS[wd]+'s',t.streak.days>1&&t.streak.days+'-day run',t.bestDay&&t.bestDay.count>1&&t.bestDay.count+' on '+yrDayText(t.bestDay.day)].filter(Boolean));
    const nums=yrsLine(s,'yrs-sum-nums');
    [['Things done',yrNum(t.total)],a.answers&&['Agent answers',yrNum(a.answers)],hr.total&&['Hours',yrNum(hr.total)],sc&&sc.total&&['Screen hours',yrNum(sc.total)],['Days active',yrNum(t.activeDays)]].filter(Boolean).slice(0,4).forEach(function(x){
      const tile=el('div'); tile.appendChild(el('span',null,x[0])); tile.appendChild(el('b',null,x[1])); nums.appendChild(tile);
    });
    const acts=yrsLine(s,'yrs-acts');
    const all=el('button',null,'See all the numbers'); all.addEventListener('click',function(){ yrsBuzz('tap'); yrStoryClose(); }); acts.appendChild(all);
    const again=el('button','quiet','Play it again'); again.addEventListener('click',function(){ yrsBuzz('tap'); yrStoryShow(0); }); acts.appendChild(again);
  });
  out[out.length-1].plain=true; out[out.length-1].fire=true; // fireworks behind the last screen (yrsFire)
  return out;
}

function yrStoryOpen(d){
  yrStoryClose();
  const st=yrStory, slides=yrStorySlides(d);
  const root=el('div','yrs'); root.setAttribute('role','dialog'); root.setAttribute('aria-label','Your '+d.y+', one screen at a time'); root.tabIndex=-1;
  const segs=el('div','yrs-segs');
  slides.forEach(function(){ const sg=el('span'); sg.appendChild(el('i')); segs.appendChild(sg); });
  const top=el('div','yrs-top'); top.appendChild(el('span',null,'Your '+d.y));
  const skip=el('button','yrs-close','Skip'); skip.addEventListener('click',function(){ yrsBuzz('tap'); yrStoryClose(); }); top.appendChild(skip);
  const card=el('div','yrs-card'), stage=el('div','yrs-stage');
  card.appendChild(el('div','yrs-shapes')); card.appendChild(segs); card.appendChild(top); card.appendChild(stage);
  // on a computer, arrows either side of the card
  const arrow=function(dir,text,label){ const b=el('button','yrs-nav',text); b.setAttribute('aria-label',label); b.addEventListener('click',function(){ yrStoryGo(dir,true); }); return b; };
  const prev=arrow(-1,'\u2039','Back'), next=arrow(1,'\u203A','Next');
  root.appendChild(prev); root.appendChild(card); root.appendChild(next);
  // a quick tap moves on (the left third of the card goes back); holding pauses
  root.addEventListener('pointerdown',function(e){ if(e.target.closest('button'))return; st.downAt=Date.now(); st.paused=true; root.classList.add('held'); });
  const up=function(e){
    if(!st.downAt)return;
    const held=Date.now()-st.downAt;
    st.downAt=0; st.paused=false; root.classList.remove('held');
    if(e.type==='pointerup'&&held<300){ const r=card.getBoundingClientRect(); yrStoryGo(e.clientX<r.left+r.width*0.3?-1:1,true); }
  };
  root.addEventListener('pointerup',up); root.addEventListener('pointercancel',up);
  document.body.appendChild(root); document.body.classList.add('yrs-open');
  st.open=true; st.slides=slides; st.root=root; st.card=card; st.stage=stage; st.prev=prev; st.next=next; st.segs=Array.prototype.slice.call(segs.children); st.money=!!d.money; st.paused=false; st.downAt=0;
  yrStoryShow(0);
  root.focus();
}
function yrStoryShow(i,byHand){
  const st=yrStory; if(!st.open)return;
  const s=st.slides[i], last=i===st.slides.length-1;
  if(last)yrsBuzz('done'); else if(byHand)yrsBuzz('tab'); // the end lands; a tap to the next slide ticks, the timer's own moves don't
  st.root.classList.toggle('back',i<st.i);
  st.i=i; st.elapsed=0; st.last=0; st.paused=!!st.downAt;
  st.root.dataset.tone=s.tone; st.card.dataset.shape=i%4;
  st.prev.disabled=i===0; st.next.disabled=last;
  yrsShapes(st.card.querySelector('.yrs-shapes'),s);
  st.stage.textContent=''; st.stage.appendChild(s.el); // back in the page: its lines come in again
  st.segs.forEach(function(sg,k){ sg.firstChild.style.width=k<i||(k===i&&(last||yrsCalm()))?'100%':'0%'; });
  Array.prototype.forEach.call(s.el.querySelectorAll('.yrs-count'),yrsRunCount);
  cancelAnimationFrame(st.raf);
  if(!last&&!yrsCalm())st.raf=requestAnimationFrame(yrStoryTick);
}
// the shapes behind a screen, new each time so they pop in again; the first screen has its year rolling past instead
function yrsShapes(box,s){
  box.textContent='';
  if(s.plain){ if(s.fire&&!yrsCalm())yrsFire(box); return; }
  if(s.roll){
    ['r1','r2'].forEach(function(r){ const row=el('div','yrs-roll '+r); row.appendChild(el('span',null,(s.roll+' ').repeat(8))); box.appendChild(row); });
    return;
  }
  ['s1','s2','s3'].forEach(function(c){ box.appendChild(el('i',c)); });
}
/* fireworks behind the last screen: rockets climb from the bottom of the card and burst, thick for the first few
   seconds, then one now and then for as long as the screen is up. Drawn on a canvas of its own under the words;
   it stops by itself when the screen is left (the canvas leaves the page). Not with "reduce motion" on. */
function yrsFire(box){
  const cv=document.createElement('canvas'); cv.className='yrs-fire'; box.appendChild(cv);
  const g=cv.getContext('2d'); if(!g)return;
  const COLORS=['#FFD54A','#FF6B6B','#6EE7F9','#B28DFF','#7CFFB2','#FF9F43','#FFFFFF'];
  const k=Math.min(2,window.devicePixelRatio||1);
  let w=0, h=0, rockets=[], sparks=[], t0=0, last=0, nextAt=0;
  const size=function(){ const r=cv.getBoundingClientRect(); w=Math.max(1,r.width); h=Math.max(1,r.height); cv.width=Math.round(w*k); cv.height=Math.round(h*k); g.setTransform(k,0,0,k,0,0); };
  const launch=function(){
    const x=w*(0.15+Math.random()*0.7);
    rockets.push({x:x,y:h+6,vx:(Math.random()-0.5)*w*0.08,vy:-h*(0.95+Math.random()*0.35),top:h*(0.14+Math.random()*0.36),color:COLORS[Math.floor(Math.random()*COLORS.length)]});
  };
  const burst=function(r){
    const n=44+Math.floor(Math.random()*28), speed=Math.min(w,h)*(0.5+Math.random()*0.3), two=Math.random()<0.35?COLORS[Math.floor(Math.random()*COLORS.length)]:r.color;
    for(let i=0;i<n;i++){
      const a=Math.PI*2*i/n+Math.random()*0.12, v=speed*(0.55+Math.random()*0.45);
      sparks.push({x:r.x,y:r.y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:0,ttl:1.1+Math.random()*0.7,color:i%2?r.color:two});
    }
    yrsBuzz('tick');
  };
  const step=function(now){
    if(!cv.isConnected)return;
    if(!t0){ t0=now; last=now; size(); }
    const dt=Math.min(0.05,(now-last)/1000), age=(now-t0)/1000; last=now;
    if(now>=nextAt){ launch(); if(age<6&&Math.random()<0.4)launch(); nextAt=now+(age<6?260+Math.random()*380:1400+Math.random()*1800); }
    // drawn fresh each frame; every rocket and spark is a short streak back along the way it came
    g.clearRect(0,0,w,h); g.globalCompositeOperation='lighter'; g.lineCap='round';
    const streak=function(x,y,vx,vy,back,width,color){ g.strokeStyle=color; g.lineWidth=width; g.beginPath(); g.moveTo(x-vx*back,y-vy*back); g.lineTo(x,y); g.stroke(); };
    rockets=rockets.filter(function(r){
      r.x+=r.vx*dt; r.y+=r.vy*dt; r.vy+=h*0.35*dt;
      g.globalAlpha=0.9; streak(r.x,r.y,r.vx,r.vy,0.07,2.4,r.color);
      if(r.y<=r.top||r.vy>=0){ burst(r); return false; }
      return true;
    });
    sparks=sparks.filter(function(p){
      p.life+=dt; if(p.life>=p.ttl)return false;
      p.vx*=1-1.6*dt; p.vy=p.vy*(1-1.6*dt)+h*0.32*dt; p.x+=p.vx*dt; p.y+=p.vy*dt;
      g.globalAlpha=Math.max(0,1-p.life/p.ttl); streak(p.x,p.y,p.vx,p.vy,0.06,2.2,p.color);
      return true;
    });
    g.globalAlpha=1;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function yrStoryTick(now){
  const st=yrStory; if(!st.open)return;
  if(!st.paused&&st.last)st.elapsed+=Math.min(100,now-st.last); // a hidden window doesn't use the time up
  st.last=st.paused?0:now;
  st.segs[st.i].firstChild.style.width=Math.min(100,st.elapsed/YRS_MS*100)+'%';
  if(st.elapsed>=YRS_MS)return yrStoryGo(1);
  st.raf=requestAnimationFrame(yrStoryTick);
}
function yrsRunCount(n){
  const c=n._count; if(!c)return;
  if(yrsCalm()){ n.textContent=c.fmt(c.to); return; }
  const t0=performance.now();
  const step=function(now){
    if(!n.isConnected)return;
    const p=Math.min(1,(now-t0)/1500), e=1-Math.pow(1-p,3);
    n.textContent=c.fmt(p<1?c.to*e:c.to);
    if(p<1)requestAnimationFrame(step);
  };
  n.textContent=c.fmt(0); requestAnimationFrame(step);
}
function yrStoryGo(dir,byHand){
  const st=yrStory; if(!st.open)return;
  const n=Math.max(0,st.i+dir);
  if(n<st.slides.length)yrStoryShow(n,byHand);
}
function yrStoryClose(){
  const st=yrStory; if(!st.open)return;
  st.open=false; cancelAnimationFrame(st.raf);
  st.root.remove(); st.root=null; st.card=null; st.stage=null; st.prev=null; st.next=null; st.slides=[]; st.segs=[];
  document.body.classList.remove('yrs-open');
}

/* play the open review's year (year-review-view.js openReview, and its "Play it" button).
   → false when there is nothing done to tell a story about */
function yrStoryPlay(){
  const now=Date.now(), y=yr.year, s=yr.sample;
  const tasks=s?s.tasks:state.tasks, log=s?s.log:reviewLog(), hours=s?s.hours:state.hours.entries;
  const t=tasksYear(tasks,log,y); if(!t.total)return false;
  const a=agentYear(tasks,log,y);
  let m=null, cur='USD', real=false;
  if(s)m=moneyYear(s.accounts,s.kinds,y,now);
  else if(finApi&&fin.data&&fin.data.accounts&&fin.data.accounts.length){ yrScreenOn(); real=true; cur=fin.data.accounts[0].currency; m=moneyYear(fin.data.accounts,fin.data.kinds||{},y,now); }
  yrStoryOpen({y:y,soFar:new Date(now).getFullYear()===y,t:t,a:a,hr:hoursYear(hours,y),sc:screenYear(s?s.screen:state.screen,y),m:m,cur:cur,persona:yearPersona(t,a),money:real&&!!m});
  return true;
}
if(finApi&&finApi.onFinanceLocked)finApi.onFinanceLocked(function(){ if(yrStory.open&&yrStory.money)yrStoryClose(); });
// before the page's own keys: Esc leaves the story for the numbers, not the whole review
window.addEventListener('keydown',function(e){
  if(!yrStory.open)return;
  const onButton=e.target&&e.target.closest&&e.target.closest('button');
  let hit=true;
  if(e.key==='Escape')yrStoryClose();
  else if(e.key==='ArrowRight'||((e.key===' '||e.key==='Enter')&&!onButton))yrStoryGo(1,true);
  else if(e.key==='ArrowLeft')yrStoryGo(-1,true);
  else hit=false;
  if(hit){ e.preventDefault(); e.stopPropagation(); }
},true);
