/* The lists: rendering a list (Human, Agent, School, Work) and the three-line filter menu over it.
   A task's row is task-row.js, its open panel task-panel.js, and the cards above the list list-cards.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── render ── */
let renderWaiting=false; // a phone, mid-answer: the redraw is held until the box is left
// the filter menu under the three-line button: open or not; a tap anywhere else, or Escape, closes it
let fmenuOpen=false;
let fmenuSubs={}; // which of the tag groups (Classes, Other) he opened or shut since the menu opened
function fmenuIsClass(tg){ return /^[A-Za-z]{2,5}[ -]?\d{3,4}[A-Za-z]?$/.test(String(tg).trim()); } // "ECN 322", "HIST 1700"
document.addEventListener('click',function(e){
  if(fmenuOpen&&!(e.target.closest&&e.target.closest('.fmenu-wrap'))){ fmenuOpen=false; render(); }
});
document.addEventListener('keydown',function(e){ if(fmenuOpen&&e.key==='Escape'){ fmenuOpen=false; render(); } });
// The three-line filter button and its menu, put into box. Used by the To do tab and by Home's own list
// (home.js), so one choice holds on both. wsOn: offer All / Personal / Work as well as the tags.
function fmenuDraw(box,tags,wsOn){
  const wrap=el('span','fmenu-wrap');
  const now=[];
  if(wsOn&&state.wsFilter)now.push(state.wsFilter==='work'?'Work':'Personal');
  if(state.filter!==null)now.push(state.filter);
  const mb=el('button','fmenu-btn'+(now.length?' active':'')); mb.type='button';
  mb.setAttribute('aria-label','Filter tasks'); mb.setAttribute('aria-expanded',fmenuOpen?'true':'false'); mb.title='Filter tasks';
  mb.appendChild(el('span','fmenu-lines'));
  if(now.length)mb.appendChild(el('span','fmenu-now',now.join(' · '))); // what is filtered now, so a short list is no surprise
  // render() swaps this button for a new one, so the tap must not reach the close-on-tap-elsewhere check
  mb.addEventListener('click',function(e){ e.stopPropagation(); fmenuOpen=!fmenuOpen; fmenuSubs={}; render(); });
  wrap.appendChild(mb);
  if(fmenuOpen){
    const menu=el('div','fmenu'); menu.setAttribute('role','menu');
    const item=function(label,on,pick){
      const b=el('button','fmenu-item'+(on?' on':''),label); b.type='button'; b.setAttribute('role','menuitemradio'); b.setAttribute('aria-checked',on?'true':'false');
      b.addEventListener('click',function(e){ e.stopPropagation(); pick(); fmenuOpen=false; render(); });
      menu.appendChild(b);
    };
    if(wsOn){
      if(tags.length)menu.appendChild(el('div','fmenu-head','List'));
      [['All',null],['Personal','personal'],['Work','work']].forEach(function(pair){
        item(pair[0],state.wsFilter===pair[1],function(){ state.wsFilter=pair[1]; });
      });
    }
    if(tags.length){
      if(wsOn){ menu.appendChild(el('div','fmenu-rule')); menu.appendChild(el('div','fmenu-head','Tags')); }
      item('All tags',state.filter===null,function(){ state.filter=null; });
      const tagItem=function(tg,sub){ item(tg,state.filter===tg,function(){ state.filter=tg; }); if(sub)menu.lastChild.classList.add('sub'); };
      // class codes ("ECN 322") and the rest each fold under their own line, so the menu stays short;
      // the one holding the tag in use starts open
      const classes=tags.filter(fmenuIsClass), other=tags.filter(function(tg){ return !fmenuIsClass(tg); });
      if(classes.length&&other.length){
        [['Classes',classes],['Other',other]].forEach(function(g){
          const open=fmenuSubs[g[0]]!==undefined?fmenuSubs[g[0]]:g[1].indexOf(state.filter)!==-1;
          const sb=el('button','fmenu-sub',g[0]); sb.type='button'; sb.setAttribute('aria-expanded',open?'true':'false');
          sb.appendChild(el('span','fmenu-count',String(g[1].length)));
          sb.addEventListener('click',function(e){ e.stopPropagation(); fmenuSubs[g[0]]=!open; render(); });
          menu.appendChild(sb);
          if(open)g[1].forEach(function(tg){ tagItem(tg,true); });
        });
      } else tags.forEach(function(tg){ tagItem(tg,false); });
    }
    wrap.appendChild(menu);
  }
  box.appendChild(wrap);
}
function render(){
  if(typeof updatePlanBtn==='function')updatePlanBtn(); // swipe.js: how many cards wait in Plan your day
  if(state.activeTab==='home'&&typeof renderHome==='function')renderHome(); // home.js: its thread and lists are drawn from the same tasks
  if(typeof drawWelcomeCard==='function')drawWelcomeCard(); // welcome.js: the first-launch card, on To do only
  if(typeof drawSyncNudge==='function')drawSyncNudge(); // welcome.js: nothing syncing yet → recommend it
  if(typeof demoDraw==='function')demoDraw(); // demo.js: the example to-dos are on the list → say so
  // a background sync or Claude's answer re-renders the list; if you were typing an
  // answer, put the cursor back so your next keystrokes don't hit list shortcuts
  const ae=document.activeElement;
  const typing=!!(ae&&ae.dataset&&(ae.dataset.replyFor||ae.dataset.draftFor));
  // on a phone the rebuilt box can't take the keyboard back (only a tap opens it), so the redraw waits until you
  // leave the box: a moment after, so a tap on Send or a chevron lands on the buttons it was aimed at
  if(typing&&touchDevice()){
    if(!renderWaiting){ renderWaiting=true; ae.addEventListener('blur',function(){ setTimeout(function(){ if(renderWaiting){ renderWaiting=false; render(); } },300); },{once:true}); }
    return;
  }
  renderWaiting=false;
  if(typing){
    const attr=ae.dataset.replyFor?'data-reply-for':'data-draft-for', id=ae.dataset.replyFor||ae.dataset.draftFor, s=ae.selectionStart, e=ae.selectionEnd;
    queueMicrotask(function(){
      const ta=document.querySelector('textarea['+attr+'="'+id+'"]');
      if(ta&&document.activeElement!==ta){ ta.focus(); try{ ta.setSelectionRange(s,e); }catch(err){} }
    });
  }
  // a pulsing dot on the Agent tab while any task is running, so you see it from other tabs
  const anyWorking=state.tasks.some(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='working'&&!quietLook(t); });
  const ta=$('tabAgent'); if(ta){ ta.classList.toggle('busy',anyWorking); ta.title=anyWorking?'The Agent is working on a task':''; }
  const onAgent=state.activeTab==='agent', onSchool=state.activeTab==='school', onWork=state.activeTab==='work', onFamily=state.activeTab==='family';
  const tab=onAgent?'agent':onSchool?'school':onWork?'work':onFamily?'family':'list';
  // the Group tab: family.js decides when it shows (everyone on the Romulus server, or anyone in a group)
  if(typeof famShowTab==='function')famShowTab();
  // every tab shows from the start; one whose list isn't connected yet says how to connect it
  const unconnected=onAgent?!agentAvailable():onSchool?!schoolConfigured():onWork?!workConfigured():onFamily?!familyConfigured():false;
  document.querySelector('.composer').hidden=unconnected||state.activeTab==='home'||(typeof isViewTab==='function'&&isViewTab(state.activeTab)); // a background sync re-renders from any tab: keep the box off the tabs that hide it (switchTab)
  $('searchBox').hidden=unconnected;
  $('connectCard').hidden=!unconnected;
  if(unconnected){
    const what=onAgent?['Agent','agent','Hand tasks to the Agent. It comes back when it needs you.']
      :onSchool?['School','school','Your assignments, with due dates pulled in from your course calendars.']
      :onFamily?['Family','family','One list everyone on your family plan keeps together: groceries, chores, a trip. Changes show up on everyone’s devices as they happen, end-to-end encrypted.']
      :['Work','work','A second list that syncs with your work project.'];
    $('connectTitle').textContent=onFamily?'Share a list with your family':'Connect your '+what[0]+' list';
    $('connectText').textContent=what[2]+(onFamily?' Start it, or join with the code someone on your plan gave you, in Settings.':' It’s shared online between your computer'+(onAgent?', phone and mini PC':' and phone')+', so it needs connecting once.');
    $('connectBtn').setAttribute('data-ws',what[1]);
  }
  const tasks=state.tasks.filter(function(t){ return inTab(t,tab); });
  // a tag named like a list ("work") would repeat the Personal/Work chips above,
  // so it gets no chip of its own; the tasks keep their tag
  const listNamed=function(tg){ return workConfigured()&&['personal','work'].indexOf(tg.toLowerCase())!==-1; };
  const tags=[]; tasks.forEach(function(t){ if(t.tag&&!listNamed(t.tag)&&tags.indexOf(t.tag)===-1)tags.push(t.tag); }); tags.sort(function(a,b){ return a.localeCompare(b); });
  if(state.filter&&tags.indexOf(state.filter)===-1)state.filter=null;
  const dl=$('tagOptions'); dl.innerHTML='';
  tags.forEach(function(tg){ const o=document.createElement('option'); o.value=tg; dl.appendChild(o); });

  const open=tasks.filter(function(t){ return !t.done; });
  let overdue=0,dueToday=0;
  open.forEach(function(t){ if(!t.due)return; const d=dateInfo(t.due,null,t.dueEnd).diff; if(d<0)overdue++; else if(d===0)dueToday++; });
  let cHtml=open.length+' open';
  if(overdue)cHtml+=' &middot; <span class="warn">'+overdue+' overdue</span>';
  else if(dueToday)cHtml+=' &middot; '+dueToday+' due today';
  // parked = you've seen it and set it aside: still there, but no longer counted as needing you
  const needing=state.tasks.filter(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&!t.parked; })
    .sort(function(a,b){ return getSortKey(a)-getSortKey(b); }); // same order as the Agent tab
  $('counts').innerHTML=cHtml;
  // one count, not a chip per task: the tasks themselves wear a "needs you" badge on the Agent tab.
  // Tapping it opens the next one that needs you, so tapping again walks through them
  const nb=$('needsBar'); nb.innerHTML=''; nb.hidden=!needing.length;
  if(needing.length){
    const at=state.activeTab==='agent'?needing.findIndex(function(t){ return t.id===state.selectedId; }):-1;
    const c=el('button','needs-chip'+(at!==-1?' on':''));
    c.textContent=needing.length+(needing.length===1?' needs you':' need you');
    c.title=needing.map(function(t){ return t.title; }).slice(0,12).join('\n')+(needing.length>12?'\n…':''); // the names live in the hover
    c.addEventListener('click',function(){ openTaskById(needing[(at+1)%needing.length].id); });
    nb.appendChild(c);
  }
  $('newAttBtn').hidden=!onAgent||!attachProfile(); drawComposerAtts();
  $('legionBtn').hidden=!onAgent; if(!onAgent)setLegion(false);
  $('newTitle').placeholder=onAgent&&legionOn?'What should the legion research?':onAgent?'Add a task for the Agent…':onSchool?'Add an assignment… (tag = class)':onWork?'Add a work task…':onFamily?'Add something for the family…':'Add a task…';

  // filters: one three-line button that opens a menu, the same on the computer and the phone.
  // The list choices (All / Personal / Work) show only when a work list is connected, and not on the Agent tab.
  const wsOn=workConfigured()&&tab==='list';
  if(!workConfigured()&&state.wsFilter)state.wsFilter=null;
  const fl=$('filters'); fl.innerHTML='';
  if(wsOn||tags.length){
    fl.hidden=false;
    fmenuDraw(fl,tags,wsOn);
  } else { fl.hidden=true; if(tab!=='home')fmenuOpen=false; }

  const q=state.search;
  const visible=function(t){
    if(tab==='list'&&state.wsFilter){ const w=taskWs(t); if(state.wsFilter==='work'?w!=='work':w==='work')return false; } // Personal includes school
    if(state.filter!==null&&t.tag!==state.filter)return false;
    if(!q)return true;
    if(t.title.toLowerCase().indexOf(q)!==-1)return true;
    if(t.tag&&t.tag.toLowerCase().indexOf(q)!==-1)return true;
    return t.subs.some(function(s){ return s.title.toLowerCase().indexOf(q)!==-1; });
  };
  const openVis=open.filter(visible).slice().sort(function(a,b){ return getSortKey(a)-getSortKey(b); });
  navOrder=openVis.map(function(t){ return t.id; });
  if(state.selectedId&&navOrder.indexOf(state.selectedId)===-1)state.selectedId=null;
  drawLupaStuck(onAgent||tab==='list',tab==='list'); // agent-live-view.js: the local model's browser, when it stopped on a task (Human tab too, his verification steps first)
  drawLupaFiles(onAgent); // agent-chat.js: what the mini PC's browser downloaded
  if(typeof famDrawIncoming==='function')famDrawIncoming(tab==='list'); // family.js: to-dos sent to me, Add / No thanks
  drawYesPrompts(tab==='list'?needing:[]);
  drawSuggestions(tab==='list');
  const ol=$('openList'); ol.innerHTML='';
  openVis.forEach(function(t){ ol.appendChild(buildRow(t,true)); });
  ol.classList.toggle('has-dates',openVis.some(function(t){ return !!t.due; })); // the date column is only there while a row has one

  const es=$('emptyState');
  if(unconnected){ es.hidden=true; }
  else if(tasks.length===0){ es.hidden=false; es.textContent=onAgent?'No tasks for the Agent yet. Add one above.':onSchool?'No assignments yet — add one above (put the class in the tag).':onWork?'No work tasks yet — add one above.':'Nothing here yet — add your first task above.'; }
  else if(openVis.length===0){
    es.hidden=false;
    es.textContent=q?'No matches for "'+$('searchBox').value.trim()+'".':(state.filter?'Nothing open under "'+state.filter+'".':'All clear.');
  }
  else { es.hidden=true; }
  if(typeof drawAgentSetup==='function')drawAgentSetup(onAgent,tasks,es); // welcome.js: no AI connected yet → say so here

  const doneVis=tasks.filter(function(t){ return t.done; }).filter(visible).sort(function(a,b){ return b.created-a.created; });
  const ds=$('doneSection');
  if(doneVis.length){
    ds.hidden=false;
    $('doneToggle').textContent=(state.showDone?'\u25BE':'\u25B8')+' done \u00B7 '+doneVis.length;
    $('clearDone').textContent=state.confirmClear?'sure?':'clear';
    const dlst=$('doneList'); dlst.hidden=!state.showDone; dlst.innerHTML='';
    if(state.showDone)doneVis.forEach(function(t){ dlst.appendChild(buildRow(t,false)); });
    dlst.classList.toggle('has-dates',state.showDone&&doneVis.some(function(t){ return !!t.due; }));
  } else { ds.hidden=true; state.confirmClear=false; }
  markWrappedRows();
}
// a row whose chips didn't fit beside the title (they dropped to a line under it) gets 'wrapped', so that line
// starts under the title instead of floating mid-row, pushed over by the empty date column and the hover buttons
function markWrappedRows(){
  const rows=Array.prototype.slice.call(document.querySelectorAll('#openList > .task > .row, #doneList > .task > .row'));
  rows.forEach(function(r){ r.classList.remove('wrapped'); }); // measure each row as it lays out on its own
  const wrapped=rows.map(function(r){ const ti=r.querySelector('.title'), m=r.querySelector('.meta'); return !!(ti&&m&&m.getBoundingClientRect().top>=ti.getBoundingClientRect().bottom-1); });
  rows.forEach(function(r,i){ if(wrapped[i])r.classList.add('wrapped'); });
}
if(typeof window!=='undefined'){
  let wrapTimer=null;
  window.addEventListener('resize',function(){ clearTimeout(wrapTimer); wrapTimer=setTimeout(markWrappedRows,100); });
  if(typeof document!=='undefined'&&document.fonts&&document.fonts.ready)document.fonts.ready.then(markWrappedRows);
}
