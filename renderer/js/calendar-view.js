/* The Calendar tab.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── calendar view ── */
function formatDate(d){ return dayKey(d); }

// one line only: chips that don't fit fold into "+N", which opens the Agent tab
function fitNeedsBar(){
  const nb=$('needsBar'); if(nb.hidden)return;
  const chips=[].slice.call(nb.querySelectorAll('.needs-chip')); if(!chips.length||!nb.clientWidth)return; // not laid out yet: nothing to measure
  const more=el('button','needs-chip more'); more.title='Open the Agent tab';
  more.addEventListener('click',function(){ switchTab('agent'); });
  const over=function(){ return nb.scrollWidth>nb.clientWidth+1; };
  if(!over())return;
  let hidden=0;
  nb.appendChild(more);
  for(let i=chips.length-1;i>=0&&over();i--){ chips[i].remove(); hidden++; more.textContent='+'+hidden; }
  more.title=hidden+' more need you — open the Agent tab';
}
let fitNeedsTimer=null, fitNeedsWidth=window.innerWidth;
// the bar is one line, so only a change of width can change what fits. On a phone the keyboard opening and closing
// is a resize too (height only): redrawing the list then would rebuild the box being typed in and close the keyboard
window.addEventListener('resize',function(){
  clearTimeout(fitNeedsTimer);
  fitNeedsTimer=setTimeout(function(){ if(window.innerWidth===fitNeedsWidth)return; fitNeedsWidth=window.innerWidth; if(!$('needsBar').hidden)renderActive(); },150);
});
// a couple of words that say which task it is: "Look for motherboard that will allow…" → "motherboard"
const SHORT_SKIP=('a an the my me i you your our some any for of on in at from up out into onto through about please under over near around by like '+
  'look find search get check see go use apply make do help try want need can could should would').split(' ');
const SHORT_STOP='that which who so because if when while with and or but to'.split(' '); // a new clause: the subject's already said
function shortName(title,n){
  const clauses=String(title||'').toLowerCase()
    .replace(/#\S+/g,' ').replace(/\([^)]*\)?/g,' ') // #tags, (asides)
    .split(/[:;,.!?—–]| - /);
  let out=[];
  // the first clause that says something ("Apply — Congresswoman Brown" → "congresswoman brown")
  for(let c=0;c<clauses.length&&!out.length;c++){
    const words=clauses[c].split(/\s+/).map(function(w){ return w.replace(/^[^\w$]+|[^\w$]+$/g,''); }).filter(Boolean);
    for(let i=0;i<words.length&&out.length<n;i++){
      if(SHORT_STOP.indexOf(words[i])!==-1&&out.length)break;
      if(SHORT_SKIP.indexOf(words[i])===-1&&SHORT_STOP.indexOf(words[i])===-1)out.push(words[i]);
    }
  }
  if(!out.length)return String(title||'').trim().split(/\s+/).slice(0,2).join(' ').toLowerCase().slice(0,22)||'task';
  const name=out.join(' ');
  return name.length>22?name.slice(0,21)+'…':name;
}
// two words each; a third (and more) only where two tasks would read the same
function uniqueShortNames(titles){
  const names=titles.map(function(t){ return shortName(t,2); });
  for(let n=3;n<=5;n++){
    const dup=names.map(function(x,i){ return names.indexOf(x)!==i||names.lastIndexOf(x)!==i; });
    if(dup.indexOf(true)===-1)break;
    dup.forEach(function(d,i){ if(d)names[i]=shortName(titles[i],n); });
  }
  return names;
}
function switchTab(tab){
  closeDayPop();
  if(tab!==state.activeTab)state.selectedId=null;
  if(tab==='hours'&&state.activeTab!=='hours'&&typeof hoursEnter==='function')hoursEnter(); // the Hours tab opens on today
  state.activeTab=tab;
  if(tab!=='ideas')ideaLeave();
  if(tab!=='finance')financeLeave();
  [['tabHome','home'],['tabList','list'],['tabAgent','agent'],['tabSchool','school'],['tabWork','work'],['tabCal','calendar'],['tabIdeas','ideas'],['tabHours','hours'],['tabKitchen','kitchen'],['tabFinance','finance'],['tabHealth','health'],['tabFamily','family'],['tabApps','apps']].forEach(function(p){
    $(p[0]).classList.toggle('active',tab===p[1]);
    $(p[0]).setAttribute('aria-selected',String(tab===p[1]));
  });
  const act=document.querySelector('.tab.active'); // the bar scrolls sideways: bring the tab picked into view
  if(act&&act.scrollIntoView)act.scrollIntoView({inline:'center',block:'nearest'}); // centred, so it isn't under an edge fade
  $('listView').hidden=tab==='home'||tab==='calendar'||isViewTab(tab);
  $('homeView').hidden=tab!=='home'; // home.js; render() below draws it
  document.body.classList.toggle('home-mode',tab==='home');
  $('calView').hidden=tab!=='calendar';
  document.body.classList.toggle('cal-mode',tab==='calendar'); // the calendar takes the whole window (calendar.css)
  if(tab!=='calendar'&&typeof cvClosePop==='function')cvClosePop();
  $('ideasView').hidden=tab!=='ideas';
  $('hoursView').hidden=tab!=='hours';
  $('kitchenView').hidden=tab!=='kitchen';
  $('financeView').hidden=tab!=='finance';
  $('healthView').hidden=tab!=='health';
  $('kitchenView').hidden=tab!=='kitchen';
  $('familyView').hidden=tab!=='family';
  $('appsPanel').hidden=tab!=='apps'; // apps.js
  document.querySelector('.composer').hidden=tab==='home'||tab==='calendar'||isViewTab(tab); // the calendar makes events and tasks itself
  document.body.classList.toggle('ideas-mode',tab==='ideas');
  if(tab==='calendar') renderCal(); else if(tab==='ideas') renderIdeas(); else if(tab==='hours') renderHours(); else if(tab==='finance') renderFinance(); else if(tab==='health') renderHealth(); else if(tab==='kitchen') renderKitchen(); else if(tab==='family') renderFamily(); else if(tab==='apps'){ if(window.appsEnter)window.appsEnter(); } else render();
}
