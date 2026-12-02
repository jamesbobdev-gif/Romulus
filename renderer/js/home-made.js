/* Home's three views and its yes cards (the way Claude Duet lays it out):
   - Chat / Tasks / Made at the top of Home. Chat is the conversation (home.js), Tasks the lists beside it
     (home.js homeDrawRail; a wide window shows them beside the chat already, so its button is hidden there),
     Made what the Agent has made for him: answers, documents, drafts and orders, newest first (homeMadeList).
   - A task waiting on his yes shows what it will do and Approve / Not now right on its card in the chat
     (homeApproveActs). An order shows its picture cards on the card, as on the Agent tab: leave things out,
     switch a size, add an idea, then place it from there (or a typed yes); a post or an email it drafted
     opens to be read first. Not now sets the
     task aside; it stays on the Agent tab until he answers.
   Loads after home.js. homeMadeList has no DOM, so test/home-made.test.js can load it in Node. */
'use strict';

const HOME_MADE_DAYS=30;
// what kind of thing an answer is, for its label: an order, a draft, a document or a plain answer
function homeMadeKind(t){
  if(t.lastOrder||(Array.isArray(t.orders)&&t.orders.length))return 'Order';
  if(t.draft&&typeof t.draft.text==='string'&&t.draft.text.trim())return 'Draft';
  if(t.email&&typeof t.email==='object')return 'Email';
  const last=homeMadeLast(t);
  return last&&String(last.text).trim().split(/\s+/).length>=120?'Document':'Answer';
}
function homeMadeLast(t){
  const h=Array.isArray(t.history)?t.history:[];
  for(let i=h.length-1;i>=0;i--){ const x=h[i]; if(x&&x.who==='claude'&&x.text&&x.at)return x; }
  return null;
}
// → [{id, title, kind, at, text}]: the Agent's finished work from the last 30 days, newest first
function homeMadeList(tasks,now){
  now=now||Date.now();
  const from=now-HOME_MADE_DAYS*24*60*60*1000;
  return (tasks||[]).filter(function(t){ return t&&t.id&&t.ws==='agent'&&(t.done||t.status==='done')&&t.status!=='suggested'; })
    .map(function(t){
      const a=homeMadeLast(t); if(!a||a.at<from)return null;
      if(/^(?:i couldn'?t|i could not|i wasn'?t able|sorry)/i.test(String(a.text).trim().replace(/’/g,"'")))return null; // a failure is not something made
      return {id:t.id,title:String(t.title||'').replace(/(^|\s)#(legion|research)\b/ig,' ').trim(),kind:homeMadeKind(t),at:a.at,text:a.text};
    }).filter(Boolean).sort(function(a,b){ return b.at-a.at; });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { homeMadeList, homeMadeKind };

/* ── a yes on the card: called by home.js homeStatus for a task waiting on him. → true when it handled it ── */
function homeApproveActs(t,out,open){
  if(typeof wantsYes!=='function'||!wantsYes(t))return false;
  out.chip=['needs','needs your yes']; out.need=true;
  out.sub=(typeof yesContext==='function'&&yesContext(t))||'I’m ready to go ahead.'; // lists.js: what it will do, without the "reply yes" line
  const cart=Array.isArray(t.cart)&&t.cart.length;
  const yes=function(){ const lt=liveTask(t); lt.reply='yes'; agentSay(lt,'you','yes'); lt.status='queued'; buzz('send'); touch(); };
  if(cart){ // the order itself on the card (home.js homeCard: grocery-list.js cartStrip), its own button the yes
    out.cart=true;
  } else if((typeof hasDraft==='function'&&hasDraft(t))||(typeof hasEmail==='function'&&hasEmail(t))){
    out.acts.push(['Read it first',open,true]);
  } else {
    out.acts.push(['Approve',yes,true]);
  }
  out.acts.push(['Not now',function(){ const lt=liveTask(t); lt.parked=true; buzz('tap'); touch(); }]);
  return true;
}

// the answer over a card with Approve on it: "Reply yes to place this order" comes off, the button says it
function homeYesWords(t,text){
  if(typeof wantsYes!=='function'||!wantsYes(t))return text;
  const s=String(text||'').replace(/[^.!?\n]*\breply\s*[*"“”'‘’]*\s*yes\b[^.!?\n]*[.!?]?/ig,'').trim();
  return s||text;
}

/* ── the switch and the Made view ── */
function homeMadeAgo(at){
  const m=Math.round((Date.now()-at)/60000);
  if(m<60)return m<=1?'just now':m+' min ago';
  const h=Math.round(m/60); if(h<24)return h+(h===1?' hour ago':' hours ago');
  const d=Math.round(h/24); return d===1?'yesterday':d+' days ago';
}
function homeMadeDraw(){
  const seg=$('homeSeg'), box=$('homeMade'); if(!seg||!box)return;
  const pane=homePaneNow();
  seg.querySelectorAll('button').forEach(function(b){ const on=b.dataset.pane===pane; b.classList.toggle('on',on); b.setAttribute('aria-selected',on?'true':'false'); });
  box.hidden=pane!=='made';
  if(box.hidden)return;
  box.textContent='';
  const list=homeMadeList(state.tasks,Date.now());
  if(!list.length){ box.appendChild(el('div','home-empty','Nothing yet. What the Agent finishes for you shows up here: answers, documents, drafts and orders.')); return; }
  list.forEach(function(m){
    const card=el('div','home-made-card'); card.tabIndex=0; card.title='Open this task';
    const top=el('div','home-made-top');
    top.appendChild(el('span','chip st',m.kind)); top.appendChild(el('span','mono home-made-when',homeMadeAgo(m.at)));
    card.appendChild(top);
    card.appendChild(el('b','home-made-title',m.title));
    card.appendChild(el('div','home-made-text',homePlain(homeHuman(m.text),220)));
    if(m.kind==='Document'&&typeof docButton==='function'){ const d=docButton(m.title,m.text); d.addEventListener('click',function(e){ e.stopPropagation(); }); card.appendChild(d); } // agent-chat.js: save it as a Word file
    card.addEventListener('click',function(){ openTaskById(m.id); });
    card.addEventListener('keydown',function(e){ if(e.key==='Enter'&&e.target===card)openTaskById(m.id); });
    box.appendChild(card);
  });
}

if (typeof document !== 'undefined') {
$('homeSeg').addEventListener('click',function(e){
  const b=e.target.closest&&e.target.closest('button[data-pane]'); if(!b)return;
  buzz('tap'); homePane(b.dataset.pane);
});
}
