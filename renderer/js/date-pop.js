/* The date popup: one place to give a to-do its date, the way Notion's date picker works, and then some.
     - a box at the top you can type in: "fri 3pm", "dec 12", "in 2 weeks", "12/25/2027", "mon to wed",
       "3pm-5pm". What it understood shows underneath as you type; Enter sets it.
     - quick picks (today, tomorrow, the weekend, next week) and a month to click a day in
     - End date: a to-do that runs over several days (t.dueEnd), or from one time to another (t.dueEndTime)
     - Include time, Remind (task-reminders.js), Repeat (recur.js), Clear
   Every change is saved as it is made; there is no Save button. Clicking outside or Esc closes it.
   Used by the add box (due-picker.js), a task's date chip in the list, and the open task (task-row.js, task-panel.js).
     datePopOpen(anchor, value, opts)   value: {due, dueTime, dueEnd, dueEndTime, remind, recur}
                                        opts: {key, onChange(value), range, remind, repeat, cal}
     taskDateValue(t) / taskSetDate(t, value)   a task's date as that value, and putting one back on it
   The reading of typed dates is above the page code so test/date-pop.test.js can load it.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */

const DP_MON=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const DP_MON_RE='(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DP_DOW_SHORT={sun:'sunday',mon:'monday',tue:'tuesday',tues:'tuesday',wed:'wednesday',weds:'wednesday',thu:'thursday',thur:'thursday',thurs:'thursday',fri:'friday',sat:'saturday'};
const DP_NUM={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const DP_TIME_RE='\\d{1,2}(?::\\d{2})?\\s*[ap]\\.?m?\\.?|\\d{1,2}:\\d{2}|noon|midday|midnight';

function dpKey(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function dpDay(key){ const p=String(key).split('-').map(Number); return new Date(p[0],p[1]-1,p[2]); }
function dpAdd(key,n){ const d=dpDay(key); d.setDate(d.getDate()+n); return dpKey(d); }
function dpHm(h,m){ return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0'); }
// an hour later, never past the end of the day
function dpHourLater(time){ const p=time.split(':').map(Number); const m=Math.min(23*60+59,p[0]*60+p[1]+60); return dpHm(Math.floor(m/60),m%60); }
// a real day of the calendar (no Feb 30), as a key, or null
function dpValid(y,mi,d){ const x=new Date(y,mi,d); return x.getFullYear()===y&&x.getMonth()===mi&&x.getDate()===d?dpKey(x):null; }

/* "3pm", "3:30 pm", "15:30", "330pm", "noon", "at 3" → 'HH:MM'. A bare 1 to 7 means the afternoon, as it does in a typed task. */
function dpParseTime(text){
  const s=String(text||'').trim().toLowerCase().replace(/^(?:at|by|around)\s+/,'');
  if(s==='noon'||s==='midday')return '12:00';
  if(s==='midnight')return '00:00';
  const m=/^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/.exec(s)||/^(\d{1,2})(\d{2})\s*(?:([ap])\.?m?\.?)?$/.exec(s);
  if(!m)return null;
  let h=Number(m[1]); const min=Number(m[2]||0), ap=m[3]||'';
  if(h>23||min>59||(ap&&(h>12||h===0)))return null;
  if(ap==='p'&&h<12)h+=12; else if(ap==='a'&&h===12)h=0; else if(!ap&&h>=1&&h<=7&&m[1][0]!=='0')h+=12;
  return dpHm(h,min);
}

/* One day, typed: "today", "fri", "dec 12", "12 dec 2027", "12/25", "2027-01-05", "the 15th", "15",
   "next month", "in 3 months". words is parseSpokenTask (task-actions.js), which knows weekdays,
   "in 2 weeks", "next week", "end of the week", "the weekend". A day with no year is the next one to come. */
function dpParseDay(text,now,words){
  const s=String(text||'').trim().toLowerCase().replace(/,/g,' ').replace(/\s+/g,' ').replace(/^(?:on|by|due|the)\s+/,'');
  if(!s)return null;
  const base=new Date(now||Date.now()); base.setHours(0,0,0,0);
  const plus=function(n){ const d=new Date(base); d.setDate(d.getDate()+n); return dpKey(d); };
  const y0=base.getFullYear();
  // a month and day with no year: this year if still to come, else next year
  const ahead=function(mi,d){ const k=dpValid(y0,mi,d); if(k&&dpDay(k)>=base)return k; return dpValid(y0+1,mi,d)||k; };
  const year=function(t){ const n=Number(t); return t.length===2?2000+n:n; };
  // a month later keeps the day, or the month's last day (Jan 31 → Feb 28)
  const months=function(n){ const d=new Date(base.getFullYear(),base.getMonth()+n,1); const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(); return dpKey(new Date(d.getFullYear(),d.getMonth(),Math.min(base.getDate(),last))); };
  if(/^(?:today|tod|now)$/.test(s))return plus(0);
  if(/^(?:tomorrow|tmrw|tmr|tom)$/.test(s))return plus(1);
  if(s==='yesterday')return plus(-1);
  let m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if(m)return dpValid(Number(m[1]),Number(m[2])-1,Number(m[3]));
  m=/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2}|\d{4}))?$/.exec(s)||/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(s);
  if(m)return m[3]?dpValid(year(m[3]),Number(m[1])-1,Number(m[2])):ahead(Number(m[1])-1,Number(m[2]));
  m=new RegExp('^'+DP_MON_RE+' (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?$').exec(s);
  if(m)return m[3]?dpValid(Number(m[3]),DP_MON.indexOf(m[1]),Number(m[2])):ahead(DP_MON.indexOf(m[1]),Number(m[2]));
  m=new RegExp('^(\\d{1,2})(?:st|nd|rd|th)? (?:of )?'+DP_MON_RE+'(?: (\\d{4}))?$').exec(s);
  if(m)return m[3]?dpValid(Number(m[3]),DP_MON.indexOf(m[2]),Number(m[1])):ahead(DP_MON.indexOf(m[2]),Number(m[1]));
  m=/^(\d{1,2})(?:st|nd|rd|th)?$/.exec(s);
  if(m){ const d=Number(m[1]); if(d<1||d>31)return null; const k=dpValid(y0,base.getMonth(),d); if(k&&dpDay(k)>=base)return k; const nx=new Date(y0,base.getMonth()+1,1); return dpValid(nx.getFullYear(),nx.getMonth(),d); }
  if(s==='weekend')return plus((6-base.getDay()+7)%7);
  if(s==='next month')return months(1);
  if(s==='next year')return months(12);
  m=/^in (\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (day|week|month|year)s?$/.exec(s);
  if(m){ const n=/^\d+$/.test(m[1])?Number(m[1]):DP_NUM[m[1]]; return m[2]==='day'?plus(n):m[2]==='week'?plus(n*7):months(m[2]==='month'?n:n*12); }
  if(typeof words!=='function')return null;
  const long=s.replace(/\b(sun|mon|tues?|weds?|thu(?:rs?)?|fri|sat)\b/g,function(w){ return DP_DOW_SHORT[w]||w; });
  const p=words(long,new Date(base.getTime()+1)); // just past midnight: a day, never "a time that already went by"
  return p&&p.due&&!p.title?p.due:null;
}

/* A day, a time, or both: "fri 3pm", "3pm fri", "dec 12 at 3", "15:30" → {due, dueTime} with only what was said */
function dpParseOne(text,now,words){
  const s=String(text||'').trim().replace(/\s+/g,' ');
  if(!s)return null;
  if(new RegExp('^(?:(?:at|by|around) )?(?:'+DP_TIME_RE+')$','i').test(s)&&(/[:apn]/i.test(s))){ const t=dpParseTime(s); if(t)return {dueTime:t}; }
  let m=new RegExp('^(.+?) (?:(?:at|by|around) )?('+DP_TIME_RE+')$','i').exec(s)||/^(.+?) (?:at|by|around) (\d{1,2})$/i.exec(s);
  if(m){ const d=dpParseDay(m[1],now,words), t=dpParseTime(m[2]); if(d&&t)return {due:d,dueTime:t}; }
  m=new RegExp('^(?:(?:at|by|around) )?('+DP_TIME_RE+') (?:on )?(.+)$','i').exec(s);
  if(m){ const d=dpParseDay(m[2],now,words), t=dpParseTime(m[1]); if(d&&t)return {due:d,dueTime:t}; }
  const d=dpParseDay(s,now,words);
  return d?{due:d}:null;
}

/* What the box at the top of the popup understands. One day or time (dpParseOne), or a stretch:
   "mon to wed", "dec 12 - dec 15", "dec 12-15", "fri 3pm to 5pm", "3pm-5". The end is read from the start,
   so "fri to mon" ends the Monday after that Friday. → {due, dueTime, dueEnd, dueEndTime} with only what
   was said, or null when it can't be read. */
function dpParse(text,now,words){
  const s=String(text||'').trim().replace(/\s+/g,' ');
  if(!s)return null;
  let parts=s.split(/ (?:to|until|till|through|thru) | ?(?:→|->|–|—) ?| - /i);
  if(parts.length===1){ const m=/^(.*[a-z]\.? ?\d{1,2}(?:st|nd|rd|th)?)-(\d{1,2}(?:st|nd|rd|th)?)$/i.exec(s)||/^(.*\d ?[ap]\.?m?\.?)-(\d.*)$/i.exec(s)||/^(.*\d:\d{2})-(\d.*)$/.exec(s); if(m)parts=[m[1],m[2]]; }
  if(parts.length===1)return dpParseOne(s,now,words);
  if(parts.length!==2)return null;
  const a=dpParseOne(parts[0],now,words); if(!a)return null;
  const from=a.due?dpDay(a.due):now;
  let b=null;
  // "3pm to 5": the 5 is a time, the first one after the start
  if(a.dueTime&&/^\d{1,2}$/.test(parts[1].trim())){ let h=Number(parts[1]); const sh=Number(a.dueTime.slice(0,2)); if(h<=12&&h<=sh&&h+12<=23&&h+12>=sh)h+=12; if(h<=23)b={dueTime:dpHm(h,0)}; }
  if(!b)b=dpParseOne(parts[1],from,words);
  if(!b)return null;
  const out={}; if(a.due)out.due=a.due; if(a.dueTime)out.dueTime=a.dueTime;
  if(b.due)out.dueEnd=b.due; else if(a.due)out.dueEnd=a.due;
  if(b.dueTime)out.dueEndTime=b.dueTime;
  // "fri 11pm to 1am": an end time before the start, with no end day said, is the next morning
  if(a.due&&!b.due&&a.dueTime&&b.dueTime&&b.dueTime<a.dueTime)out.dueEnd=dpAdd(a.due,1);
  return out;
}

/* A date value made whole: no time without a day, an end never before its start, an end time only beside a
   start time, the reminder in the form that fits (task-reminders.js remindFit). fit is passed in tests. */
function dpNormalize(v,fit){
  v=v||{};
  const out={due:v.due||null,dueTime:null,dueEnd:null,dueEndTime:null,remind:null,recur:v.recur||''};
  if(!out.due){ out.recur=''; return out; }
  out.dueTime=v.dueTime||null;
  let end=v.dueEnd||null, endTime=out.dueTime?(v.dueEndTime||null):null;
  if(endTime&&!end)end=out.due;
  if(end&&end<out.due){ const d=out.due; out.due=end; end=d; if(endTime){ const t=out.dueTime; out.dueTime=endTime; endTime=t; } }
  if(end===out.due){ if(!endTime)end=null; else if(endTime<=out.dueTime)endTime=dpHourLater(out.dueTime); }
  if(end&&out.dueTime&&!endTime)endTime=out.dueTime;
  out.dueEnd=end; out.dueEndTime=end?endTime:null;
  const f=fit||(typeof remindFit==='function'?remindFit:null);
  out.remind=f?f(v.remind,!!out.dueTime):(v.remind||null);
  return out;
}

// "3:00pm"
function dpClock(time){ const p=String(time).split(':').map(Number); const h=p[0]%12||12; return h+':'+String(p[1]).padStart(2,'0')+(p[0]<12?'am':'pm'); }
// what a date box shows: Dec 12, 2026
function dpDateText(key){ return dpDay(key).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}); }
// a day in passing: Today, Tomorrow, Yesterday, Sat (this week), Sat, Nov 28, and the year when it isn't this one
function dpLabel(key,now){
  const dt=dpDay(key), base=new Date(now||Date.now()); base.setHours(0,0,0,0);
  const diff=Math.round((dt-base)/864e5);
  if(diff===0)return 'Today';
  if(diff===1)return 'Tomorrow';
  if(diff===-1)return 'Yesterday';
  if(diff>1&&diff<7)return dt.toLocaleDateString('en-US',{weekday:'short'});
  const o={weekday:'short',month:'short',day:'numeric'}; if(dt.getFullYear()!==base.getFullYear())o.year='numeric';
  return dt.toLocaleDateString('en-US',o);
}
// the whole value in a line, for a button or the line under the box: "Tomorrow 3:00pm", "Sat → Mon", "Today 3:00pm–5:00pm"
function dpSummary(v,now){
  if(!v||!v.due)return '';
  let s=dpLabel(v.due,now)+(v.dueTime?' '+dpClock(v.dueTime):'');
  if(v.dueEnd&&v.dueEnd>v.due)s+=' → '+dpLabel(v.dueEnd,now)+(v.dueEndTime?' '+dpClock(v.dueEndTime):'');
  else if(v.dueEndTime)s+='–'+dpClock(v.dueEndTime);
  return s;
}
// the six weeks a month is drawn in, Sunday first like the Calendar tab → 42 day keys
function dpMonthGrid(y,mi){
  const first=new Date(y,mi,1), out=[];
  for(let i=0;i<42;i++)out.push(dpKey(new Date(y,mi,1-first.getDay()+i)));
  return out;
}
/* What typing in the top box does to the value: a time alone keeps the day (or is today, tomorrow if that
   time has gone by); a new start day with no end said moves the end along with it, so the length stays. */
function dpMerge(v,r,now){
  const out=Object.assign({},v);
  now=now||new Date();
  if(r.due){
    if(v.due&&v.dueEnd&&!r.dueEnd){ const span=Math.round((dpDay(v.dueEnd)-dpDay(v.due))/864e5); out.dueEnd=dpAdd(r.due,span); }
    out.due=r.due;
  }else if(!v.due&&r.dueTime){
    const p=r.dueTime.split(':').map(Number), at=new Date(now); at.setHours(p[0],p[1],0,0);
    out.due=at>now?dpKey(now):dpAdd(dpKey(now),1);
  }
  if(r.dueTime)out.dueTime=r.dueTime;
  if(r.dueEnd)out.dueEnd=r.dueEnd; else if(r.dueEndTime&&!out.dueEnd)out.dueEnd=r.dueTime&&r.dueEndTime<r.dueTime?dpAdd(out.due,1):out.due;
  if(r.dueEndTime)out.dueEndTime=r.dueEndTime;
  return out;
}

if(typeof module!=='undefined'&&module.exports)module.exports={dpParseTime,dpParseDay,dpParseOne,dpParse,dpNormalize,dpClock,dpLabel,dpSummary,dpMonthGrid,dpMerge,dpAdd};

if(typeof document!=='undefined'&&typeof state!=='undefined'){(function(){
  let cur=null;                 // the open popup: {key, pop, v, opts, endOn, view, rect, focus}
  let shut={key:null,at:0};     // the one a click outside just closed, so a click on its own button doesn't reopen it
  const words=function(text,now){ return parseSpokenTask(text,now); };
  const copy=function(v){ return {due:v.due,dueTime:v.dueTime,dueEnd:v.dueEnd,dueEndTime:v.dueEndTime,remind:v.remind,recur:v.recur}; };

  function close(){
    if(!cur)return;
    const c=cur; cur=null;
    c.pop.remove();
    document.removeEventListener('pointerdown',outside,true);
    window.removeEventListener('resize',place);
    if(c.opts.onClose)c.opts.onClose();
  }
  function outside(e){
    if(!cur||cur.pop.contains(e.target))return;
    shut={key:cur.key,at:Date.now()};
    close();
  }
  // under its button, or above it when there's no room; a phone gets a sheet at the bottom (date-pop.css)
  function place(){
    if(!cur)return;
    const p=cur.pop, r=cur.rect, w=p.offsetWidth, h=p.offsetHeight;
    let left=Math.min(r.left,window.innerWidth-w-8), top=r.bottom+6;
    if(top+h>window.innerHeight-8)top=r.top-6-h>=8?r.top-6-h:Math.max(8,window.innerHeight-h-8);
    p.style.left=Math.max(8,left)+'px'; p.style.top=top+'px';
  }
  // one change: tidy it, hand it to whoever opened the popup, draw again
  function set(patch,keepFocus){
    if(!cur)return;
    const was=cur.v;
    cur.v=dpNormalize(Object.assign({},cur.v,patch));
    if(cur.v.dueEnd)cur.endOn=true;
    if(!cur.v.due)cur.endOn=false;
    // the month shown follows the day that just changed
    const shown=cur.v.dueEnd&&was.dueEnd!==cur.v.dueEnd&&was.due===cur.v.due?cur.v.dueEnd:was.due!==cur.v.due?cur.v.due:null;
    if(shown){ const d=dpDay(shown); cur.view={y:d.getFullYear(),m:d.getMonth()}; }
    cur.focus=keepFocus||null;
    cur.opts.onChange(copy(cur.v));
    if(cur)draw();
  }
  function today(){ return dpKey(new Date()); }
  // the time a to-do gets when "Include time" goes on: the next half hour today, 9 in the morning any other day
  function firstTime(day){
    if(day!==today())return '09:00';
    const n=new Date(), m=Math.min(23*60+30,Math.ceil((n.getHours()*60+n.getMinutes()+1)/30)*30);
    return dpHm(Math.floor(m/60),m%60);
  }
  function sw(on,label,fn){
    const b=el('button','dp-switch'+(on?' on':'')); b.type='button'; b.setAttribute('role','switch'); b.setAttribute('aria-checked',on?'true':'false'); b.setAttribute('aria-label',label);
    b.appendChild(el('span','dp-knob'));
    b.addEventListener('click',fn);
    return b;
  }
  function row(label,control){ const r=el('div','dp-row'); r.appendChild(el('span','dp-row-name',label)); r.appendChild(control); return r; }
  function pick(list,value,label,fn){
    const s=document.createElement('select'); s.className='dp-select'; s.setAttribute('aria-label',label);
    list.forEach(function(o){ const x=document.createElement('option'); x.value=o[0]; x.textContent=o[1]; s.appendChild(x); });
    s.value=value||''; s.addEventListener('change',function(){ fn(s.value); });
    return s;
  }

  function draw(){
    const c=cur, v=c.v, pop=c.pop, o=c.opts;
    pop.innerHTML='';
    const hint=el('div','dp-hint');
    const idle=function(){ hint.className='dp-hint'; hint.textContent=v.due?dpSummary(v):'Type a day: fri 3pm, dec 12, in 2 weeks'; };
    // a box: what it shows, how its text is read, what a good reading does
    const box=function(name,cls,text,placeholder,label,read,apply){
      const inp=el('input',cls); inp.type='text'; inp.value=text; inp.placeholder=placeholder; inp.setAttribute('aria-label',label); inp.autocomplete='off'; inp.spellcheck=false;
      inp.addEventListener('input',function(){
        if(!inp.value.trim()){ idle(); return; }
        const r=read(inp.value);
        hint.className='dp-hint'+(r?' ok':' bad');
        hint.textContent=r?r.say:'Not a date I can read yet';
      });
      const commit=function(viaEnter){
        if(cur!==c||!inp.isConnected)return;
        const t=inp.value.trim();
        if(t===text){ if(viaEnter)close(); return; }
        if(!t){ if(viaEnter&&name==='start')set({due:null},name); else { inp.value=text; idle(); } return; }
        const r=read(t);
        if(r)apply(r,viaEnter?name:null); else if(!viaEnter){ inp.value=text; idle(); }
      };
      inp.addEventListener('keydown',function(e){
        if(e.key==='Enter'){ e.preventDefault(); commit(true); }
        // up and down step a day (or half an hour) while the box still shows the saved value
        else if((e.key==='ArrowUp'||e.key==='ArrowDown')&&inp.value.trim()===text&&text){
          e.preventDefault(); const up=e.key==='ArrowUp'?1:-1;
          if(name==='start')set(dpMerge(v,{due:dpAdd(v.due,up)}),name);
          else if(name==='end')set({dueEnd:dpAdd(v.dueEnd||v.due,up)},name);
          else { const k=name==='time'?'dueTime':'dueEndTime', p=(v[k]||dpHourLater(v.dueTime)).split(':').map(Number), m=Math.max(0,Math.min(23*60+30,p[0]*60+p[1]+up*30)); const pt={}; pt[k]=dpHm(Math.floor(m/60),m%60); set(pt,name); }
        }
      });
      inp.addEventListener('blur',function(){ commit(false); });
      inp.dataset.dp=name;
      return inp;
    };
    const fields=el('div','dp-fields');
    const line1=el('div','dp-line');
    line1.appendChild(box('start','dp-date',v.due?dpDateText(v.due):'',c.endOn?'Start':'Type a date','Date',
      function(t){ const r=dpParse(t,new Date(),words); if(!r||(!o.range&&(r.dueEnd||r.dueEndTime)))return null; const n=dpNormalize(dpMerge(v,r)); return {r:r,say:dpSummary(n)}; },
      function(x,focus){ if(x.r.dueEnd||x.r.dueEndTime)c.endOn=true; set(dpMerge(v,x.r),focus); }));
    if(v.dueTime)line1.appendChild(box('time','dp-time',dpClock(v.dueTime),'Time','Time',
      function(t){ const x=dpParseTime(t); return x?{t:x,say:dpClock(x)}:null; },
      function(x,focus){ set({dueTime:x.t},focus); }));
    fields.appendChild(line1);
    if(c.endOn){
      const line2=el('div','dp-line');
      line2.appendChild(box('end','dp-date',dpDateText(v.dueEnd||v.due),'End','End date',
        function(t){ const r=dpParseOne(t,dpDay(v.due),words); if(!r||(r.dueTime&&!v.dueTime))return null; const pt={dueEnd:r.due||v.dueEnd||v.due}; if(r.dueTime)pt.dueEndTime=r.dueTime; return {pt:pt,say:dpSummary(dpNormalize(Object.assign({},v,pt)))}; },
        function(x,focus){ set(x.pt,focus); }));
      if(v.dueTime)line2.appendChild(box('endtime','dp-time',dpClock(v.dueEndTime||dpHourLater(v.dueTime)),'Time','End time',
        function(t){ const x=dpParseTime(t); return x?{t:x,say:dpClock(x)}:null; },
        function(x,focus){ set({dueEnd:v.dueEnd||v.due,dueEndTime:x.t},focus); }));
      fields.appendChild(line2);
    }
    pop.appendChild(fields);
    idle(); pop.appendChild(hint);

    // quick picks: one click and done (due-picker.js duePickDays)
    const quick=el('div','dp-quick');
    duePickDays().forEach(function(d){
      const b=el('button','dp-chip'+(d.key===v.due?' on':''),d.name==='This weekend'||d.name==='Next weekend'?'Weekend':d.name); b.type='button'; b.title=duePickShort(d.key);
      b.addEventListener('click',function(){ const one=!c.endOn; set(dpMerge(v,{due:d.key})); if(one)close(); });
      quick.appendChild(b);
    });
    pop.appendChild(quick);

    // the month
    const head=el('div','dp-head');
    head.appendChild(el('span','dp-month',new Date(c.view.y,c.view.m,1).toLocaleDateString('en-US',{month:'long',year:'numeric'})));
    const nav=function(text,label,fn){ const b=el('button','dp-nav',text); b.type='button'; b.setAttribute('aria-label',label); b.title=label; b.addEventListener('click',fn); return b; };
    const step=function(n){ const d=new Date(c.view.y,c.view.m+n,1); c.view={y:d.getFullYear(),m:d.getMonth()}; c.focus=null; draw(); };
    head.appendChild(nav('Today','Show this month',function(){ const d=new Date(); c.view={y:d.getFullYear(),m:d.getMonth()}; c.focus=null; draw(); }));
    head.appendChild(nav('\u2039','Earlier month',function(){ step(-1); }));
    head.appendChild(nav('\u203A','Later month',function(){ step(1); }));
    pop.appendChild(head);
    const grid=el('div','dp-grid'); grid.setAttribute('role','grid');
    ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(function(d){ grid.appendChild(el('span','dp-dow',d)); });
    const tk=today(), end=v.dueEnd&&v.dueEnd>v.due?v.dueEnd:null;
    dpMonthGrid(c.view.y,c.view.m).forEach(function(k){
      const d=dpDay(k);
      let cls='dp-cell';
      if(d.getMonth()!==c.view.m)cls+=' other';
      if(k===tk)cls+=' today';
      if(k===v.due)cls+=' sel'+(end?' from':'');
      if(end&&k===end)cls+=' sel to';
      if(end&&k>v.due&&k<end)cls+=' in';
      const b=el('button',cls,String(d.getDate())); b.type='button'; b.tabIndex=-1;
      b.setAttribute('aria-label',d.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'}));
      b.addEventListener('click',function(){
        if(!c.endOn||!v.due){ set(dpMerge(Object.assign({},v,{dueEnd:null}),{due:k})); return; }
        // a stretch: a day before it moves the start, a day after it moves the end, a day inside moves the nearer of the two
        const last=v.dueEnd&&v.dueEnd>v.due?v.dueEnd:v.due;
        if(k<v.due)set({due:k,dueEnd:last});
        else if(k>last)set({dueEnd:k});
        else if(dpDay(k)-dpDay(v.due)<dpDay(last)-dpDay(k))set({due:k,dueEnd:last});
        else set({dueEnd:k});
      });
      grid.appendChild(b);
    });
    pop.appendChild(grid);

    // the switches and lists under it
    const rows=el('div','dp-rows');
    if(o.range)rows.appendChild(row('End date',sw(c.endOn,'End date',function(){
      if(c.endOn){ c.endOn=false; set({dueEnd:null,dueEndTime:null}); return; }
      c.endOn=true;
      const due=v.due||today();
      set(v.dueTime?{due:due,dueEnd:due,dueEndTime:dpHourLater(v.dueTime)}:{due:due},'end');
    })));
    rows.appendChild(row('Include time',sw(!!v.dueTime,'Include time',function(){
      if(v.dueTime){ set({dueTime:null,dueEndTime:null}); return; }
      const due=v.due||today(), t=firstTime(due);
      set(c.endOn?{due:due,dueTime:t,dueEnd:v.dueEnd||due,dueEndTime:dpHourLater(t)}:{due:due,dueTime:t},'time');
    })));
    if(o.remind)rows.appendChild(row('Remind',pick(remindOptions(!!v.dueTime),v.remind,'Remind',function(x){ set({due:v.due||today(),remind:x||null}); })));
    if(o.repeat)rows.appendChild(row('Repeat',pick(RECUR_OPTIONS,v.recur,'Repeat',function(x){ set({due:v.due||today(),recur:x}); })));
    pop.appendChild(rows);

    const foot=el('div','dp-foot');
    const clear=el('button','dp-link','Clear'); clear.type='button'; clear.disabled=!v.due;
    clear.addEventListener('click',function(){ set({due:null}); close(); });
    foot.appendChild(clear);
    if(o.cal&&v.due&&typeof calGoTo==='function'){ const go=el('button','dp-link','Show in calendar'); go.type='button'; go.addEventListener('click',function(){ const k=v.due; close(); calGoTo(k); }); foot.appendChild(go); }
    pop.appendChild(foot);

    place();
    if(c.focus){ const f=pop.querySelector('input[data-dp="'+c.focus+'"]'); if(f){ f.focus(); f.select(); } }
  }

  window.datePopClose=close;
  window.datePopOpen=function(anchor,value,opts){
    opts=opts||{};
    const key=opts.key||'date';
    // the button of the popup that's open (or that this very click just closed) closes it
    if(cur&&cur.key===key){ close(); return; }
    if(shut.key===key&&Date.now()-shut.at<400){ shut.key=null; return; }
    close();
    const pop=el('div','date-pop'); pop.setAttribute('role','dialog'); pop.setAttribute('aria-label','Date');
    const v=dpNormalize(value||{});
    const at=dpDay(v.due||today());
    cur={key:key,pop:pop,v:v,opts:opts,endOn:!!(v.dueEnd||v.dueEndTime),view:{y:at.getFullYear(),m:at.getMonth()},rect:anchor.getBoundingClientRect(),focus:touchDevice()?null:'start'};
    pop.addEventListener('keydown',function(e){ if(e.key==='Escape'){ e.stopPropagation(); close(); if(anchor.isConnected)anchor.focus(); } });
    document.body.appendChild(pop);
    draw();
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('resize',place);
  };

  /* a task's date as the popup's value, and a value put back on the task */
  window.taskDateValue=function(t){
    return {due:t.due||null,dueTime:t.dueTime||null,dueEnd:t.dueEnd||null,dueEndTime:t.dueEndTime||null,remind:t.remind||null,
      recur:t.recur&&RECUR_CHIPS[t.recur.every]?t.recur.every:''};
  };
  window.taskSetDate=function(t,value){
    const v=dpNormalize(value), agent=taskWs(t)==='agent';
    t.due=v.due; t.dueTime=v.dueTime;
    const keep=function(k,x){ if(x&&!agent)t[k]=x; else if(k in t)delete t[k]; };
    keep('dueEnd',v.dueEnd); keep('dueEndTime',v.dueEndTime); keep('remind',v.remind);
    if(v.dueEndTime&&t.minutes)delete t.minutes; // the end time says how long now, not a calendar resize
    // a repeat counts from the due date: none without one. Agent tasks keep their own schedule (t.repeat)
    if(!t.due){ if(t.recur)t.recur=null; }
    else if(!agent&&!t.done){
      if(!v.recur){ if(t.recur)t.recur=null; }
      else if(t.recur&&t.recur.every===v.recur)t.recur.dom=Number(t.due.slice(8));
      else { const was=t.recur||{}; t.recur={every:v.recur,dom:Number(t.due.slice(8)),series:was.series||t.id}; if(was.best)t.recur.best=was.best; } // a new rhythm starts a new run; the longest one stays
    }else if(t.recur)t.recur.dom=Number(t.due.slice(8));
    touch();
  };
})();}
