/* The command bar: Ctrl+K (Cmd+K on a Mac) opens one box over whatever tab is showing.
   - Type to find a tab, a setting, a task or a note; Enter goes there.
   - Or type something new: "Add to my list" makes a task, "Ask the Agent" hands it to the Agent,
     "Save as a note" puts it on Notes. The likeliest one is first (home.js homeWho decides).
   - Arrows move, Enter chooses, Esc closes.
   Adding goes through addTask() (task-actions.js), so dates, repeats, tags and groceries work as in the add box.
   Finance is never searched from here.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── what matches, and in what order (test/command-bar.test.js) ── */
// how well the typed words fit a label: 0 is no match, higher is better
function cmdScore(q,text){
  q=String(q||'').toLowerCase().trim(); const t=String(text||'').toLowerCase();
  if(!q||!t)return 0;
  if(t===q)return 100;
  if(t.indexOf(q)===0)return 80;
  const words=t.split(/[^a-z0-9']+/).filter(Boolean);
  if(words.some(function(w){ return w.indexOf(q)===0; }))return 60;
  if(t.indexOf(q)!==-1)return 40;
  // every typed word starts a word of the label, in any order: "ai conn" finds "AI connections"
  const qs=q.split(/\s+/);
  if(qs.length>1&&qs.every(function(x){ return words.some(function(w){ return w.indexOf(x)===0; }); }))return 30;
  return 0;
}
function cmdTitle(t){ return String(t&&t.title||'').replace(/(^|\s)#(legion|research)\b/ig,' ').replace(/\s+/g,' ').trim(); }
function cmdShort(s,n){ s=String(s||'').replace(/\s+/g,' ').trim(); n=n||60; return s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'')+'…':s; }
/* The rows for what is typed.
   ctx: {commands:[{label,hint,words}], tasks:[{id,title,done,ws}], notes:[{id,text}], agent:bool, notesOn:bool, who:'me'|'agent'}
   → [{kind:'cmd'|'task'|'note'|'add'|'ask'|'keep', label, hint, i|id|text}] */
function cmdResults(query,ctx){
  const q=String(query||'').trim(); ctx=ctx||{};
  const commands=ctx.commands||[];
  if(!q)return commands.map(function(c,i){ return {kind:'cmd',i:i,label:c.label,hint:c.hint||''}; });
  const found=[];
  commands.forEach(function(c,i){
    const s=Math.max(cmdScore(q,c.label),cmdScore(q,c.label.replace(/^go to\s+/i,'')),c.words?cmdScore(q,c.words)-5:0);
    if(s>0)found.push({kind:'cmd',i:i,label:c.label,hint:c.hint||'',s:s+5});
  });
  const tasks=[];
  (ctx.tasks||[]).forEach(function(t){
    const title=cmdTitle(t), s=cmdScore(q,title);
    if(s>0)tasks.push({kind:'task',id:t.id,label:title,hint:(t.ws==='agent'?'Agent task':'Task')+(t.done?', done':''),s:s-(t.done?15:0)});
  });
  const notes=[];
  (ctx.notes||[]).forEach(function(n){
    const s=cmdScore(q,n.text);
    if(s>0)notes.push({kind:'note',id:n.id,label:cmdShort(n.text),hint:'Note',s:s-5});
  });
  const by=function(a,b){ return b.s-a.s; };
  const all=found.sort(by).slice(0,6).concat(tasks.sort(by).slice(0,6),notes.sort(by).slice(0,3)).sort(by);
  // something new: the likelier of "mine" and "the Agent's" first
  const say=cmdShort(q,48);
  const add={kind:'add',text:q,label:'Add “'+say+'” to my list',hint:'New task'};
  const ask={kind:'ask',text:q,label:'Ask the Agent: “'+say+'”',hint:'Agent'};
  const make=!ctx.agent?[add]:ctx.who==='agent'?[ask,add]:[add,ask];
  if(ctx.notesOn)make.push({kind:'keep',text:q,label:'Save “'+say+'” as a note',hint:'Notes'});
  const strong=all.length&&all[0].s>=60; // a clear hit goes first; otherwise what is typed is something new
  return (strong?all.concat(make):make.concat(all)).map(function(r){ delete r.s; return r; });
}
if (typeof module !== 'undefined' && module.exports) module.exports = { cmdScore, cmdResults, cmdTitle, cmdShort };

/* ── the page ── */
if (typeof document !== 'undefined') {
const cmdBar={open:false,rows:[],sel:0,commands:[],back:null,box:null,input:null,list:null};

// the tabs showing now, and the settings worth jumping to
function cmdCommands(){
  const out=[];
  document.querySelectorAll('.tabs .tab').forEach(function(b){
    if(b.hidden||b.classList.contains('tab-off'))return;
    out.push({label:'Go to '+b.textContent.trim(),hint:'Tab',run:function(){ setSettingsOpen(false); b.click(); }});
  });
  out.push({label:'Settings',hint:'Open',words:'preferences options',run:function(){ setSettingsOpen(true); }});
  [['AI connections','agentGroup','aiSection','claude chatgpt gemini key model'],
   ['Who does Agent tasks','agentGroup','routingSection','routing lane'],
   ['Local model','agentGroup','localSection','mini pc'],
   ['Morning look-ahead','agentGroup','lookAheadSection','briefing'],
   ['Calendar and email','calGroup','gcalSection','google gmail outlook accounts'],
   ['Sync and devices','','syncSection','pair phone add a device'],
   ['Tabs','','tabsSection','show hide'],
   ['Theme','','themeSection','colors look appearance'],
   ['Import tasks','moreGroup','importSection','todoist csv']
  ].forEach(function(s){
    const p=$(s[2]); if(!p||p.hidden)return;
    out.push({label:s[0],hint:'Settings',words:s[3],run:function(){ openSettingsAt(s[1],s[2]); }});
  });
  if(window.openAgentProfile)out.push({label:'Romulus',hint:'Open',words:'agent profile behavior memory scheduled repeating permissions',run:function(){ window.openAgentProfile(); }});
  if(window.openApps)out.push({label:'Apps the Agent can use',hint:'Open',words:'notion todoist zapier connect connectors',run:function(){ window.openApps(); }});
  [['light','Light'],['dark','Dark'],['system','Match the computer']].forEach(function(m){
    out.push({label:'Theme: '+m[1],hint:'Look',words:m[0]+' mode',run:function(){ setThemeMode(m[0]); }});
  });
  if(syncEnabled())out.push({label:'Sync now',hint:'Sync',words:'refresh update',run:function(){ syncNow(); voiceToast('Syncing…'); }});
  return out;
}
function cmdNotesOn(){ const b=$('tabIdeas'); return !!b&&!b.hidden&&!b.classList.contains('tab-off'); }

// a new task, mine or the Agent's, made the way the add box makes it; the add box keeps what was being typed in it
async function cmdAdd(text,who){
  const keep={title:$('newTitle').value,due:$('newDue').value,time:$('newTime').value,tag:$('newTag').value};
  // the date's end, reminder and repeat go when the date box is emptied (due-picker.js), so they are kept too
  const more=['newDueEnd','newEndTime','newRemind','newRepeat'], keepMore=more.map(function(id){ return $(id).value; });
  const before={}; state.tasks.forEach(function(t){ before[t.id]=1; });
  const mine=who==='me'?homeMine(text):null;
  $('newTitle').value=mine?mine.title:text;
  $('newDue').value=''; $('newTime').value=''; $('newTag').value='';
  addWsOverride=who==='agent'?'agent':mine.ws==='work'&&workConfigured()?'work':'personal';
  let res, sameId=null;
  try{ res=await addTask(); }catch(e){ res='error'; } finally{ addWsOverride=null; }
  if(res==='same'&&sameAskHeld){ sameId=sameAskHeld.id; hideSameAsk(); }
  $('newTitle').value=keep.title; $('newDue').value=keep.due; $('newTime').value=keep.time; $('newTime').disabled=!keep.due; $('newTag').value=keep.tag;
  more.forEach(function(id,i){ $(id).value=keepMore[i]; });
  if(document.activeElement===$('newTitle')&&!keep.title)$('newTitle').blur();
  if(res==='error'){ voiceToast('That didn’t go through. Try it again.',true); return; }
  if(sameId){ openTaskById(sameId); voiceToast('You already have this one.'); return; }
  const made=state.tasks.find(function(t){ return !before[t.id]; });
  if(!made)return; // groceries, or sent to someone in the group: addTask said so itself
  // it shows on Home too, where the Agent's answer is written out
  const thread=homeThreadLoad(); thread.push({said:text,at:Date.now(),id:made.id}); homeThreadSave(thread); renderHome();
  if(who==='agent')openTaskById(made.id); // where the answer lands
  else voiceToast('Added to your list'+(made.due?', '+dateInfo(made.due,made.dueTime).text:'')+'.');
}
function cmdKeep(text){
  ideaAddCard('',text);
  if(state.activeTab==='ideas')drawIdeas();
  voiceToast('Saved on Notes.');
}
function cmdOpenNote(id){
  setSettingsOpen(false); switchTab('ideas');
  requestAnimationFrame(function(){
    const c=document.querySelector('.idea-card[data-id="'+id+'"]'); if(!c)return;
    c.scrollIntoView({block:'center'});
    c.classList.remove('settings-flash'); void c.offsetWidth; c.classList.add('settings-flash');
  });
}
function cmdRun(r){
  if(!r)return;
  cmdClose(false);
  if(r.kind==='cmd'){ const c=cmdBar.commands[r.i]; if(c)c.run(); }
  else if(r.kind==='task'){ setSettingsOpen(false); openTaskById(r.id); }
  else if(r.kind==='note')cmdOpenNote(r.id);
  else if(r.kind==='add')cmdAdd(r.text,'me');
  else if(r.kind==='ask')cmdAdd(r.text,'agent');
  else if(r.kind==='keep')cmdKeep(r.text);
}

function cmdDraw(){
  const q=cmdBar.input.value;
  cmdBar.rows=cmdResults(q,{
    commands:cmdBar.commands,
    tasks:state.tasks.map(function(t){ return {id:t.id,title:t.title,done:t.done,ws:taskWs(t)}; }),
    notes:cmdNotesOn()?state.ideas.cards.map(function(c){ return {id:c.id,text:c.text}; }):[],
    agent:agentAvailable(), notesOn:cmdNotesOn(), who:homeWho(q)
  });
  if(cmdBar.sel>=cmdBar.rows.length)cmdBar.sel=0;
  const list=cmdBar.list; list.textContent='';
  cmdBar.rows.forEach(function(r,i){
    const row=el('div','cmd-row'+(i===cmdBar.sel?' on':'')); row.setAttribute('role','option'); row.id='cmdRow'+i;
    row.setAttribute('aria-selected',String(i===cmdBar.sel));
    row.appendChild(el('span','cmd-label',r.label));
    if(r.hint)row.appendChild(el('span','cmd-hint mono',r.hint));
    row.addEventListener('mousemove',function(){ if(cmdBar.sel!==i)cmdPick(i); });
    row.addEventListener('click',function(){ cmdRun(r); });
    list.appendChild(row);
  });
  cmdBar.input.setAttribute('aria-activedescendant',cmdBar.rows.length?'cmdRow'+cmdBar.sel:'');
}
function cmdPick(i){
  const n=cmdBar.rows.length; if(!n)return;
  cmdBar.sel=(i+n)%n;
  [].forEach.call(cmdBar.list.children,function(row,k){ row.classList.toggle('on',k===cmdBar.sel); row.setAttribute('aria-selected',String(k===cmdBar.sel)); });
  cmdBar.input.setAttribute('aria-activedescendant','cmdRow'+cmdBar.sel);
  const on=cmdBar.list.children[cmdBar.sel]; if(on)on.scrollIntoView({block:'nearest'});
}
function cmdBuild(){
  const back=el('div','cmd-backdrop'); back.hidden=true;
  const box=el('div','cmd-box'); box.setAttribute('role','dialog'); box.setAttribute('aria-label','Command bar');
  const input=el('input','cmd-input'); input.type='text'; input.autocomplete='off'; input.spellcheck=false;
  input.placeholder='Search, go somewhere, add a task or ask the Agent';
  input.setAttribute('role','combobox'); input.setAttribute('aria-expanded','true'); input.setAttribute('aria-controls','cmdList'); input.setAttribute('aria-label','Search or type a command');
  const list=el('div','cmd-list'); list.id='cmdList'; list.setAttribute('role','listbox');
  const foot=el('div','cmd-foot mono','Arrows to move, Enter to choose, Esc to close');
  box.appendChild(input); box.appendChild(list); box.appendChild(foot); back.appendChild(box); document.body.appendChild(back);
  back.addEventListener('mousedown',function(e){ if(e.target===back)cmdClose(true); });
  input.addEventListener('input',function(){ cmdBar.sel=0; cmdDraw(); });
  cmdBar.back=back; cmdBar.box=box; cmdBar.input=input; cmdBar.list=list;
}
function cmdOpen(){
  if(!cmdBar.back)cmdBuild();
  cmdBar.from=document.activeElement;
  cmdBar.commands=cmdCommands();
  cmdBar.open=true; cmdBar.sel=0; cmdBar.input.value='';
  cmdBar.back.hidden=false; cmdDraw(); cmdBar.input.focus();
}
// refocus: Esc puts the keyboard back where it was; a chosen row goes where it leads
function cmdClose(refocus){
  if(!cmdBar.open)return;
  cmdBar.open=false; cmdBar.back.hidden=true; cmdBar.input.blur();
  const f=cmdBar.from; cmdBar.from=null;
  if(refocus&&f&&f.isConnected&&f.focus)f.focus();
}
// on the window, before anything else: it works from inside a text box, Settings or the live view,
// and while it is open no key reaches the lists underneath
window.addEventListener('keydown',function(e){
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='k'){
    e.preventDefault(); e.stopImmediatePropagation();
    if(cmdBar.open)cmdClose(true); else cmdOpen();
    return;
  }
  if(!cmdBar.open)return;
  e.stopImmediatePropagation();
  if(e.key==='Escape'){ e.preventDefault(); cmdClose(true); }
  else if(e.key==='ArrowDown'){ e.preventDefault(); cmdPick(cmdBar.sel+1); }
  else if(e.key==='ArrowUp'){ e.preventDefault(); cmdPick(cmdBar.sel-1); }
  else if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); cmdRun(cmdBar.rows[cmdBar.sel]); }
  else if(e.key==='Tab')e.preventDefault(); // the keyboard stays in the box
},true);
}
