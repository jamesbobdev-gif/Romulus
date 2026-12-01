/* The Home tab's message menu: hold a message (right-click on a computer) and it lifts out of the thread with
   a row of reactions above it and Reply, Copy, Select text and Share under it.
   - A reaction is a mark on that message, kept with the thread, so it shows on his other devices too (home.js homeThreadSave). It is
     never read as an answer: a yes to the Agent is still given in words.
   - Reply is the same reply a drag to the right gives (home.js homeReplySet): what he sends next goes on that
     message's task, however far up the thread it is.
   - Select text makes that one message selectable; on a phone a hold opens this menu instead of selecting.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── the parts a test can load (test/home-menu.test.js) ── */
const HOME_MM_SVG='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
// [key, what it is called, what is drawn]: line drawings and plain letters, no emoji
const HOME_REACTS=[
  ['heart','Love',HOME_MM_SVG+'<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'],
  ['up','Like',HOME_MM_SVG+'<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>'],
  ['down','Dislike',HOME_MM_SVG+'<path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>'],
  ['ha','Funny','Ha'],
  ['bang','Important','!!'],
  ['ask','Question','?']
];
function homeReactOf(kind){ return HOME_REACTS.find(function(r){ return r[0]===kind; })||null; }
// the thread with a reaction put on one message. at: the thread entry's time; part: 'me' (what he said) or
// 'from' (Romulus's side). The reaction already there, or no kind, takes it off.
function homeReactSet(list,at,part,kind){
  return (list||[]).map(function(e){
    if(!e||e.at!==at)return e;
    const r=Object.assign({},e.react), o=Object.assign({},e);
    if(!kind||!homeReactOf(kind)||r[part]===kind)delete r[part]; else r[part]=kind;
    if(Object.keys(r).length)o.react=r; else delete o.react;
    return o;
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HOME_REACTS, homeReactOf, homeReactSet };

/* ── the page ── */
let homeMenuAt=0;     // when the menu opened: the lift of the finger that opened it must not press anything

// put one message into the thread, with what the menu needs to know and its reaction under it
function homeMsg(box,node,x,part,text){
  node.classList.add('home-msg');
  node._hm={at:x.e.at,part:part,text:text,id:x.t?x.t.id:null};
  box.appendChild(node);
  const r=homeReactOf(x.e.react&&x.e.react[part]);
  if(r){
    const b=el('button','home-react'+(part==='me'?' me':'')); b.type='button'; b.innerHTML=r[2];
    b.title='Take this off'; b.setAttribute('aria-label',r[1]+'. Press to take it off.');
    b.addEventListener('click',function(){ homeReact(x.e.at,part,null); });
    box.appendChild(b);
  }
  return node;
}
function homeReact(at,part,kind){
  homeThreadSave(homeReactSet(homeThreadLoad(),at,part,kind)); buzz('tap'); renderHome();
}
function homeMsgText(node,m){
  const a=node.querySelector&&node.querySelector('.home-answer-text');
  return String((a&&a.innerText)||m.text||'').trim();
}
function homeCopy(text){
  const done=function(){ voiceToast('Copied'); }, fail=function(){ voiceToast('Couldn’t copy that.',true); };
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done,fail); else fail();
}
function homeSelect(node){
  const target=node.querySelector('.home-answer-text')||node;
  node.classList.add('home-sel');
  const sel=window.getSelection(), range=document.createRange(); range.selectNodeContents(target);
  sel.removeAllRanges(); sel.addRange(range);
  const off=function(e){ // a press anywhere else puts it back
    if(node.contains(e.target))return;
    node.classList.remove('home-sel'); document.removeEventListener('pointerdown',off,true);
  };
  document.addEventListener('pointerdown',off,true);
}
function homeMenuClose(){ const m=$('homeMenu'); if(m)m.remove(); }
function homeMenuOpen(node){
  const m=node._hm; if(!m)return;
  homeMenuClose(); homeMenuAt=Date.now();
  const mine=m.part==='me', r=node.getBoundingClientRect(), th=$('homeThread').getBoundingClientRect();
  const entry=homeThreadLoad().find(function(e){ return e.at===m.at; }), cur=entry&&entry.react&&entry.react[m.part];
  const task=m.id?state.tasks.find(function(t){ return t.id===m.id; }):null;
  const text=homeMsgText(node,m);
  const back=el('div','home-mm'+(mine?' me':'')); back.id='homeMenu';
  const col=el('div','home-mm-col');
  const ready=function(){ return Date.now()-homeMenuAt>350; };

  const reacts=el('div','home-mm-reacts'); reacts.setAttribute('role','group'); reacts.setAttribute('aria-label','React');
  HOME_REACTS.forEach(function(k){
    const b=el('button','home-mm-react'+(cur===k[0]?' on':'')); b.type='button'; b.innerHTML=k[2];
    b.title=k[1]; b.setAttribute('aria-label',k[1]); b.setAttribute('aria-pressed',cur===k[0]?'true':'false');
    b.addEventListener('click',function(){ if(!ready())return; homeMenuClose(); homeReact(m.at,m.part,k[0]); });
    reacts.appendChild(b);
  });
  const copy=node.cloneNode(true); copy.classList.remove('home-msg','home-sel'); copy.classList.add('home-mm-msg'); copy.setAttribute('aria-hidden','true');
  const list=el('div','home-mm-list'); list.setAttribute('role','menu');
  const item=function(label,fn){
    const b=el('button','home-mm-item',label); b.type='button'; b.setAttribute('role','menuitem');
    b.addEventListener('click',function(){ if(!ready())return; homeMenuClose(); fn(); });
    list.appendChild(b);
  };
  if(agentAvailable()&&homeReplyable(task))item('Reply',function(){ homeReplySet(task.id,homePlain(text||task.title,120)); });
  if(text){
    item('Copy',function(){ homeCopy(text); });
    item('Select text',function(){ homeSelect(node); });
    if(navigator.share)item('Share',function(){ navigator.share({text:text}).catch(function(){}); });
  }
  col.appendChild(reacts); col.appendChild(copy); col.appendChild(list);
  back.appendChild(col); document.body.appendChild(back);
  // the message stays where it was when there is room; a long one, or one by an edge, moves to fit
  col.style.left=th.left+'px'; col.style.width=th.width+'px';
  const top=r.top-reacts.offsetHeight-8, max=window.innerHeight-col.offsetHeight-12;
  col.style.top=Math.max(12,Math.min(top,max))+'px';
  back.addEventListener('click',function(e){ if(ready()&&(e.target===back||e.target===col||copy.contains(e.target)))homeMenuClose(); });
  buzz('tap');
}

if (typeof document !== 'undefined') {
(function(){
  const th=$('homeThread'); if(!th)return;
  const msgOf=function(e){ return e.target&&e.target.closest?e.target.closest('.home-msg'):null; };
  let timer=null, sx=0, sy=0, fired=false;
  const stop=function(){ clearTimeout(timer); timer=null; };
  // a hold on a phone
  th.addEventListener('touchstart',function(e){
    stop(); fired=false;
    const node=msgOf(e); if(!node||e.touches.length!==1||node.classList.contains('home-sel'))return;
    sx=e.touches[0].clientX; sy=e.touches[0].clientY;
    timer=setTimeout(function(){ timer=null; fired=true; if(document.body.contains(node))homeMenuOpen(node); },450);
  },{passive:true});
  th.addEventListener('touchmove',function(e){
    if(timer&&Math.abs(e.touches[0].clientX-sx)+Math.abs(e.touches[0].clientY-sy)>10)stop(); // scrolling, or the swipe to the lists
  },{passive:true});
  th.addEventListener('touchend',function(e){ stop(); if(fired){ fired=false; if(e.cancelable)e.preventDefault(); } }); // no tap on what is now under the finger
  th.addEventListener('touchcancel',stop);
  // a right-click on a computer (and the hold, where the phone reports it this way)
  th.addEventListener('contextmenu',function(e){
    const node=msgOf(e); if(!node||node.classList.contains('home-sel'))return;
    e.preventDefault(); stop();
    if(!$('homeMenu'))homeMenuOpen(node);
  });
  document.addEventListener('contextmenu',function(e){ if($('homeMenu'))e.preventDefault(); });
  document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&$('homeMenu')){ e.stopPropagation(); homeMenuClose(); } },true);
  window.addEventListener('resize',homeMenuClose);
})();
}
