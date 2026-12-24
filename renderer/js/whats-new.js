/* "What's new": the patch notes, shown once on the first open after the app updates (computer and phone alike).
   The notes are baked into the build (release-notes-data.js, written by scripts/release-notes.js when a version
   is released). It remembers the last version it showed in localStorage; versions skipped in between show
   together. A fresh install shows nothing. Settings -> More, "What's new" opens it again for this version. */
const WHATS_NEW_KEY='romulus.whatsNew.seen';

function whatsNewNewer(a,b){
  const x=String(a||'').replace(/^v/i,'').split('.').map(Number), y=String(b||'').replace(/^v/i,'').split('.').map(Number);
  for(let i=0;i<Math.max(x.length,y.length);i++){ const p=x[i]||0, q=y[i]||0; if(isNaN(p)||isNaN(q))return false; if(p!==q)return p>q; }
  return false;
}
// the notes for versions after `seen` up to `current`, newest first
function whatsNewPick(notes,current,seen){
  return (notes||[]).filter(function(e){ return e&&e.version&&!whatsNewNewer(e.version,current)&&(!seen||whatsNewNewer(e.version,seen)); });
}
// what to do on open: 'show' the notes, 'remember' the version quietly (fresh install, or nothing to say), or 'none'
function whatsNewDecide(notes,current,seen){
  if(!current)return 'none';
  if(!seen)return 'remember';
  if(!whatsNewNewer(current,seen))return 'none';
  return whatsNewPick(notes,current,seen).length?'show':'remember';
}

if(typeof module!=='undefined'&&module.exports)module.exports={whatsNewNewer,whatsNewPick,whatsNewDecide};

if(typeof document!=='undefined'){
  (function(){
    function current(){
      if(window.ROMULUS_VERSION)return Promise.resolve(window.ROMULUS_VERSION);
      if(window.desktop&&window.desktop.syncDeviceInfo)return window.desktop.syncDeviceInfo().then(function(i){ return i&&i.version; }).catch(function(){ return null; });
      return Promise.resolve(null);
    }
    function remember(v){ try{ localStorage.setItem(WHATS_NEW_KEY,v); }catch(e){} }

    function open(entries,version){
      if(!entries.length||document.getElementById('whatsNew'))return;
      const back=document.createElement('div');
      back.id='whatsNew'; back.className='wn-backdrop';
      const card=document.createElement('div');
      card.className='wn-card'; card.setAttribute('role','dialog'); card.setAttribute('aria-modal','true'); card.setAttribute('aria-labelledby','wnTitle');
      const h=document.createElement('h2'); h.id='wnTitle'; h.className='wn-title'; h.textContent='What\'s new in Romulus '+version;
      card.appendChild(h);
      const body=document.createElement('div'); body.className='wn-body';
      entries.forEach(function(e){
        if(entries.length>1){ const v=document.createElement('div'); v.className='wn-ver'; v.textContent=e.version; body.appendChild(v); }
        const ul=document.createElement('ul'); ul.className='wn-list';
        e.notes.forEach(function(n,i){
          const li=document.createElement('li');
          const more=e.details&&e.details[i];
          if(!more){ li.textContent=n; ul.appendChild(li); return; }
          // tap the note for its details underneath
          const b=document.createElement('button'); b.type='button'; b.className='wn-note'; b.textContent=n; b.setAttribute('aria-expanded','false');
          const d=document.createElement('div'); d.className='wn-more'; d.textContent=more; d.hidden=true;
          b.onclick=function(){ d.hidden=!d.hidden; b.setAttribute('aria-expanded',String(!d.hidden)); };
          li.appendChild(b); li.appendChild(d); ul.appendChild(li);
        });
        body.appendChild(ul);
      });
      card.appendChild(body);
      const foot=document.createElement('div'); foot.className='wn-foot';
      const ok=document.createElement('button'); ok.className='btn-accent'; ok.textContent='Got it';
      foot.appendChild(ok); card.appendChild(foot);
      back.appendChild(card);
      function close(){ back.remove(); document.removeEventListener('keydown',onKey); }
      function onKey(ev){ if(ev.key==='Escape')close(); }
      ok.onclick=close;
      back.addEventListener('click',function(ev){ if(ev.target===back)close(); });
      document.addEventListener('keydown',onKey);
      document.body.appendChild(back);
      ok.focus();
    }

    function onStart(){
      current().then(function(v){
        let seen=null; try{ seen=localStorage.getItem(WHATS_NEW_KEY); }catch(e){}
        const what=whatsNewDecide(window.ROMULUS_NOTES,v,seen);
        if(what==='none')return;
        remember(v);
        if(what==='show')open(whatsNewPick(window.ROMULUS_NOTES,v,seen).slice(0,1),v); // the newest version only
      });
    }

    // Settings -> More: this version's notes again (or the newest the build has)
    const btn=document.getElementById('whatsNewBtn');
    if(btn&&(window.ROMULUS_NOTES||[]).length){
      btn.hidden=false;
      btn.addEventListener('click',function(){
        current().then(function(v){
          const notes=window.ROMULUS_NOTES||[];
          const mine=notes.filter(function(e){ return e.version===v; });
          const show=mine.length?mine:notes.slice(0,1);
          if(show.length)open(show,show[0].version);
        });
      });
    }

    // after the page has settled, so it doesn't land on top of the first paint
    setTimeout(onStart,1500);
  })();
}
