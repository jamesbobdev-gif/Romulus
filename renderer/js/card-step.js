/* Card, PIN and sign-in steps become to-dos. The Agent never types a card number, a security code, an EBT PIN or
   a password: when a site needs one it stops "needs-you" and says so in its note. That step is his, so it also
   goes on his To do list ("Enter your EBT PIN at Walmart to finish ..."), where he looks for things to do. A
   sign-in goes to the very top of that list. The to-do never holds the card, PIN or password itself, only what
   to enter and where.
   The to-do's id is made from the Agent task and its note, so two devices seeing the same answer make the same
   to-do, a checked-off or deleted one doesn't come back, and a later stop (a new note) gets a new one. When the
   Agent task moves on (he replied, it finished, he checked it off) the to-do is checked off for him.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const CARD_STEP_PREFIX='cardstep-';
// What the note leaves for him to enter, as the start of a to-do ("Enter your EBT PIN"), or null when it isn't
// one of these. Sentence by sentence, so "never type a PIN" in one place and "pick a time" in another don't add up.
function cardStepWhat(note){
  const s=String(note||''), ebt=/\bEBT\b/.test(s);
  const parts=s.split(/[.!?\n]+/);
  for(let i=0;i<parts.length;i++){
    const p=parts[i];
    const enter=/\b(enter|re-?enter|type|put in|key in|fill in)\b/i.test(p);
    if(enter&&/\bPIN\b/.test(p))return ebt?'Enter your EBT PIN':'Enter your PIN'; // "PIN" in capitals: not a map pin
    if(/\badd (a|your|another|a new) ((debit|credit|ebt) )?(card|payment method)\b/i.test(p))return ebt&&/\bEBT card\b/i.test(p)?'Add your EBT card':'Add a card';
    if(enter&&/\b(card number|card details|card info(rmation)?|(credit|debit|your|the|a) card)\b/i.test(p))return 'Enter your card';
    if(/\b(wants|needs|asks for|is asking for)\b[^,;:]{0,24}\b(your|the|a) card\b/i.test(p))return 'Enter your card';
    if(enter&&/\b(security code|CVV|CVC)\b/i.test(p))return 'Enter your card’s security code';
    if(/\btap\b[^,;]{0,40}↗[^,;]{0,12}\band pay\b/i.test(p))return 'Enter your card and pay'; // "tap Fandango ↗ and pay $24.50"
  }
  return null;
}
// where: the store the note points him at ("Open Walmart ↗"), or the page it stopped on
function cardStepSite(note,page){
  const m=String(note||'').match(/\b(?:[Tt]ap|[Oo]pen)\s+([A-Z][^↗\n.,:;]{1,30}?)\s*↗/);
  if(m)return m[1].trim();
  try{ return new URL(String(page||'')).hostname.replace(/^www\./,''); }catch(e){ return ''; }
}
/* A sign-in is his step too: the Agent never types a password. When the note tells him to log in somewhere
   ("log in to CSU Blackboard, then reply done", "you are signed out of Walmart"), this gives the site's name, ''
   when the note doesn't name one, or null when the note isn't asking for a sign-in ("no login needed"). */
const CARD_STEP_TOP=0; // pin: above everything else on the To do list, overdue included
const CARD_SIGNIN_TAIL='(?:\\s+(?:to|into|on|at|of)\\s+(?:your\\s+|the\\s+)?([^,;:()]{2,40}?)(?=\\s*(?:[,;:(]|$)|\\s+(?:then|and|so|in|on|again|first|before|with|using|to)\\b))?';
const CARD_SIGNIN_RE=new RegExp('\\b(?:(?:log|sign)(?:\\s+back)?[\\s-]?in\\b(?:\\s+again)?|(?:signed|logged)\\s+out\\b)'+CARD_SIGNIN_TAIL,'i');
const CARD_SIGNIN_NOT=/\b(don['’]?t|do not|never|without|no need to|not need to|(doesn['’]?t|didn['’]?t|won['’]?t) need to|no)\s+(?:[\w-]+\s+){0,2}$/i;
function cardStepSignIn(note){
  const parts=String(note||'').split(/[.!?\n]+/);
  let found=null;
  for(let i=0;i<parts.length;i++){
    const p=parts[i], m=p.match(CARD_SIGNIN_RE);
    if(!m||CARD_SIGNIN_NOT.test(p.slice(0,m.index)))continue;
    const site=String(m[1]||'').trim();
    if(/^[A-Z0-9]/.test(site))return site; // a name ("Blackboard"), not "continue" or "it"
    found='';
  }
  return found;
}
function cardStepHash(s){ let h=5381; s=String(s||''); for(let i=0;i<s.length;i++)h=((h*33)^s.charCodeAt(i))>>>0; return h.toString(36); }
function cardStepId(t){ return CARD_STEP_PREFIX+t.id+'-'+cardStepHash(t.note); }
// the to-do for this Agent task as it stands, or null when its note leaves no card or PIN step
function cardStepTodo(t){
  if(!t||t.done||t.status!=='needs-you'||t.parked)return null;
  const what=cardStepWhat(t.note);
  const name=String(t.title||'').replace(/\s+/g,' ').trim().slice(0,60);
  const link=/^https:\/\//i.test(String(t.page||''))?String(t.page):null;
  const said=String(t.note||'').replace(/\s+/g,' ').trim().slice(0,400);
  if(what){
    const site=cardStepSite(t.note,t.page);
    return {id:cardStepId(t),title:what+(site?' at '+site:'')+(name?' to finish “'+name+'”':''),done:false,due:null,dueTime:null,tag:null,
      notes:'The Agent stopped here because this step is yours: it never types a card number, security code or PIN.\n\n'+said+(link?'\n\n'+link:''),
      ws:'personal',subs:[],googleEventId:null,created:Date.now()};
  }
  // a sign-in: the same kind of to-do, pinned to the top of his list
  if(/to-do (for that )?(is already )?on (his|your) list/i.test(String(t.note||'')+' '+String((t.stuck&&t.stuck.fix)||'')))return null; // the local model's sign-in watch made one already
  const where=cardStepSignIn(t.note); if(where===null)return null;
  const site=where||cardStepSite(t.note,t.page);
  return {id:cardStepId(t),title:'Sign in'+(site?' to '+site:'')+(name?' so the Agent can go on with “'+name+'”':''),done:false,due:null,dueTime:null,tag:null,
    notes:'The Agent stopped here because this step is yours: it never types a password.\n\n'+said+(link?'\n\n'+link:''),
    ws:'personal',subs:[],googleEventId:null,created:Date.now(),pin:CARD_STEP_TOP};
}
/* Bring his To do list in step with the Agent tasks: add the to-do for each one stopped at a card or PIN step,
   and check off the to-dos whose Agent task has moved on. Returns true when something changed (and saves it). */
function cardStepSync(){
  const byId={}; state.tasks.forEach(function(t){ byId[t.id]=t; });
  const gone={}; (state.tombstones||[]).forEach(function(x){ gone[x.id]=1; });
  const live={}, fresh=[];
  state.tasks.forEach(function(t){
    if(taskWs(t)!=='agent')return;
    const todo=cardStepTodo(t); if(!todo)return;
    live[todo.id]=1;
    if(!byId[todo.id]&&!gone[todo.id])fresh.push(todo); // deleted = he said no; checked off = done already
  });
  let changed=false;
  state.tasks.forEach(function(t){
    if(t.done||String(t.id).indexOf(CARD_STEP_PREFIX)!==0||live[t.id])return;
    const from=byId[String(t.id).slice(CARD_STEP_PREFIX.length).replace(/-[a-z0-9]+$/,'')];
    if(!from)return; // its Agent task isn't on this device (yet): leave it for him
    t.done=true; t.doneAt=Date.now(); changed=true;
  });
  fresh.forEach(function(todo){ state.tasks.push(todo); changed=true; });
  if(fresh.length&&typeof voiceToast==='function')voiceToast('On your To do list: '+fresh[0].title+(fresh.length>1?' (and '+(fresh.length-1)+' more)':''));
  if(changed&&typeof persist==='function')persist();
  return changed;
}

if(typeof module!=='undefined'&&module.exports)module.exports={cardStepWhat,cardStepSignIn,cardStepSite,cardStepId,cardStepTodo,CARD_STEP_PREFIX,CARD_STEP_TOP};
