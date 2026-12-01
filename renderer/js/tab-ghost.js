/* Copies of pages, for the slide between tabs (tab-slide.js). Drawing the next tab takes a moment, and a swipe
   can't wait for it, so each page is copied as it is left; when a finger drags back towards it the copy rides in
   at once, and the real page takes its place when it lands. A copy is a still picture made of the page's own
   parts, kept in a small frame of its own with the same styles, so it looks the way the page did. It is never
   kept for Finance (tab-slide.js doesn't ask), copies older than ten minutes are dropped, and all of them go
   when the app is put away.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const TAB_GHOST_MAX=6, TAB_GHOST_MS=10*60*1000;
// which copies to let go: pages as [{key,at}], the ones too old, then the oldest over the number kept
function tabGhostDrop(pages,now,max,ms){
  const fresh=[], out=[];
  (pages||[]).forEach(function(p){ if(now-p.at>ms)out.push(p.key); else fresh.push(p); });
  fresh.sort(function(a,b){ return b.at-a.at; });
  return out.concat(fresh.slice(Math.max(0,max)).map(function(p){ return p.key; }));
}
if(typeof module!=='undefined'&&module.exports)module.exports={ tabGhostDrop:tabGhostDrop, TAB_GHOST_MAX:TAB_GHOST_MAX, TAB_GHOST_MS:TAB_GHOST_MS };

if(typeof document!=='undefined')(function(){
  const store={}; // key → {frame, doc, win, y, at, ready}
  function attrs(from,to){
    [].slice.call(to.attributes).forEach(function(a){ to.removeAttribute(a.name); });
    [].forEach.call(from.attributes,function(a){ to.setAttribute(a.name,a.value); });
  }
  function root(g){
    attrs(document.documentElement,g.doc.documentElement);
    g.doc.documentElement.classList.remove('tab-sliding');
    g.doc.documentElement.classList.add('tab-ghost-doc'); // styles.css: nothing behind the page, so what is under the frame shows through
  }
  // a frame with the page's own style sheets and nothing in it yet
  function make(){
    const f=document.createElement('iframe');
    f.className='tab-ghost'; f.setAttribute('aria-hidden','true'); f.tabIndex=-1;
    document.body.appendChild(f);
    const d=f.contentDocument; if(!d){ f.remove(); return null; }
    d.open(); d.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'); d.close();
    const g={frame:f,doc:d,win:f.contentWindow,y:0,at:0,ready:false};
    let left=0; const one=function(){ if(--left<=0)g.ready=true; };
    [].forEach.call(document.head.querySelectorAll('meta[name="color-scheme"],link[rel="stylesheet"],style'),function(n){
      const c=d.importNode(n,true);
      if(c.tagName==='LINK'){ left++; c.onload=one; c.onerror=one; }
      d.head.appendChild(c);
    });
    if(!left)g.ready=true;
    return g;
  }
  function forget(key){ const g=store[key]; if(!g)return; delete store[key]; try{ g.frame.remove(); }catch(e){} }
  function tidy(){
    tabGhostDrop(Object.keys(store).map(function(k){ return {key:k,at:store[k].at}; }),Date.now(),TAB_GHOST_MAX,TAB_GHOST_MS).forEach(forget);
  }

  // copy the page showing now, under this name. Only what is on screen in main is taken: the rest of the app isn't needed
  window.tabGhostKeep=function(key){
    try{
      const main=document.querySelector('main'); if(!main||!key)return;
      const g=store[key]||(store[key]=make()); if(!g){ delete store[key]; return; }
      root(g); attrs(document.body,g.doc.body);
      const m=g.doc.importNode(main,false);
      [].forEach.call(main.children,function(c){
        if(c.hidden||!c.getClientRects().length||getComputedStyle(c).position==='fixed')return; // not the tab bar: it stays put, over the pages
        const k=g.doc.importNode(c,true);
        k.style.transform=''; k.style.opacity=''; k.style.willChange=''; k.style.viewTransitionName=''; // left on it by a slide under way
        const shots=c.querySelectorAll('canvas'), blanks=k.querySelectorAll('canvas'); // a drawing isn't copied with its canvas
        for(let i=0;i<shots.length&&i<blanks.length;i++){ try{ blanks[i].getContext('2d').drawImage(shots[i],0,0); }catch(e){} }
        [].forEach.call(k.querySelectorAll('script,iframe,webview,video,audio'),function(n){ n.remove(); });
        [].forEach.call(k.querySelectorAll('.home-foot'),function(n){ n.classList.add('tab-ghost-off'); }); // the message box doesn't ride with its page
        m.appendChild(k);
      });
      g.doc.body.replaceChildren(m);
      g.y=window.scrollY; g.at=Date.now();
      tidy();
    }catch(e){ forget(key); }
  };
  // bring out the copy kept under this name, without the parts that stay where they are in this slide (a selector,
  // as seen from main; '' when all of it moves). Gives {frame, y: how far down the page was}, or null when there is
  // no copy fit to show
  window.tabGhostShow=function(key,stay){
    tidy();
    const g=store[key]; if(!g||!g.ready)return null;
    try{
      root(g);
      const m=g.doc.body.firstElementChild; if(!m)return null;
      [].forEach.call(m.children,function(c){ c.classList.toggle('tab-ghost-off',!!stay&&c.matches(stay)); });
      g.win.scrollTo(0,g.y);
      g.frame.classList.add('on');
      return {frame:g.frame,y:g.y};
    }catch(e){ forget(key); return null; }
  };
  window.tabGhostHide=function(key){
    const g=store[key]; if(!g)return;
    g.frame.classList.remove('on'); g.frame.style.transform='';
  };
  document.addEventListener('visibilitychange',function(){ if(document.hidden)Object.keys(store).forEach(forget); });
})();
