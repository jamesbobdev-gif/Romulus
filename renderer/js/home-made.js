/* Home's two views and its yes cards:
   - Chat / Tasks at the top of Home. Chat is the conversation (home.js), Tasks the lists beside it
     (home.js homeDrawRail; a wide window shows them beside the chat already, so the switch is hidden there).
   - A task waiting on his yes shows what it will do and Approve / Not now right on its card in the chat
     (homeApproveActs). An order shows its picture cards on the card, as on the Agent tab: leave things out,
     switch a size, add an idea, then place it from there (or a typed yes); a post or an email it drafted
     opens to be read first. Not now sets the
     task aside; it stays on the Agent tab until he answers.
   Loads after home.js. */
'use strict';

/* ── a yes on the card: called by home.js homeStatus for a task waiting on him. → true when it handled it ── */
function homeApproveActs(t,out,open){
  if(typeof wantsYes!=='function'||!wantsYes(t))return false;
  out.chip=['needs','needs your yes']; out.need=true;
  out.sub=(typeof yesContext==='function'&&yesContext(t))||'I’m ready to go ahead.'; // list-cards.js: what it will do, without the "reply yes" line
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

/* ── the Chat / Tasks switch ── */
function homeSegDraw(){
  const seg=$('homeSeg'); if(!seg)return;
  const pane=homePaneNow();
  seg.querySelectorAll('button').forEach(function(b){ const on=b.dataset.pane===pane; b.classList.toggle('on',on); b.setAttribute('aria-selected',on?'true':'false'); });
}

if (typeof document !== 'undefined') {
$('homeSeg').addEventListener('click',function(e){
  const b=e.target.closest&&e.target.closest('button[data-pane]'); if(!b)return;
  buzz('tap'); homePane(b.dataset.pane);
});
}
