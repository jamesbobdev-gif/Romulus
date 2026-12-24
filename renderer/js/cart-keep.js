/* What an Agent answer does to a task's cart (agent-results.js applies it). The cart stays on the task
   until the order is really placed, so a follow-up about it ("add more protein"), a question, or another
   AI taking over (ChatGPT, Gemini, Lupa) never wipes his picks or counts as an order.
   One of the page scripts in renderer/js: they share one global scope. */
'use strict';

// a plain go-ahead to the order ("yes", "ok, place it"), not a question or a "yes, but swap the milk"
function orderYesReply(text){
  const s=String(text||'').trim().slice(0,240);
  if(!s||/\?/.test(s))return false;
  return /^(yes|yep|yeah|yup|y|ok(ay)?|sure|go( ahead)?|do it|place (it|the order)|order it|confirm(ed)?)\b/i.test(s)&&
    !/\b(but|wait|don'?t|not yet|hold|instead|without|swap|change|add|remove)\b/i.test(s);
}
/* His reply asked for the store cart to be changed (the Done / Place order button in grocery-list.js writes
   these words), and the answer says the change wasn't made. The cart such an answer sends is only his
   picks read back, not what is in the store: taking it as the new cart dropped the items he had taken out,
   so his next Done said "keep the cart as it is" about a store cart that still held all of them.
   (agent/ai-connections.js couldntDo passes the same kind of answer to the next AI; this is for the one
   that reaches him.) */
const CART_CHANGE_ASKED=/update the cart|\bwithout: |\bswap: |take out the ideas/i;
const CART_NOT_CHANGED=new RegExp(
  "\\b(couldn['\\u2019]t|could not|can['\\u2019]t|cannot|wasn['\\u2019]t able|was not able|unable to)\\b[^.]{0,40}\\b(sync|updat\\w*|chang\\w*|remov\\w*|edit\\w*|appl(y|ied)|sav\\w*|take (it|them|those|these|the items?) out)\\b"+
  "|\\bcart\\b[^.]{0,40}\\b(is|was|stays?|stayed) (unchanged|not changed|the same)\\b"+
  "|\\bleft (it|the cart|everything) (unchanged|as it (is|was))\\b"+
  "|\\bstill (shows|has|lists)\\b[^.]{0,30}\\b(original|same|all)\\b"+
  "|\\b(does not|doesn['\\u2019]t|do not|don['\\u2019]t)( yet)? match\\b",'i');
function cartLeftAsItWas(his,note){ return CART_CHANGE_ASKED.test(String(his||''))&&CART_NOT_CHANGED.test(String(note||'')); }
/* t: the task before this answer; u: the answer; asked: the note his reply answered; his: that reply.
   placed: the order went through (it marked what was bought, or it finished right after his yes to
   "Reply yes to place this order"). cart: 'new' (the answer brought one), 'clear' (placed), 'keep'
   (also when the store cart wasn't changed as he asked: his cards and what he took out stay, so Done
   sends the same changes again). */
function cartOutcome(t,u,asked,his){
  const had=Array.isArray(t.cart)&&t.cart.length>0;
  const bought=!!(u.list&&Array.isArray(u.list.bought)&&u.list.bought.length);
  const placed=bought||(had&&u.status==='done'&&/reply\s*\**\s*yes/i.test(String(asked||''))&&orderYesReply(his));
  const fresh=Array.isArray(u.cart)&&u.cart.length>0&&!(had&&!placed&&cartLeftAsItWas(his,u.note));
  return {placed:placed,cart:fresh?'new':placed?'clear':'keep'};
}
/* The end of his Done / Place order reply: how many items the order has now. After a list of items to take
   out it says "leaving": "(11 items)" straight after 15 names read as a count of that list. */
function cartCountText(kept,total,changed){ return ' ('+(changed?'leaving ':'')+kept+' item'+(kept===1?'':'s')+(total?', about $'+total.toFixed(2):'')+')'; }

if(typeof module!=='undefined'&&module.exports)module.exports={orderYesReply,cartOutcome,cartLeftAsItWas,cartCountText};
