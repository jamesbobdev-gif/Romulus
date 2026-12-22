/* The Agent's profile: one page for everything about Romulus himself, opened from his name (the header on a
   computer, the pill over the chat on a phone). A list of rows, each an icon, a title and a line saying where
   it stands: Behavior, Apps, Memory, Scheduled, Activity, AI and models, Reaching you, Permissions. A row opens
   that part alone, with Back to the list.
   The settings themselves stay where they are in index.html, inside Settings' Agent and About you groups, so every
   script that fills them in works as before; this page shows them one part at a time, and the gear's Settings
   no longer shows those two groups. Scheduled is the one list drawn here: every Agent task that repeats or waits
   on something.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

// each row of the profile. secs: the Settings sections (by id) that row opens; a row with none does something of its own
const AP_PAGES=[
  {id:'behavior',title:'Behavior',line:'What it knows about you and how you like things done',secs:['prefsSection','lockedSection','formFilesSection']},
  {id:'apps',title:'Apps',line:'The apps it may use'},
  {id:'memory',title:'Memory',line:'Notes it kept from finished tasks',secs:['howtosSection']},
  {id:'scheduled',title:'Scheduled',line:'Tasks that repeat or wait on something'},
  {id:'activity',title:'Activity',line:'Everything it did, across every task'},
  {id:'models',title:'AI and models',line:'Which AI does the work, and what stays on your own computer',secs:['aiSection','aiPhoneSection','cloudAgSection','homeAskSection','localSection','routingSection']},
  {id:'reach',title:'Reaching you',line:'Morning look-ahead, chat apps, voice and email',secs:['lookAheadSection','chatAppsSection','wakeSection','buzzSection','linkEmailBox']},
  {id:'allowed',title:'Permissions',line:'What it may do without asking, its browser and wallet',secs:['standingSection','agentBrowserSection','linkSection']}
];
// → the id of the row a Settings section belongs to, or ''
function apPageOf(secId){
  for(let i=0;i<AP_PAGES.length;i++)if((AP_PAGES[i].secs||[]).indexOf(secId)!==-1)return AP_PAGES[i].id;
  return '';
}
// → the Agent tasks that run by themselves: the ones that repeat (soonest next run first), then the ones waiting on something
function apScheduled(tasks){
  const mine=(tasks||[]).filter(function(t){ return t&&t.ws==='agent'; });
  const rep=mine.filter(function(t){ return t.repeat&&t.repeat.every; })
    .sort(function(a,b){ return (a.nextRun||Infinity)-(b.nextRun||Infinity); });
  const wait=mine.filter(function(t){ return !(t.repeat&&t.repeat.every)&&!t.done&&t.trigger&&t.trigger.kind; });
  return rep.concat(wait);
}
function apCount(n,one,many){ return n===1?'1 '+one:n+' '+many; }
// the line under his name: what he is doing now
function apStatusLine(tasks){
  const mine=(tasks||[]).filter(function(t){ return t&&t.ws==='agent'&&!t.done; });
  const working=mine.filter(function(t){ return t.status==='working'; }).length;
  const needs=mine.filter(function(t){ return t.status==='needs-you'; }).length;
  const bits=[];
  if(working)bits.push('Working on '+apCount(working,'task','tasks'));
  if(needs)bits.push(apCount(needs,'task is','tasks are')+' waiting on you');
  return bits.length?bits.join(' · '):'Nothing running';
}

if(typeof module!=='undefined'&&module.exports)module.exports={AP_PAGES,apPageOf,apScheduled,apStatusLine,apCount};

/* ── the page ── */
if(typeof document!=='undefined'){
(function(){
  const panel=$('settingsPanel'), hub=$('agentProfile'), groups=[$('agentGroup'),$('aboutGroup')];
  if(!panel||!hub||!groups[0]||!groups[1])return;
  const ICONS={
    behavior:'<path d="M4 6h16M4 12h10M4 18h13"/>',
    apps:'<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
    memory:'<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
    scheduled:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    activity:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    models:'<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    reach:'<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    allowed:'<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>'
  };
  const icon=function(id){ const i=el('span','settings-icon'); i.setAttribute('aria-hidden','true'); i.innerHTML='<svg viewBox="0 0 24 24">'+ICONS[id]+'</svg>'; return i; };
  let page='';       // '' is the list of rows
  const counts={};   // what the rows say, once asked: apps connected, notes kept
  const inProfile=function(){ return document.body.classList.contains('agent-profile'); };
  const headTitle=panel.querySelector('.settings-head h2');

  // his name, what he is doing, then the rows
  const head=el('div','ap-head');
  const face=el('span','ap-face'); face.setAttribute('aria-hidden','true'); face.innerHTML='<svg viewBox="0 0 24 24">'+ICONS.models+'</svg>';
  const who=el('div','ap-who'); who.appendChild(el('h2',null,'Romulus')); const status=el('p','ap-status'); who.appendChild(status);
  head.appendChild(face); head.appendChild(who);
  const rows=el('div','settings-panel ap-rows'), sched=el('div','settings-panel ap-sched');
  hub.appendChild(head); hub.appendChild(rows); hub.appendChild(sched);

  const secShown=function(id){ const s=$(id); return !!s&&!s.hidden; };
  const agentTab=function(){ const b=$('tabAgent'); return b&&!b.hidden&&!b.classList.contains('tab-off')?b:null; };
  // a row shows only while it has something behind it on this device
  const pageShown=function(p){
    if(p.secs)return p.secs.some(secShown);
    if(p.id==='apps')return typeof window.openApps==='function';
    if(p.id==='activity')return !!agentTab();
    return true;
  };
  const lineOf=function(p){
    if(p.id==='scheduled'){ const n=apScheduled(state.tasks).length; return !n?'Nothing repeats yet':n===1?'1 task runs by itself':n+' tasks run by themselves'; }
    if(p.id==='apps'&&counts.apps!=null)return counts.apps?counts.apps+' connected':'None connected yet';
    if(p.id==='memory'&&counts.notes!=null)return counts.notes?apCount(counts.notes,'note','notes')+' from finished tasks':'Nothing kept yet';
    return p.line;
  };
  const drawRows=function(){
    status.textContent=apStatusLine(state.tasks);
    rows.textContent='';
    AP_PAGES.filter(pageShown).forEach(function(p){
      const b=el('button','ap-row'); b.type='button';
      const text=el('span','ap-text'); text.appendChild(el('b',null,p.title)); text.appendChild(el('span',null,lineOf(p)));
      b.appendChild(icon(p.id)); b.appendChild(text); b.appendChild(el('span','ap-go','›'));
      b.addEventListener('click',function(){ open(p.id); });
      rows.appendChild(b);
    });
  };
  // the numbers on the rows, asked for each time the list shows
  const ask=function(){
    const d=window.desktop;
    if(d&&d.appsStatus)d.appsStatus().then(function(s){ counts.apps=((s&&s.apps)||[]).filter(function(a){ return a.connected&&!a.problem; }).length; if(!page)drawRows(); }).catch(function(){});
    if(d&&d.howtosList)d.howtosList().then(function(l){ counts.notes=(l||[]).length; if(!page)drawRows(); }).catch(function(){});
  };
  const drawSched=function(){
    sched.textContent='';
    const list=apScheduled(state.tasks);
    if(!list.length){ sched.appendChild(el('p','settings-hint','Nothing yet. Open an Agent task and set it to repeat, or to run when something happens.')); return; }
    list.forEach(function(t){
      const b=el('button','ap-row'); b.type='button';
      const rep=t.repeat&&t.repeat.every;
      const line=rep?repeatText(t.repeat)+(t.nextRun?' · next '+fmtWhen(t.nextRun):''):'Runs '+triggerText(t.trigger);
      const text=el('span','ap-text'); text.appendChild(el('b',null,t.title||'Untitled')); text.appendChild(el('span',null,line));
      b.appendChild(icon('scheduled')); b.appendChild(text); b.appendChild(el('span','ap-go','›'));
      b.title='Open this task to change or stop it';
      b.addEventListener('click',function(){ setSettingsOpen(false); openTaskById(t.id); });
      sched.appendChild(b);
    });
  };
  // mark the sections of the part showing, which agent-profile.css then shows alone
  const mark=function(){
    const p=AP_PAGES.filter(function(x){ return x.id===page; })[0];
    groups.forEach(function(g){
      let first=true;
      [].slice.call(g.children).forEach(function(s){
        if(!s.classList.contains('settings-sub'))return;
        const mine=!!p&&!!p.secs&&p.secs.indexOf(s.id)!==-1;
        s.classList.toggle('ap-on',mine);
        s.classList.toggle('ap-first',mine&&!s.hidden&&first);
        if(mine&&!s.hidden)first=false;
      });
      if(p&&p.secs)g.open=true;
    });
    return p;
  };
  // show one part, or the list
  const show=function(id){
    page=id||'';
    if(page)document.body.dataset.apPage=page; else delete document.body.dataset.apPage;
    const p=mark();
    if(headTitle)headTitle.textContent=p?p.title:'';
    if(page==='behavior'&&$('prefsSection'))$('prefsSection').open=true;
    if(page==='scheduled')drawSched();
    if(!page){ drawRows(); ask(); }
    window.scrollTo(0,0);
  };
  const open=function(id){
    if(id==='apps'){ window.openApps(); return; } // their own page (apps.js); it closes Settings as it opens
    if(id==='activity'){ // the log under the Agent tab's tasks
      const tab=agentTab(); if(!tab)return;
      setSettingsOpen(false); tab.click();
      const log=$('actionsSection'); if(log){ log.open=true; requestAnimationFrame(function(){ log.scrollIntoView({block:'start'}); }); }
      return;
    }
    show(id);
  };
  const leave=function(){
    if(!inProfile())return;
    document.body.classList.remove('agent-profile'); delete document.body.dataset.apPage; page='';
    groups.forEach(function(g){ g.querySelectorAll('.ap-on,.ap-first').forEach(function(s){ s.classList.remove('ap-on','ap-first'); }); });
    if(headTitle)headTitle.textContent='Settings';
  };

  // open the profile, on its list or straight on one part
  window.openAgentProfile=function(id){
    setSettingsOpen(true);
    document.body.classList.add('agent-profile');
    show(AP_PAGES.some(function(p){ return p.id===id&&(p.secs||p.id==='scheduled'); })?id:'');
  };
  // Settings is about to show this node (openSettingsAt, a "Fix" line): the profile opens on its part when it
  // is one of the Agent's, and steps aside when it is not. → true when the profile took it
  window.agentProfileFor=function(node){
    const g=node&&groups.filter(function(x){ return x.contains(node); })[0];
    if(!g){ leave(); return false; }
    let s=node; while(s&&s.parentElement!==g)s=s.parentElement;
    window.openAgentProfile(s?apPageOf(s.id):'');
    return true;
  };
  // Back and Esc inside one part return to the list. → true when that is what happened
  window.agentProfileBack=function(){ if(!inProfile()||!page)return false; show(''); return true; };
  window.agentProfileClosed=leave;

  // his name opens it: the header on a computer, the pill over the chat on a phone
  const toggle=function(){ if(inProfile())setSettingsOpen(false); else window.openAgentProfile(); };
  const h1=document.querySelector('main>.top h1');
  if(h1){
    h1.classList.add('ap-name'); h1.tabIndex=0; h1.setAttribute('role','button'); h1.title='Romulus: what he knows, may use and does';
    h1.addEventListener('click',toggle);
    h1.addEventListener('keydown',function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); toggle(); } });
  }
  const pill=$('homeWho'); if(pill)pill.addEventListener('click',function(){ window.openAgentProfile(); });

  // a section that turns up or goes away (each script unhides its own) changes which rows show
  let queued=false;
  new MutationObserver(function(){
    if(queued||!inProfile())return;
    queued=true; requestAnimationFrame(function(){ queued=false; if(!inProfile())return; mark(); if(!page)drawRows(); });
  }).observe(panel,{subtree:true,attributes:true,attributeFilter:['hidden']});
})();
}
