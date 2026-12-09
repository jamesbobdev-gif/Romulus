/* The due date on the add box: one button ("Date", or "Tomorrow 3:00pm" once set). It opens the date popup
   (date-pop.js): type a date, quick picks, a month, End date, Include time, Remind, Repeat.
   The #newDue/#newTime inputs are still there, out of sight, so addTask and voice read and write them as
   before; setting either from code redraws the button. The end, reminder and repeat picked in the popup
   wait in #newDueEnd, #newEndTime, #newRemind and #newRepeat, and go when the date goes.
   A day typed in the title ("dentist friday at 3") shows on the button too, dashed, so you can see it. */

function duePickKey(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
// the quick picks for a given day: [{name, key}] (key is YYYY-MM-DD)
function duePickDays(now){
  const base=new Date(now||Date.now()); base.setHours(0,0,0,0);
  const plus=function(n){ const d=new Date(base); d.setDate(d.getDate()+n); return duePickKey(d); };
  const dow=base.getDay();
  const toSat=dow===6?7:6-dow; // on a Saturday, the next one
  const toMon=(8-dow)%7||7;    // on a Monday, the next one
  return [
    {name:'Today',key:plus(0)},
    {name:'Tomorrow',key:plus(1)},
    {name:dow===6||dow===0?'Next weekend':'This weekend',key:plus(toSat)},
    {name:'Next week',key:plus(toMon)}
  ];
}
// what the button says for a day: Today, Tomorrow, Sat (this week), else Sat, Nov 28
function duePickLabel(due,now){
  const p=String(due).split('-').map(Number);
  const dt=new Date(p[0],p[1]-1,p[2]);
  const base=new Date(now||Date.now()); base.setHours(0,0,0,0);
  const diff=Math.round((dt-base)/864e5);
  if(diff===0)return 'Today';
  if(diff===1)return 'Tomorrow';
  if(diff>1&&diff<7)return dt.toLocaleDateString('en-US',{weekday:'short'});
  return dt.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
}
// the small date beside a quick pick: Sat, Nov 22
function duePickShort(key){ const p=key.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}); }

if (typeof module !== 'undefined' && module.exports) module.exports = {duePickDays, duePickLabel};

if(typeof document!=='undefined'&&document.getElementById('dueBtn')){(function(){
  const due=$('newDue'), time=$('newTime'), title=$('newTitle');
  const end=$('newDueEnd'), endTime=$('newEndTime'), remind=$('newRemind'), repeat=$('newRepeat');
  const btn=$('dueBtn'), clr=$('dueClear');
  clr.innerHTML=I.x;

  // any code that sets the boxes (addTask clearing them, voice, "Add anyway") redraws the button;
  // a date taken away takes its end, reminder and repeat with it
  const valueProp=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
  [due,time].forEach(function(inp){
    Object.defineProperty(inp,'value',{configurable:true,
      get:function(){ return valueProp.get.call(this); },
      set:function(v){ valueProp.set.call(this,v); if(inp===due&&!v){ end.value=''; endTime.value=''; remind.value=''; repeat.value=''; } dueDraw(); }});
  });
  function value(){ return {due:due.value||null,dueTime:time.value||null,dueEnd:end.value||null,dueEndTime:endTime.value||null,remind:remind.value||null,recur:repeat.value||''}; }

  function dueDraw(){
    let text='Date', cls='', tip='Give it a due date';
    if(due.value){
      text=dpSummary(dpNormalize(value())); cls=' set'; tip='Change the date';
    }else if(title.value.trim()&&state.activeTab!=='agent'){
      const p=parseSpokenTask(title.value);
      if(p.due&&p.title){ text=duePickLabel(p.due)+(p.dueTime?' '+fmtTime(p.dueTime):''); cls=' from-words'; tip='From what you typed. Pick a date to use another.'; }
    }
    btn.className='sm due-btn'+cls; btn.title=tip;
    btn.innerHTML=I.cal; const s=document.createElement('span'); s.textContent=text; btn.appendChild(s);
    if(due.value&&remind.value){ const b=document.createElement('span'); b.className='due-bell'; b.innerHTML=I.bell; b.title='Reminder set'; btn.appendChild(b); }
    if(due.value&&repeat.value&&RECUR_CHIPS[repeat.value]){ const r=document.createElement('span'); r.className='due-rep'; r.textContent='↻ '+RECUR_CHIPS[repeat.value]; btn.appendChild(r); }
    clr.hidden=!due.value;
  }
  function setDue(v){
    due.value=v.due||''; due.dispatchEvent(new Event('change')); // wiring.js: the time box follows the date
    time.value=v.due&&v.dueTime?v.dueTime:'';
    end.value=v.dueEnd||''; endTime.value=v.dueEndTime||''; remind.value=v.remind||''; repeat.value=v.recur||'';
    dueDraw();
  }

  btn.addEventListener('click',function(){
    const own=state.activeTab!=='agent'; // the Agent's dates are part of what it's asked: a day and a time, no more
    // a day typed in the title is where the popup starts, so it can be changed rather than typed again
    let v=value();
    if(!v.due&&own&&title.value.trim()){ const p=parseSpokenTask(title.value); if(p.due&&p.title)v={due:p.due,dueTime:p.dueTime}; }
    btn.setAttribute('aria-expanded','true');
    datePopOpen(btn,v,{key:'new',range:own,remind:own,repeat:own,onChange:setDue,onClose:function(){ btn.setAttribute('aria-expanded','false'); }});
  });
  clr.addEventListener('click',function(){ setDue({}); title.focus(); });
  due.addEventListener('change',dueDraw);
  time.addEventListener('change',dueDraw);
  title.addEventListener('input',dueDraw);
  title.addEventListener('focus',function(){ datePopClose(); });
  dueDraw();
})();}
