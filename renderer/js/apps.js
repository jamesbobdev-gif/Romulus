/* The Apps tab, its own tab in the tab bar on a computer, also opened by the button at the top left of every tab (and Ctrl+K): the apps the Agent may use (Notion, Todoist, Zapier and the rest of
   agent/apps-catalog.js). A search box with a filter (All, Connected, Not connected), then sections: Needs
   attention (a sign-in ran out), Connected, and the rest by kind. Each row is one app, laid out like Claude's
   plugin list: the switch on the right connects it (its own sign-in in the browser) or, turned off twice,
   disconnects it; a click on the row opens Check, and a switch for whether the
   Agent may make and edit things there without asking
   (deleting, sending and paying always wait for a yes, and so does every change in the apps marked that way).
   "Another app" takes the address of an app that isn't listed. One row is no company's app: "Folder on this
   computer", a folder he picks that the Agent may read and sort files in (agent/folder-tools.js). Shopify takes
   his store's address and the client ID and secret of an app he made for it at dev.shopify.com (agent/shopify-tools.js).
   Spotify takes the Client ID of an app he made at developer.spotify.com, then signs in in his browser (agent/spotify-auth.js). Only names and on/off come from the main
   process (agent/apps.js through preload.js), never a token. Computer only: the phone has no window.desktop.
   appsShown() and appsLine() are plain and load in node for the tests (test/apps-page.test.js).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* the rows to draw for what is typed in the search box and the filter beside it ('all', 'on' connected, 'off'
   not connected): the ones whose sign-in ran out first, then the connected ones, then each group in the
   catalog's order → [{ head }, app, app, { head }, ...] */
function appsShown(apps, q, show){
  const want=String(q||'').trim().toLowerCase();
  const mine=function(a){ return !!(a.connected||a.problem); };
  const hit=function(a){ return (!want||(a.name+' '+a.about+' '+a.group).toLowerCase().indexOf(want)>=0)
    &&(show==='on'?mine(a):show==='off'?!mine(a):true); };
  const list=(apps||[]).filter(hit), out=[];
  const bad=list.filter(function(a){ return a.problem; });
  if(bad.length){ out.push({head:'Needs attention'}); bad.forEach(function(a){ out.push(a); }); }
  const on=list.filter(function(a){ return a.connected&&!a.problem; });
  if(on.length){ out.push({head:'Connected'}); on.forEach(function(a){ out.push(a); }); }
  const groups=[];
  list.forEach(function(a){ if(!mine(a)&&groups.indexOf(a.group)<0)groups.push(a.group); });
  groups.forEach(function(g){ out.push({head:g}); list.forEach(function(a){ if(!mine(a)&&a.group===g)out.push(a); }); });
  return out;
}
// the colour of an app's square, the same every time for the same name
function appsHue(name){
  let h=0; const t=String(name||'');
  for(let i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))%360;
  return h;
}
// the small line under an app's name
function appsLine(a){
  if(a.problem)return a.problem;
  if(!a.connected)return a.about;
  if(a.local)return 'Using '+(a.dir||'your folder')+'. Name it in a task, like “sort my folder”. '+(a.changes
    ?'It can read files and make, copy and move them; replacing or removing a file waits for your yes.'
    :'It can read files; any change waits for your yes.')+' Nothing is deleted: removed files go to “Removed by Romulus” inside it.'
    +(a.code?' Scripts are on: a script can do anything you can on this computer, so each one is shown to you and runs only after your yes.':'');
  if(a.store)return 'Connected to '+(a.storeName||'your store')+(a.shop?' ('+a.shop+')':'')+'. Name it in a task, like “how did my Shopify store do this week”. It can look up products, stock, orders and customers. '+(a.changes
    ?'It can make and edit products, prices, stock, collections and draft orders; putting a product on sale, cancelling, refunding, fulfilling and deleting wait for your yes.'
    :'Any change waits for your yes.');
  if(a.music)return 'Connected'+(a.account?' as '+a.account:'')+'. Name it in a task, like “play some jazz on Spotify” or “skip this song”. It can play, pause, skip, queue and search, and read your playlists. Playing needs Spotify Premium and Spotify open on a device. '+(a.changes
    ?'It can make playlists and add songs; taking songs out waits for your yes.'
    :'Making or changing a playlist waits for your yes.');
  if(a.final)return 'Connected. It can look things up; every change waits for your yes.';
  return a.changes?'Connected. It can look things up and make or edit things; deleting and sending wait for your yes.'
    :'Connected. It can look things up; any change waits for your yes.';
}

if(typeof module!=='undefined'&&module.exports){ module.exports={appsShown:appsShown,appsLine:appsLine,appsHue:appsHue}; }
else if(typeof document!=='undefined'&&window.desktop&&window.desktop.appsStatus&&document.getElementById('appsPanel'))(function(){
  let appsState=null, busyId='', openId='', showWhich='all';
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

  const FOLDER='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const connect=function(a){ run(a.id,'Finish signing in to '+a.name+' in your browser…',function(){ return window.desktop.appsConnect(a.id); },a.name+' connected'); };
  const pickFolder=function(a){ run(a.id,'Pick a folder in the window that opened…',function(){ return window.desktop.appsConnect(a.id); },'The Agent can use that folder now'); };

  function row(a){
    const busy=busyId===a.id, token=!a.connected&&!a.problem&&a.auth==='token', shopForm=a.auth==='shopify'&&!a.connected&&(!busy||!!a.problem),
      spotForm=a.auth==='spotify'&&!a.connected&&(!busy||!!a.problem);
    // the three dots open the rest: what it may do, Check, Disconnect, the switches
    const hasMore=!!(a.connected||a.custom||token||shopForm||spotForm), open=hasMore&&openId===a.id;
    const box=el('div','apps-row'+(a.connected?' on':'')+(open?' open':''));
    const top=el('div','apps-top'); box.appendChild(top);
    const ico=el('span','apps-ico'); ico.setAttribute('aria-hidden','true');
    const logo=typeof APP_LOGOS!=='undefined'&&APP_LOGOS[a.id], look=logo&&appLogoLook(logo[0],logo[2]);
    if(a.local){ ico.innerHTML=FOLDER; ico.style.background='var(--accent)'; }
    else if(look){
      // its own mark (app-logos.js)
      ico.classList.add('logo'); ico.style.background=look.bg; ico.style.color=look.fg;
      ico.innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="'+logo[1]+'"/></svg>';
    }
    else { ico.textContent=String(a.name||'?').charAt(0).toUpperCase(); ico.style.background='hsl('+appsHue(a.name)+' 45% 42%)'; }
    top.appendChild(ico);
    const text=el('div','apps-text'); top.appendChild(text);
    text.appendChild(el('b','',a.name));
    text.appendChild(el('span','apps-line',a.local&&a.connected&&a.dir?a.dir:a.store&&a.connected&&a.shop?(a.storeName?a.storeName+' · ':'')+a.shop:a.music&&a.connected&&a.account?a.account:(a.about||a.group)));
    const acts=el('div','apps-acts'); top.appendChild(acts);
    acts.addEventListener('click',function(e){ e.stopPropagation(); });
    if(a.problem){
      acts.appendChild(el('span','apps-pill','Sign-in ran out'));
      btn(acts,'apps-btn',busy?'Finish in your browser…':'Reconnect',function(){ if(a.store||a.music){ openId=a.id; draw(); } else connect(a); }).disabled=!!busyId;
    } else if(busy){
      acts.appendChild(el('span','apps-wait',a.local?'Pick it in the window…':a.store?'Asking your store…':'Finish in your browser…'));
    } else {
      // on the right, like a plugin list: a switch that is on while it is connected
      const l=el('label','switch apps-on'); const i=el('input'); i.type='checkbox'; i.checked=!!a.connected; i.disabled=!!busyId;
      i.setAttribute('aria-label',(a.connected?'Disconnect ':'Connect ')+a.name);
      const t=el('span','track'); t.setAttribute('aria-hidden','true');
      l.appendChild(i); l.appendChild(t); acts.appendChild(l);
      i.addEventListener('change',function(){
        if(a.connected){
          i.checked=true;
          if(l.dataset.sure!=='1'){ l.dataset.sure='1'; say('Turn it off again to '+(a.local?'stop using that folder':'disconnect '+a.name)); return; }
          run(a.id,'Disconnecting…',function(){ return window.desktop.appsDisconnect(a.id); },a.local?'The Agent no longer uses that folder. Your files are untouched.':a.name+' disconnected');
        } else if(a.local)pickFolder(a);
        // no browser sign-in for this one: a token made in the app itself, pasted under the row
        else if(token||shopForm||spotForm){ i.checked=false; openId=a.id; draw(); const k=document.querySelector('#appsList .apps-row.open input[type=password]')||document.querySelector('#appsList .apps-row.open input'); if(k)k.focus(); }
        else connect(a);
      });
    }
    if(hasMore){
      top.classList.add('more'); top.tabIndex=0; top.setAttribute('role','button');
      top.setAttribute('aria-label','More for '+a.name); top.setAttribute('aria-expanded',open?'true':'false');
      const flip=function(){ openId=open?'':a.id; draw(); };
      top.addEventListener('click',flip);
      top.addEventListener('keydown',function(e){ if(e.target===top&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); flip(); } });
    }
    if(!open)return box;

    const more=el('div','apps-more'); box.appendChild(more);
    if(shopForm){
      // his store: its address, and the client ID and secret of the app he made for it at dev.shopify.com
      more.appendChild(el('p','apps-say','Shopify no longer makes a key for you in the store admin. At dev.shopify.com make an app, give it the store access the Agent needs (products, inventory, orders, customers), install it on your store, then paste its client ID and secret here. They stay on this computer. Have an older app from your store admin? Leave the client ID empty and paste its access token (shpat_…) as the secret.'));
      const inp=function(ph,type){ const k=el('input','settings-inp'); k.type=type||'text'; k.placeholder=ph; k.autocomplete='off'; k.spellcheck=false; k.style.cssText='flex:1;margin:0'; const r=el('div','settings-row'); r.appendChild(k); more.appendChild(r); return k; };
      const shop=inp('Store address, like your-store.myshopify.com'), id=inp('Client ID'), sec=inp('Client secret','password');
      const r=el('div','settings-row'); more.appendChild(r);
      btn(r,'apps-btn','Connect',function(){ if(!shop.value.trim()||!sec.value.trim()){ say('Fill in the store address and the secret'); return; }
        run(a.id,'Asking your store…',function(){ return window.desktop.appsShopify(shop.value,id.value,sec.value); },function(x){ return 'Connected to '+(x.storeName||'your store'); }); }).disabled=!!busyId;
      return box;
    }
    if(spotForm){
      // his Spotify: the Client ID of an app he made at developer.spotify.com, then Spotify's own sign-in
      more.appendChild(el('p','apps-say','Spotify needs an app of your own first. At developer.spotify.com open the Dashboard, choose Create app, tick Web API, and add this redirect URI exactly:'));
      const uri=el('div','settings-row'); const u=el('input','settings-inp'); u.readOnly=true; u.value=a.redirect||''; u.style.cssText='flex:1;margin:0'; uri.appendChild(u);
      btn(uri,'apps-btn','Copy',function(){ if(navigator.clipboard)navigator.clipboard.writeText(u.value).then(function(){ say('Copied'); }).catch(function(){}); });
      more.appendChild(uri);
      more.appendChild(el('p','apps-say','Save it, then paste the app’s Client ID here. Your browser opens Spotify to allow it. Playing music needs Spotify Premium.'));
      const r=el('div','settings-row'); more.appendChild(r);
      const k=el('input','settings-inp'); k.type='text'; k.placeholder='Client ID'; k.autocomplete='off'; k.spellcheck=false; k.style.cssText='flex:1;margin:0'; r.appendChild(k);
      btn(r,'apps-btn','Connect',function(){ if(!k.value.trim()){ say('Paste the Client ID first'); return; }
        run(a.id,'Finish signing in to Spotify in your browser…',function(){ return window.desktop.appsSpotify(k.value); },function(x){ return 'Spotify connected'+(x.account?' as '+x.account:''); }); }).disabled=!!busyId;
      return box;
    }
    if(token){
      const r=el('div','settings-row'); more.appendChild(r);
      const k=el('input','settings-inp'); k.type='password'; k.placeholder=a.tokenHint||'Paste a token from '+a.name; k.autocomplete='off'; k.style.cssText='flex:1;margin:0';
      r.appendChild(k);
      btn(r,'apps-btn','Connect',function(){ const v=k.value.trim(); if(!v)return;
        run(a.id,'Asking '+a.name+'…',function(){ return window.desktop.appsToken(a.id,v); },a.name+' connected'); }).disabled=!!busyId;
      return box;
    }
    if(a.connected||a.problem)more.appendChild(el('p','apps-say'+(a.problem?' warn':''),appsLine(a)));
    if(a.connected&&!a.final){
      const l=el('label','switch apps-switch'); const i=el('input'); i.type='checkbox'; i.checked=!!a.changes;
      const t=el('span','track'); t.setAttribute('aria-hidden','true');
      l.appendChild(i); l.appendChild(t); l.appendChild(el('span','',a.local?'Let the Agent make, copy and move files there without asking':'Let the Agent make and edit things in '+a.name+' without asking'));
      i.addEventListener('change',function(){ run(a.id,'',function(){ return window.desktop.appsChanges(a.id,i.checked); },a.local?(i.checked?'It can make, copy and move files there now':'It asks before any change there now'):i.checked?'It can make and edit things in '+a.name+' now':'It asks first in '+a.name+' now'); });
      more.appendChild(l);
    }
    if(a.connected&&a.local&&window.desktop.appsCode){
      // scripts: a program the Agent writes and runs there (agent/folder-code.js); each one waits for his yes
      const l=el('label','switch apps-switch'); const i=el('input'); i.type='checkbox'; i.checked=!!a.code;
      const t=el('span','track'); t.setAttribute('aria-hidden','true');
      l.appendChild(i); l.appendChild(t); l.appendChild(el('span','','Let the Agent write and run scripts there. It shows you each script and waits for your yes'));
      i.addEventListener('change',function(){ run(a.id,'',function(){ return window.desktop.appsCode(a.id,i.checked); },i.checked?'It can offer scripts now. None runs without your yes':'It no longer runs scripts'); });
      more.appendChild(l);
    }
    const r=el('div','settings-row'); more.appendChild(r);
    if(a.local&&a.connected){
      // his folder: picked in the system's own folder window, no sign-in
      btn(r,'apps-btn',busy?'Pick it in the window…':'Change folder',function(){ pickFolder(a); }).disabled=!!busyId;
    } else if(a.connected){
      btn(r,'apps-btn','Check',function(){ run(a.id,'Asking '+a.name+'…',function(){ return window.desktop.appsTest(a.id); },function(x){ return a.name+' answered: '+x.tools+' things it can do'; }); }).disabled=busy;
    }
    if(a.custom){
      btn(r,'apps-btn','Remove',function(){ run(a.id,'Removing…',function(){ return window.desktop.appsDisconnect(a.id); },a.name+' removed'); });
    }
    return box;
  }

  function draw(){
    const list=$('appsList'); if(!appsState)return;
    list.innerHTML='';
    const rows=appsShown(appsState.apps,$('appsSearch').value,showWhich);
    if(!rows.length)list.appendChild(el('p','apps-intro',showWhich==='on'&&!$('appsSearch').value.trim()?'Nothing connected yet.':'No app by that name. Try Zapier or Another app.'));
    rows.forEach(function(r){ list.appendChild(r.head?el('div','apps-head',r.head):row(r)); });
    $('appsZapier').textContent=(appsState.zapier?'Through Zapier (turn each on there): ':'Through Zapier: ')+appsState.viaZapier.join(', ')+'.';
  }

  $('appsSearch').addEventListener('input',draw);
  $('appsSeg').addEventListener('click',function(e){
    const b=e.target.closest('button[data-show]'); if(!b)return;
    showWhich=b.dataset.show;
    Array.prototype.forEach.call($('appsSeg').children,function(c){ c.classList.toggle('on',c===b); c.setAttribute('aria-pressed',c===b?'true':'false'); });
    draw();
  });
  $('appsAddBtn').addEventListener('click',function(){
    const url=$('appsAddUrl').value.trim(); if(!url){ say('Paste the app’s address first'); return; }
    run('add','Finish signing in in your browser…',function(){ return window.desktop.appsAdd(url,$('appsAddName').value,$('appsAddToken').value); },'Added');
    $('appsAddToken').value='';
  });
  window.desktop.appsStatus().then(function(s){ appsState=s; draw(); }).catch(function(){});

  // its own tab in the tab bar (switchTab in calendar-view.js shows the panel); the button on Home opens it too
  const isOpen=function(){ return state.activeTab==='apps'; };
  $('tabApps').hidden=false;
  window.openApps=function(){
    if(typeof setSettingsOpen==='function')setSettingsOpen(false);
    if(typeof closeReview==='function')closeReview();
    if(!isOpen()){ switchTab('apps'); window.scrollTo(0,0); }
  };
  // what is connected may have changed on another screen since it was last open
  window.appsEnter=function(){
    if(!busyId)window.desktop.appsStatus().then(function(s){ if(!busyId){ appsState=s; draw(); } }).catch(function(){});
  };
  $('tabApps').addEventListener('click',window.openApps);
  // while it's open, Ctrl+F finds an app
  document.addEventListener('keydown',function(e){
    if(!isOpen()||!((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'))return;
    e.preventDefault(); e.stopImmediatePropagation(); $('appsSearch').focus(); $('appsSearch').select();
  },true);
})();
