/* Settings → Agent → Apps: the apps the Agent may use (Notion, Todoist, Zapier and the rest of
   agent/apps-catalog.js). Each row is one app: Connect opens its own sign-in in the browser; once connected it
   shows Check and Disconnect, and a switch for whether the Agent may make and edit things there without asking
   (deleting, sending and paying always wait for a yes, and so does every change in the apps marked that way).
   "Another app" takes the address of an app that isn't listed. One row is no company's app: "Folder on this
   computer", a folder he picks that the Agent may read and sort files in (agent/folder-tools.js). Only names and on/off come from the main
   process (agent/apps.js through preload.js), never a token. Computer only: the phone has no window.desktop.
   appsShown() and appsLine() are plain and load in node for the tests (test/apps-page.test.js).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* the rows to draw for what is typed in the search box: connected ones first, then each group in the
   catalog's order → [{ head }, app, app, { head }, ...] */
function appsShown(apps, q){
  const want=String(q||'').trim().toLowerCase();
  const hit=function(a){ return !want||(a.name+' '+a.about+' '+a.group).toLowerCase().indexOf(want)>=0; };
  const list=(apps||[]).filter(hit), out=[];
  const on=list.filter(function(a){ return a.connected||a.problem; });
  if(on.length){ out.push({head:'Connected'}); on.forEach(function(a){ out.push(a); }); }
  const groups=[];
  list.forEach(function(a){ if(on.indexOf(a)<0&&groups.indexOf(a.group)<0)groups.push(a.group); });
  groups.forEach(function(g){ out.push({head:g}); list.forEach(function(a){ if(on.indexOf(a)<0&&a.group===g)out.push(a); }); });
  return out;
}
// the small line under an app's name
function appsLine(a){
  if(a.problem)return a.problem;
  if(!a.connected)return a.about;
  if(a.local)return 'Using '+(a.dir||'your folder')+'. Name it in a task, like “sort my folder”. '+(a.changes
    ?'It can read files and make, copy and move them; replacing or removing a file waits for your yes.'
    :'It can read files; any change waits for your yes.')+' Nothing is deleted: removed files go to “Removed by Romulus” inside it.'
    +(a.code?' Scripts are on: a script can do anything you can on this computer, so each one is shown to you and runs only after your yes.':'');
  if(a.final)return 'Connected. It can look things up; every change waits for your yes.';
  return a.changes?'Connected. It can look things up and make or edit things; deleting and sending wait for your yes.'
    :'Connected. It can look things up; any change waits for your yes.';
}

if(typeof module!=='undefined'&&module.exports){ module.exports={appsShown:appsShown,appsLine:appsLine}; }
else if(typeof document!=='undefined'&&window.desktop&&window.desktop.appsStatus&&document.getElementById('appsSection'))(function(){
  let appsState=null, busyId='';
  const say=function(t){ const n=$('appsStatusLine'); n.textContent=t||''; if(t)setTimeout(function(){ if(n.textContent===t)n.textContent=''; },6000); };
  const set=function(r){ if(r&&r.status)appsState=r.status; draw(); };
  // a button that waits on the main process, then redraws with what came back
  const run=async function(id,busyText,call,okText){
    busyId=id; say(busyText); draw();
    let r=null;
    try{ r=await call(); }catch(e){ r={ok:false,error:'something went wrong'}; }
    busyId=''; set(r);
    say(r&&r.ok?(typeof okText==='function'?okText(r):okText):'Didn’t work: '+((r&&r.error)||'unknown'));
  };
  const btn=function(box,cls,text,fn){ const b=el('button',cls,text); b.addEventListener('click',function(){ fn(b); }); box.appendChild(b); return b; };

  function row(a){
    const box=el('div','apps-row'+(a.connected?' on':''));
    const top=el('div','apps-top'); box.appendChild(top);
    const text=el('div','apps-text'); top.appendChild(text);
    text.appendChild(el('b','',a.name));
    text.appendChild(el('span','apps-line'+(a.problem?' warn':''),appsLine(a)));
    const acts=el('div','apps-acts'); top.appendChild(acts);
    const busy=busyId===a.id;
    if(a.local){
      // his folder: picked in the system's own folder window, no sign-in
      btn(acts,'ghost mono',busy?'Pick it in the window…':a.connected?'Change folder':'Pick a folder',function(){
        run(a.id,'Pick a folder in the window that opened…',function(){ return window.desktop.appsConnect(a.id); },'The Agent can use that folder now'); }).disabled=!!busyId;
      if(a.connected)btn(acts,'ghost mono','Stop using it',function(b){
        if(b.dataset.sure!=='1'){ b.dataset.sure='1'; b.textContent='Press again to stop'; return; }
        run(a.id,'',function(){ return window.desktop.appsDisconnect(a.id); },'The Agent no longer uses that folder. Your files are untouched.'); });
    } else if(a.connected){
      btn(acts,'ghost mono','Check',function(){ run(a.id,'Asking '+a.name+'…',function(){ return window.desktop.appsTest(a.id); },function(r){ return a.name+' answered: '+r.tools+' things it can do'; }); }).disabled=busy;
      btn(acts,'ghost mono','Disconnect',function(b){
        if(b.dataset.sure!=='1'){ b.dataset.sure='1'; b.textContent='Press again to disconnect'; return; }
        run(a.id,'Disconnecting…',function(){ return window.desktop.appsDisconnect(a.id); },a.name+' disconnected'); });
    } else if(a.auth==='token'){
      // no browser sign-in for this one: a token made in the app itself
    } else {
      const b=btn(acts,a.problem?'btn-accent':'ghost mono',busy?'Finish in your browser…':a.problem?'Connect again':'Connect',function(){
        run(a.id,'Finish signing in to '+a.name+' in your browser…',function(){ return window.desktop.appsConnect(a.id); },a.name+' connected'); });
      b.disabled=!!busyId;
      if(a.custom)btn(acts,'ghost mono','Remove',function(){ run(a.id,'Removing…',function(){ return window.desktop.appsDisconnect(a.id); },a.name+' removed'); });
    }
    if(!a.connected&&a.auth==='token'){
      const r=el('div','settings-row'); box.appendChild(r);
      const k=el('input','settings-inp'); k.type='password'; k.placeholder=a.tokenHint||'Paste a token from '+a.name; k.autocomplete='off'; k.style.cssText='flex:1;margin:0';
      r.appendChild(k);
      btn(r,'ghost mono','Connect',function(){ const v=k.value.trim(); if(!v)return;
        run(a.id,'Asking '+a.name+'…',function(){ return window.desktop.appsToken(a.id,v); },a.name+' connected'); }).disabled=!!busyId;
    }
    if(a.connected&&!a.final){
      const l=el('label','switch apps-switch'); const i=el('input'); i.type='checkbox'; i.checked=!!a.changes;
      const t=el('span','track'); t.setAttribute('aria-hidden','true');
      l.appendChild(i); l.appendChild(t); l.appendChild(el('span','',a.local?'Let the Agent make, copy and move files there without asking':'Let the Agent make and edit things in '+a.name+' without asking'));
      i.addEventListener('change',function(){ run(a.id,'',function(){ return window.desktop.appsChanges(a.id,i.checked); },a.local?(i.checked?'It can make, copy and move files there now':'It asks before any change there now'):i.checked?'It can make and edit things in '+a.name+' now':'It asks first in '+a.name+' now'); });
      box.appendChild(l);
    }
    if(a.connected&&a.local&&window.desktop.appsCode){
      // scripts: a program the Agent writes and runs there (agent/folder-code.js); each one waits for his yes
      const l=el('label','switch apps-switch'); const i=el('input'); i.type='checkbox'; i.checked=!!a.code;
      const t=el('span','track'); t.setAttribute('aria-hidden','true');
      l.appendChild(i); l.appendChild(t); l.appendChild(el('span','','Let the Agent write and run scripts there. It shows you each script and waits for your yes'));
      i.addEventListener('change',function(){ run(a.id,'',function(){ return window.desktop.appsCode(a.id,i.checked); },i.checked?'It can offer scripts now. None runs without your yes':'It no longer runs scripts'); });
      box.appendChild(l);
    }
    return box;
  }

  function draw(){
    const list=$('appsList'); if(!appsState)return;
    list.innerHTML='';
    const rows=appsShown(appsState.apps,$('appsSearch').value);
    if(!rows.length)list.appendChild(el('p','settings-hint','No app by that name. If it has its own address for AI assistants, add it under Another app. Many others work through Zapier.'));
    rows.forEach(function(r){ list.appendChild(r.head?el('div','apps-head',r.head):row(r)); });
    $('appsZapier').textContent=(appsState.zapier?'Zapier is connected, so these work too once you turn each one on in Zapier: ':'These have no sign-in of their own yet. Connect Zapier, turn the app on there, and the Agent can use it: ')+appsState.viaZapier.join(', ')+'.';
  }

  $('appsSearch').addEventListener('input',draw);
  $('appsAddBtn').addEventListener('click',function(){
    const url=$('appsAddUrl').value.trim(); if(!url){ say('Paste the app’s address first'); return; }
    run('add','Finish signing in in your browser…',function(){ return window.desktop.appsAdd(url,$('appsAddName').value,$('appsAddToken').value); },'Added');
    $('appsAddToken').value='';
  });
  window.desktop.appsStatus().then(function(s){ appsState=s; $('appsSection').hidden=false; draw(); }).catch(function(){});
})();
