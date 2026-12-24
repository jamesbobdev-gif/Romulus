/* The Home tab: message Romulus the way you'd text a person.
   - What you send becomes a task: yours (To do) or the Agent's, decided by homeWho() from the words. A link on
     the card moves it to the other side when the guess was wrong.
   - The thread is what you sent, from any of your devices (kept in localStorage, and joined with the other
     devices' on every sync: home-sync.js); each message shows its task as a card with its date or the Agent's
     status and answer.
   - A question about his own day ("what is next on my agenda today") is answered at once, straight from his tasks
     and calendar, with no task made (homeQuick). A computer asks through main/home-ask.js; a phone asks with its own AI keys
     (homePhoneAsk). The answer can also draw on his notes, kitchen, groceries, health, hours, group and email when
     the question is about them (home-sources.js), and Settings says which AI may read those. A phone with no keys,
     or a question that must stay on his own model, passes the question to one of his computers through the synced conversation
     (homeRelayAsk; the computer answers in homeServe), and when none answers in a few seconds, to Romulus cloud if
     he has said it may always be used (homeCloudAsk). Failing all of those it makes a task as before.
   - It is a conversation: the Agent's answer is written out under the card, and what you send next is
     your reply on that same task when it reads like one, so it knows what was said (home-flow.js homeRoute). One
     thread, no topics. Romulus also speaks first there: a morning brief, a task finished or waiting on him (home-flow.js).
   - Chat / Tasks at the top: Tasks is the lists below (home-made.js).
   - On a phone the chat fills the screen with the box at the bottom; a swipe left shows the lists and tabs, a
     swipe right comes back (homePane). A computer has the same chat under its tabs, sized to the window, with
     the lists behind the Lists button (beside the chat when the window is wide). What he tells the Agent anywhere else, a reply typed into a notification
     included, joins the thread from the task's history (homeAdopt).
   - When he has to sign in again somewhere (an AI, a site on the local model's computer), Romulus says so here (homeSignIn).
   - Reply to one message: drag it to the right on a phone (the arrow beside it on a computer) and what you send
     next goes on that message's task, however far back it is (homeReplySet). Agent tasks that are not ticked off.
   - A hold on a message (right-click on a computer) opens its menu: reactions, Reply, Copy, Select text, Share (home-menu.js).
     On a computer Romulus's messages are bubbles, and the pointer over one shows React, Reply, More and its time beside it.
   - The microphone talks it through: it listens, sends, reads the answer aloud and listens again (homeTalk).
   - The lists: everything open, grouped by who it is waiting on.
   Adding goes through addTask() (task-actions.js), so dates, repeats, tags and groceries work as they do in the add box.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── who does it: 'agent' or 'me' (test/home.test.js) ── */
// filler before the words ("hmm when is my next class", "ok so what's due"): comes off like "romulus," does.
// "wait" only with a comma after it, so "wait for the plumber" keeps its words
const HOME_LEAD=/^(?:(?:hm+|um+|uh+|ah+|oh+|ok(?:ay)?|alright|so|also|actually|btw|yeah|well|wait(?=,))[,.!]*\s+)*(?:(?:hey\s+)?romulus[,:]?\s+)?(?:(?:hm+|um+|uh+|ah+|oh+|ok(?:ay)?|so|also|actually|btw|wait(?=,))[,.!]*\s+)*(?:(?:please|can you|could you|will you|would you|i need you to|i want you to|help me)\s+)*/i;
const HOME_AGENT_START=new RegExp('^(?:'+[
  'find','look up','look for','look into','search','research','compare','summari[sz]e','draft','translate','order','reorder',
  'get me','show me','tell me','recommend','suggest','figure out','price out',
  'explain','describe','define','brainstorm','give me','teach me','walk me through',
  'write (?:me|up|a draft|an? (?:email|reply|message|letter|text|note|summary|list))',
  'check (?:if|whether|when|what|how|the price|prices|the weather|my email)',
  'track (?:my |the |a )?(?:package|order|flight|price|delivery)',
  'plan (?:a|an|my|our) (?:trip|vacation|route|itinerary|menu)'
].join('|')+')\\b','i');
const HOME_ASKS=/^(?:what|what's|whats|when|when's|where|where's|who|who's|which|how|why)\b/i;
/* asking for a grocery order ("buy groceries", "can I get groceries", "place my grocery order", "do a walmart order"):
   the Agent builds the order, whatever the verb. Not a question about it ("when is my next grocery order", "did my
   grocery order go through"), not a change to the list ("add eggs to groceries", "we're out of milk": addTask puts
   those on the list), and not his own to-do in so many words ("remind me to buy groceries") */
const HOME_GROCERY=/\b(?:grocer(?:y|ies)|(?:walmart|instacart|aldi|kroger|marc'?s|shipt|ebt) order)\b/i; const HOME_GROCERY_NO=/\b(?:not|don['’]?t|never|cancel|stop|skip|return|refund)\b[^,;.!?]*\b(?:grocer(?:y|ies)|(?:walmart|instacart|aldi|kroger|marc'?s|shipt|ebt) order)\b|\b(?:cancel|stop|skip|return|refund) (?:it|that|them)\b/i;
function homeGroceryOrder(text){
  const s=String(text||'').trim().replace(HOME_LEAD,'');
  if(!HOME_GROCERY.test(s)||homeOwn(text))return false;
  if(/^(?:add|put|stick|throw|take|remove|delete|show|read|see|open|list|tell)\b/i.test(s))return false;
  if(/\b(?:out of|ran out|run out|running out|on (?:my|the) (?:grocery )?list|in my (?:cart|pantry))\b/i.test(s))return false;
  if(HOME_ASKS.test(s)||/^(?:is|are|was|were|does|did|has|have|had)\b/i.test(s))return false;
  return !HOME_GROCERY_NO.test(s); // "cancel my grocery order", but "order groceries, don't forget eggs" is still one
}
function homeWho(text){
  const s=String(text||'').trim().replace(HOME_LEAD,'');
  if(!s)return 'me';
  // "remind me to…", "I need to…": his own to do, whatever the verb after it
  if(/^(?:remind me|i need to|i have to|i should|i must|i gotta|don'?t forget|remember to)\b/i.test(s))return 'me';
  if(HOME_AGENT_START.test(s))return 'agent';
  if(homeGroceryOrder(text))return 'agent';
  if(/^(?:book|reserve)\b.*\b(?:flights?|hotel|table|tickets?|rental|room|airbnb|train|bus|restaurant)\b/i.test(s))return 'agent';
  if(/^buy\b.*\b(?:online|(?:on|from|at) (?:amazon|walmart|target|best buy|ebay))\b/i.test(s))return 'agent';
  if(HOME_ASKS.test(s))return 'agent'; // a question is something to find out
  if(/\?\s*$/.test(s)&&/^(?:is|are|does|do|did|can|could|should|will)\b/i.test(s))return 'agent';
  if(/\b(?:cheapest|best price|lowest price|price of|prices for|reviews? (?:of|for)|near me)\b/i.test(s))return 'agent';
  return 'me';
}
/* one of his own: the words of the ask come off, and "for work" / "to my work list" files it under work.
   → {title, ws: 'work' | null} (test/home.test.js) */
const HOME_LISTW='(?:to[- ]?do(?:s| list)?|todo list|tasks?(?: list)?|list|tab|reminders)';
const HOME_ADD_TO=new RegExp('^(?:add|put|stick|throw|write down|jot down)\\s+(.+?)\\s+(?:to|on|onto|in|into)\\s+(?:my\\s+|the\\s+)?(?:(work|personal)\\s+)?'+HOME_LISTW+'(?:\\s+(?:for|at)\\s+(work))?\\s*[.!]?$','i');
const HOME_ADD_WS=/^(?:add|put)\s+(.+?)\s+(?:(?:to|on|in|under)\s+(?:my\s+|the\s+)?(work|personal)|(?:for|at)\s+(work))\s*[.!]?$/i;
function homeMine(text){
  let s=String(text||'').trim().replace(HOME_LEAD,'').replace(/^\s*remind me (?:to|that|about)\s+/i,'');
  const m=s.match(HOME_ADD_TO)||s.match(HOME_ADD_WS);
  if(!m||!m[1].trim())return {title:s||String(text||'').trim(),ws:null};
  const w=(m[2]||m[3]||'').toLowerCase();
  return {title:m[1].trim().replace(/^\s*remind me (?:to|that|about)\s+/i,''),ws:w==='work'?'work':null};
}
// the Agent's answer as one plain line for a card: no markdown marks, cut at a word
function homePlain(s,n){
  s=String(s||'').replace(/```[\s\S]*?```/g,' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*_`#>|]+/g,'').replace(/\s+/g,' ').trim();
  n=n||260;
  return s.length>n?s.slice(0,n-1).replace(/\s+\S*$/,'')+'…':s;
}
// the Agent's answer the way a person would say it: the "Sure! Here's what I found:" opener and the
// "I hope this helps" sign-off come off. Only stock filler goes; a real question at the end stays.
const HOME_OPENER=/^(?:(?:sure|certainly|absolutely|of course|great question|good question|happy to help)[!.,:]+\s+)?(?:(?:i(?:'|’)d be (?:happy|glad) to help(?: (?:you )?with that)?|here(?:'|’)s what i (?:found|came up with)|here is what i found|here are (?:the|my) (?:results|findings)|i(?:'|’)ve (?:looked into|researched) (?:this|that|it)(?: for you)?)[!.,:]+\s+)?/i;
const HOME_CLOSER=/(^|[.!?\n])\s*(?:(?:i )?hope (?:this|that) helps|let me know if you (?:have|need) (?:any|anything)[^.!?\n]*|feel free to (?:ask|reach out|let me know)[^.!?\n]*|is there anything else i can (?:help|do)[^.!?\n]*)[.!?]*\s*$/i;
function homeHuman(text){
  const was=String(text||'').trim();
  let s=was.replace(HOME_OPENER,'');
  for(let i=0;i<2;i++)s=s.replace(HOME_CLOSER,'$1').trim();
  if(!s)return was;
  return s===was?s:s.charAt(0).toUpperCase()+s.slice(1);
}
/* ── a conversation: what you send next goes on with the Agent task you were just talking about ── */
const HOME_CHAT_MS=30*60*1000; // how long after the last word a conversation stays open
// a to-do of his own, said in so many words: never part of the conversation
function homeOwn(text){ return /^(?:remind me|i need to|i have to|i should|i must|i gotta|don'?t forget|remember to|add (?:a )?(?:task|to-?do|reminder))\b/i.test(String(text||'').trim().replace(HOME_LEAD,'')); }
// when the conversation with this task last moved: his message, or the Agent's last word
function homeLastAt(entry,t){
  const h=t&&Array.isArray(t.history)?t.history:[];
  return h.reduce(function(m,x){ return x&&x.who!=='sys'&&x.at>m?x.at:m; },(entry&&entry.at)||0);
}
// is this message the next thing said in the conversation the thread ends on? entry: the thread's last
// message, t: its task (an Agent task that is not ticked off or set aside)
function homeFollows(said,entry,t,now){
  if(!entry||!t||entry.closed||t.ws!=='agent'||t.done||t.parked)return false;
  if((now||Date.now())-homeLastAt(entry,t)>HOME_CHAT_MS)return false;
  return !!String(said||'').trim()&&!homeOwn(said);
}
// the Agent's answer to one message: its first word after it. A first message that found a task he already
// had, or one answered before this device kept the conversation, shows that task's latest note instead.
function homeAnswer(t,entry){
  if(!t||t.ws!=='agent'||!entry)return null;
  const h=Array.isArray(t.history)?t.history:[];
  const a=h.find(function(x){ return x&&x.who==='claude'&&x.text&&x.at>=entry.at; });
  if(a)return {text:a.text,at:a.at};
  if(!entry.reply&&t.note&&(t.done||t.status==='needs-you'||t.status==='done'))return {text:t.note,at:entry.at};
  return null;
}
/* ── a quick answer: a question about his own day is answered at once from his tasks and calendar, and no task
   is made of it (main/home-ask.js). Anything it can't answer comes back and goes to the Agent as before. ── */
// home-sources.js, loaded before this file on the page; a test loads it here
const homeTopicsOf=typeof homeSrcTopics==='function'?homeSrcTopics:require('./home-sources').topics;
const homeTopicsFor=typeof homeSrcTopicsFor==='function'?homeSrcTopicsFor:require('./home-sources').topicsFor;
const HOME_MINE=/\b(?:my|i|i'm|im|me|we|our)\b/i;
const HOME_DAY=/\b(?:agenda|schedule|calendar|plans?|today|tonight|tomm?orr?ow|this (?:morning|afternoon|evening)|(?:this|the|next) (?:week|weekend|month)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|june|july|august|september|october|november|december|trips?|travel(?:s|ing|ling)?|vacation|due|deadlines?|overdue|to[- ]?dos?|tasks?|plate|free|busy|next|assignments?|homework|class(?:es)?|meetings?|appointments?|events?)\b/i;
const HOME_DAY_SURE=/\b(?:agenda|due|overdue|deadlines?|to[- ]?dos?)\b/i; // about his own things even without a "my"
function homeQuick(text){
  const s=String(text||'').trim().replace(HOME_LEAD,'');
  if(!s||homeOwn(text)||/\bnear me\b/i.test(s))return false;
  if(!HOME_ASKS.test(s)&&!/^(?:is|are|am|does|do|did|can|could|should|will|have|has|any|anything)\b/i.test(s))return false;
  // about his day, or about one of the other things the app holds (notes, kitchen, groceries, health, hours, group, email: home-sources.js)
  // hours and health words are everyday words too ("the library's hours"), so those need a "my" or an "I"
  const src=homeTopicsOf(s), own=src.some(function(t){ return t!=='hours'&&t!=='health'; });
  return (HOME_DAY.test(s)&&(HOME_MINE.test(s)||HOME_DAY_SURE.test(s)))||(src.length>0&&(own||HOME_MINE.test(s)));
}
/* ── a plain answer: a question that is not about his things and needs nothing done ("how many ounces in a cup",
   "explain compound interest"), or small talk ("thanks"). Answered in the chat by the same quick ask, with none of
   his lists sent, and no task or to-do is made. → 'ask', 'chat', or '' (a job for the Agent, or a to-do of his).
   The AI still hands one over when it turns out to need the web (home-ask.js HOME_ASK_PLAIN). ── */
const HOME_SMALL=/^(?:hi|hiya|hey|hello|yo|sup|thank(?:s| you)(?: so much| a lot)?|thx|ty|ok(?:ay)?|k|cool|nice|great|awesome|perfect|sweet|got it|sounds good|good (?:morning|afternoon|evening|night|job|one)|gm|gn|lol|lmao|haha+|never ?mind|nvm|sorry|bye|goodbye|see (?:you|ya)|how are you|how(?:'s| is) it going|what(?:'s|s| is) up|who are you|what can you do|(?:are )?you there|love (?:it|you))(?:[\s,]+(?:romulus|man|dude|bro|there|again|then|doing|today|later))*[\s!.?]*$/i;
// words that mean the answer changes or sits on a web page: straight to the Agent, no time lost asking first
const HOME_LIVE=/\b(?:cheapest|prices?|cost|costs|reviews?|near me|nearby|weather|forecast|news|latest|newest|current(?:ly)?|right now|today|tonight|this (?:week|weekend|year)|stock|scores?|open (?:now|today|late)|in stock|deals?|on sale|flights?|tickets?|showtimes?|won|winning|released?)\b/i;
const HOME_TELL=/^(?:explain|describe|define|tell me|teach me|walk me through|brainstorm|translate)\b/i;
function homeLight(text){
  const s=String(text||'').trim().replace(HOME_LEAD,'');
  if(!s||homeOwn(text))return '';
  if(HOME_SMALL.test(s))return 'chat';
  if(HOME_LIVE.test(s))return '';
  if(HOME_TELL.test(s))return 'ask';
  if(HOME_AGENT_START.test(s))return '';
  if(HOME_ASKS.test(s))return 'ask';
  return /\?\s*$/.test(s)&&/^(?:is|are|am|was|were|does|do|did|can|could|should|would|will|has|have)\b/i.test(s)?'ask':'';
}
/* ── plain arithmetic ("what is the square root of 20", "15% of 80", "12*7"): worked out here at once, no AI asked.
   → the answer line, or '' when it is not a sum this can do. Parsed by hand, never eval. ── */
function homeMathNum(x){
  if(!isFinite(x))return '';
  if(Math.abs(x-Math.round(x))<1e-9)return Math.round(x).toLocaleString('en-US');
  return 'about '+(+x.toFixed(Math.abs(x)<1?6:4)).toLocaleString('en-US',{maximumFractionDigits:6});
}
function homeMathExpr(src){
  const s=src.replace(/[×x]/g,'*').replace(/÷/g,'/').replace(/,(?=\d{3}\b)/g,'');
  if(!/^[\d.\s+\-*/^()%]+$/.test(s)||!/\d/.test(s))return null;
  const tk=s.match(/\d*\.?\d+|[+\-*/^()%]/g)||[]; let i=0;
  const peek=function(){ return tk[i]; }, take=function(){ return tk[i++]; };
  function atom(){
    const t=take();
    if(t==='-')return -atom();
    if(t==='+')return atom();
    if(t==='('){ const v=sum(); if(take()!==')')throw 0; return v; }
    if(t===undefined||!/\d/.test(t))throw 0;
    let v=parseFloat(t); if(peek()==='%'){ take(); v/=100; }
    return v;
  }
  function pow(){ const b=atom(); if(peek()==='^'){ take(); return Math.pow(b,pow()); } return b; }
  function prod(){ let v=pow(); while(peek()==='*'||peek()==='/'){ const o=take(), r=pow(); v=o==='*'?v*r:v/r; } return v; }
  function sum(){ let v=prod(); while(peek()==='+'||peek()==='-'){ const o=take(), r=prod(); v=o==='+'?v+r:v-r; } return v; }
  try{ const v=sum(); return i===tk.length?v:null; }catch(e){ return null; }
}
function homeMath(text){
  let s=String(text||'').trim().toLowerCase().replace(/\bteh\b/g,'the').replace(/[?!.=\s]+$/,'')
    .replace(/^(?:hey |ok |okay )?(?:romulus[, ]+)?(?:what(?:'s|s| is| are)|whats|how much is|calculate|compute|work out|solve|tell me)\s+/,'').replace(/^the\s+/,'').trim();
  if(!s||s.length>80)return '';
  const N='(-?\\d[\\d,]*(?:\\.\\d+)?|-?\\.\\d+)', num=function(t){ return parseFloat(t.replace(/,/g,'')); };
  let m=s.match(new RegExp('^(square|cube) root of '+N+'$'))||s.match(new RegExp('^(sqrt|cbrt)\\s*\\(?\\s*'+N+'\\s*\\)?$'))||s.match(new RegExp('^(√|∛)\\s*'+N+'$'));
  if(m){ const sq=/^(square|sqrt|√)/.test(m[1]), n=num(m[2]); if(sq&&n<0)return ''; const v=sq?Math.sqrt(n):Math.cbrt(n); return 'The '+(sq?'square':'cube')+' root of '+m[2]+' is '+homeMathNum(v)+'.'; }
  m=s.match(new RegExp('^'+N+'\\s*(?:%|percent) of '+N+'$'));
  if(m)return m[1]+'% of '+m[2]+' is '+homeMathNum(num(m[1])*num(m[2])/100)+'.';
  m=s.match(new RegExp('^'+N+' (squared|cubed)$'))||s.match(new RegExp('^'+N+' to the (?:power of )?'+N+'(?:st|nd|rd|th)?(?: power)?$'));
  if(m){ const e=m[2]==='squared'?2:m[2]==='cubed'?3:num(m[2]); return m[1]+(m[2]==='squared'||m[2]==='cubed'?' '+m[2]:' to the power of '+m[2])+' is '+homeMathNum(Math.pow(num(m[1]),e))+'.'; }
  const ex=s.replace(/\b(?:plus)\b/g,'+').replace(/\b(?:minus)\b/g,'-').replace(/\b(?:times|multiplied by)\b/g,'*').replace(/\b(?:divided by|over)\b/g,'/');
  if(!/\d\s*[+\-*/^x×÷]\s*[\d(.-]/.test(ex))return ''; // a sum needs a sign between two numbers ("what is 5" is not one)
  const v=homeMathExpr(ex);
  return v===null||!isFinite(v)?'':ex.replace(/\s+/g,' ').trim().replace(/\*|x/g,'×')+' is '+homeMathNum(v)+'.';
}
// what he asks next after a quick answer goes on with that chat ("and the day after?"); a to-do or a job for the Agent does not
function homeQuickFollows(said,entry,now){
  if(!entry||!entry.quick||!entry.text||entry.failed||entry.closed)return false;
  if((now||Date.now())-(entry.ansAt||entry.at)>HOME_CHAT_MS)return false;
  const s=String(said||'').trim().replace(HOME_LEAD,'');
  if(!s||homeOwn(said)||HOME_AGENT_START.test(s))return false;
  return /\?\s*$/.test(s)||HOME_ASKS.test(s)||/^(?:and|what about|how about|is|are|am|does|do|did|can|could|should|will|have|has)\b/i.test(s);
}
// the quick chat so far, for the AI: the answered questions the thread ends on, oldest first
// The last 4 things said, read back past a message that became a task: that one comes as its title and what came
// of it, so a task in between does not wipe the chat. tasks: state.tasks (a test passes its own)
function homeQuickTalk(thread,tasks){
  const all=tasks||(typeof state!=='undefined'&&state&&state.tasks)||[], out=[];
  for(let i=(thread||[]).length-1;i>=0&&out.length<4;i--){
    const e=thread[i]; if(!e)continue;
    if(e.closed)break;
    if(e.from||!e.said)continue; // Romulus's own word (the brief, a task finished): not something he asked
    if(e.quick){
      if(!e.text||e.failed)continue; // still waiting, passed to the Agent, or failed
      out.unshift(e.home?{q:e.said,a:e.text,home:1}:{q:e.said,a:e.text}); // home: his own model answered it, so no other AI is shown it
      continue;
    }
    const t=e.id?all.find(function(x){ return x&&x.id===e.id; }):null, a=homeTaskTold(t,e);
    if(!a)continue;
    out.unshift(t&&t.lane==='local'?{q:e.said,a:a,home:1}:{q:e.said,a:a}); // worked by his own model: kept from other AIs too
  }
  return out;
}
// what a message that became a task came to, said as Romulus's answer: '' when there is nothing to say
function homeTaskTold(t,e){
  if(!t)return e.text&&!/^That didn.t go through/.test(e.text)?String(e.text):'';
  if(t.ws!=='agent')return 'Added it to your list: "'+t.title+'"'+(t.done?' (done).':'.');
  const h=Array.isArray(t.history)?t.history:[];
  let last=null; h.forEach(function(x){ if(x&&x.who==='claude'&&x.text&&x.at>=(e.at||0))last=x; });
  const said=(last&&last.text)||t.note||'';
  return 'Made it a task: "'+t.title+'"'+(t.done?' (done)':t.status==='needs-you'?' (waiting on you)':'')+'.'+(said?' '+homePlain(said,1200):'');
}
// what the answer is read from: his open tasks and what he ticked off today, only the parts that matter
function homeQuickTasks(tasks,dayStart){
  return (tasks||[]).filter(function(t){ return t&&t.title&&t.status!=='suggested'&&t.ws!=='family'&&(!t.done||(t.doneAt&&t.doneAt>=dayStart)); })
    .map(function(t){
      const o={id:t.id,title:t.title,ws:t.ws||'personal'};
      ['due','dueTime','tag','status','created'].forEach(function(k){ if(t[k])o[k]=t[k]; });
      if(t.note&&t.ws==='agent')o.note=homePlain(t.note,240);
      if(t.done)o.done=true; if(t.parked)o.parked=true; if(t.recur)o.recur=true; if(t.financeSeen)o.financeSeen=true;
      return o;
    });
}
// What he said to the Agent somewhere else (a reply typed into a notification, the task's own reply box,
// another device) since `since`, as thread messages: → the thread with them in, or null when there are none.
// A task the thread has not seen yet comes in with its card first (from:'task': no bubble of his own for it).
function homeAdopt(thread,tasks,since){
  const add=[], full=thread.length>=40?thread[0].at:0; // older than a full thread's first message: it was trimmed off, leave it off
  (tasks||[]).forEach(function(t){
    if(!t||t.ws!=='agent'||!Array.isArray(t.history))return;
    const mine=thread.filter(function(e){ return e.id===t.id; });
    t.history.forEach(function(h){
      if(!h||h.who!=='you'||!h.text||!(h.at>since)||h.at<=full)return;
      const same=function(e){ return e.id===t.id&&e.said===h.text&&Math.abs(e.at-h.at)<15000; }; // sent from Home: already there
      if(mine.some(same)||add.some(same))return;
      if(!mine.length&&!add.some(function(e){ return e.id===t.id; }))add.push({said:t.title,at:h.at-1,id:t.id,from:'task'});
      add.push({said:h.text,at:h.at,id:t.id,reply:true});
    });
  });
  return add.length?thread.concat(add).sort(function(a,b){ return a.at-b.at; }):null;
}
// "Sign in again" (an AI whose key ran out, a site that signed him out: agent-results.js makes the to-do) is a
// message from Romulus in the thread, once per to-do. → the thread with it in, or null when it is there already
function homeSignIn(thread,task,now){
  if(!task||!task.id||!task.title||thread.some(function(e){ return e.id===task.id; }))return null;
  return thread.concat([{said:task.title,at:now||Date.now(),id:task.id,from:'task',signin:true}]);
}
// a sideways swipe on the phone: 'dash' (to the lists), 'chat' (back), or null for a tap or a scroll
function homeSwipeTo(dx,dy,pane){
  if(Math.abs(dx)<60||Math.abs(dy)>Math.abs(dx)*0.6)return null;
  return dx<0&&pane==='chat'?'dash':dx>0&&pane==='dash'?'chat':null;
}
// can a reply go on this task? An Agent task that is not ticked off (the rule a notification reply follows, push.js)
function homeReplyable(t){ return !!t&&t.ws==='agent'&&!t.done; }
// a message dragged right to reply to it: how far it follows the finger (px), and whether letting go here replies
const HOME_PULL_MAX=64, HOME_PULL_GO=44;
function homeReplyPull(dx){
  const x=Math.max(0,Math.min(HOME_PULL_MAX,(+dx||0)*0.7));
  return {x:x,go:x>=HOME_PULL_GO};
}
if (typeof module !== 'undefined' && module.exports) module.exports = { homeQuick, homeLight, homeGroceryOrder, homeMath,homeQuickFollows, homeQuickTalk, homeQuickTasks, homeReplyable, homeReplyPull, HOME_PULL_MAX, HOME_PULL_GO, homeWho, homeMine,homePlain, homeHuman, homeOwn, homeFollows, homeAnswer, homeLastAt, homeAdopt, homeSignIn, homeSwipeTo, HOME_CHAT_MS, HOME_LEAD, HOME_AGENT_START };

/* ── the thread: what was sent from here ── */
const HOME_THREAD_KEY='home.thread.v1';
const HOME_SHOW=6; // messages showing until "Earlier" is pressed
let homeShowAll=false, homeBusy=false;
const homeAsking={}; // quick questions waiting on their answer, by the time they were sent
let homeReplyTo=null; // {id, quote}: the message he chose to reply to, until it is sent or closed
const HOME_REPLY_ICO='<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.5 3.5l-4 4 4 4M3 7.5h6.5a4 4 0 0 1 4 4v1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function homeReplyTask(){ const t=homeReplyTo?state.tasks.find(function(x){ return x.id===homeReplyTo.id; }):null; return homeReplyable(t)?t:null; }
function homeReplyDraw(){
  if(homeReplyTo&&!homeReplyTask())homeReplyTo=null; // ticked off or gone meanwhile
  const bar=$('homeReplyBar'); if(!bar)return;
  bar.hidden=!homeReplyTo; $('homeReplyText').textContent=homeReplyTo?homeReplyTo.quote:'';
}
function homeReplySet(id,quote){
  homeReplyTo={id:id,quote:String(quote||'')}; buzz('tap'); renderHome(); $('homeInput').focus();
}
function homeReplyClear(){ if(!homeReplyTo)return; homeReplyTo=null; renderHome(); }
function homeThreadLoad(){ try{ const l=JSON.parse(localStorage.getItem(HOME_THREAD_KEY)||'[]'); return Array.isArray(l)?l:[]; }catch(e){ return []; } }
function homeThreadPut(list){ try{ localStorage.setItem(HOME_THREAD_KEY,JSON.stringify(list.slice(-40))); }catch(e){} }
// a change made here: each message that changed is marked now, and the other devices get it on the next sync (home-sync.js)
function homeThreadSave(list){
  const was=homeThreadLoad(), now=homeSyncStamp(was,list,Date.now()).slice(-40);
  if(JSON.stringify(now)===JSON.stringify(was))return;
  homeThreadPut(now); if(typeof schedulePush==='function')schedulePush();
}
// called on every sync (shared-settings.js sharedSync) with the shared record: this device's thread and the shared
// one are joined. → the record to upload when the shared thread has to change, else null
function homeThreadSync(doc){
  const s=(doc&&doc.s)||{}, r=homeSyncMerge(homeThreadLoad(),homeSyncRead(s[HOME_SYNC_NAME]));
  if(r.changedLocal){ homeThreadPut(r.list); renderHome(); }
  homeServe(); // a computer: a question a phone asked may just have arrived
  if(!r.changedRemote||(!r.send.length&&!s[HOME_SYNC_NAME]))return null;
  const up=Object.assign({},s); up[HOME_SYNC_NAME]={v:JSON.stringify(r.send),at:Date.now()};
  return Object.assign({v:1},doc,{s:up});
}
const HOME_TRY=[['Call the dentist tomorrow at 9','me'],['Pay rent every month on the 1st','me'],['Find 3 easy dinner recipes for tonight','agent'],['Compare prices for AirPods Pro','agent'],['Email my landlord to fix the heater','agent']];

function homeAiMissing(){ return !!(window.desktop&&window.desktop.aiStatus)&&window.agentAiReady!==undefined&&!anyAiReady(); }
function homeWelcomed(){ if(typeof markWelcomed==='function')markWelcomed(); }

async function homeSend(){
  const inp=$('homeInput'); const said=inp.value.trim();
  if(!said||homeBusy)return;
  // the conversation goes on: this is his next word on the Agent task the thread ends with
  const thread=homeThreadLoad(), lastE=thread[thread.length-1];
  const reT=homeReplyTask(); // he picked the message this answers: it goes on that task, wherever the thread ends
  // plain arithmetic: worked out here, no AI to wait on
  const sum=!reT&&(homeMath(said)||(typeof homeSenseClock==='function'&&homeSenseClock(said))); // the date or time too (home-sense.js)
  if(sum){
    const entry={said:said,at:Date.now(),quick:true,plain:'ask',text:sum,ansAt:Date.now()};
    thread.push(entry); homeThreadSave(thread);
    inp.value=''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
    return entry;
  }
  // "what's in my pantry": listed at once from the Kitchen tab as picture tiles, no AI to wait on (home-pantry.js)
  const pan=!reT&&typeof window.homePantryAnswer==='function'&&window.homePantryAnswer(said);
  if(pan){
    const entry={said:said,at:Date.now(),quick:true,text:pan.text,pantry:pan.pantry,ansAt:Date.now()};
    thread.push(entry); homeThreadSave(thread);
    inp.value=''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
    return entry;
  }
  // a question about his calendar ("what's next", "am I free at 3 friday"): worked out here from the events the
  // Calendar tab reads (cal-answer.js), no AI to wait on. One it can't be sure of goes on to the quick answer below
  const calSaid=!reT&&await homeCalAnswer(said,lastE);
  if(calSaid){
    const entry={said:said,at:Date.now(),quick:true,cal:1,text:calSaid,ansAt:Date.now()};
    thread.push(entry); homeThreadSave(thread);
    inp.value=''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
    return entry;
  }
  // a calendar link: added to Settings → Calendar & email (connect-accounts.js), no task made
  const cal=!reT&&typeof homeCalLink==='function'&&window.calAddFromLink&&homeCalLink(said);
  if(cal)return homeCalSend(said,cal);
  // "stop the daily internship thing": turns off that task's repeat (after a yes), no task made (home-stop.js)
  const stop=!reT&&typeof homeStopFind==='function'&&window.homeStopSend&&homeStopFind(said,state.tasks);
  if(stop)return window.homeStopSend(said,thread,stop);
  // asking for a grocery order: the Agent builds it, never a chat answer ("can I get groceries")
  const groc=!reT&&agentAvailable()&&homeGroceryOrder(said);
  // a question about his own day: answered at once, no task
  if(!reT&&!groc&&homeQuickOn()&&homeQuick(said))return homeQuickSend(said,thread);
  if(!reT&&!groc&&homeQuickOn()&&homeQuickFollows(said,lastE,Date.now()))return homeQuickSend(said,thread,lastE.plain?'ask':'');
  // one thread: a reply goes on the task it answers (home-flow.js homeRoute), anything else starts something new
  const goOn=reT||(agentAvailable()&&typeof homeRoute==='function'?homeRoute(said,thread,state.tasks,Date.now()):null);
  if(agentAvailable()&&goOn){
    const lt=liveTask(goOn), busy=lt.status==='working'||lt.status==='queued';
    const entry={said:said,at:Date.now(),id:lt.id,reply:true};
    if(reT){ if(homeReplyTo.quote)entry.re=homeReplyTo.quote; delete lt.parked; delete lt.askSeen; homeReplyTo=null; }
    lt.reply=(busy&&lt.reply)?lt.reply+'\n'+said:said; // mid-run additions stack onto what he already sent
    agentSay(lt,'you',said); buzz('send'); if(lt.status!=='working')lt.status='queued';
    thread.push(entry); homeThreadSave(thread);
    inp.value=''; touch(); renderHome(); homeToEnd(); inp.focus();
    return entry;
  }
  // a plain question or small talk, not about his things and nothing to do: answered in the chat, no task made.
  // One that could go either way is asked about first (home-sense.js): answer it now, or give it to the Agent
  if(groc)return homeTaskSend(said,false,'agent');
  let light=homeQuickOn()?(typeof window.homeSensePick==='function'?window.homeSensePick(said):homeLight(said)):'';
  if(light==='unsure'&&!agentAvailable())light='answer';
  if(light==='unsure')return window.homeSenseAsk(said,thread);
  if(light==='answer'||light==='ask'||light==='chat')return homeQuickSend(said,thread,light==='chat'?'chat':'ask');
  return homeTaskSend(said,false,light==='agent'?'agent':'');
}
/* his calendar question → the answer's text, or null (cal-answer.js calAnswer). Reads three months of events, kept
   a couple of minutes (cal-data.js), so this is at once when Home has been open. A message that may be his next word
   to an Agent task he is talking to has to name his calendar to be taken here. */
async function homeCalAnswer(said,lastE){
  if(typeof calAnswer!=='function'||!window.calData||!window.calData.canRead()||!calAQuestion(said))return null;
  if(lastE&&lastE.id&&!lastE.quick&&Date.now()-lastE.at<10*60*1000&&!/\b(?:calendar|schedule|agenda|meetings?|events?|class(?:es)?|appointments?|free|busy|today|tonight|tomorrow|week(?:end)?)\b/i.test(said))return null;
  const span=window.calData.homeSpan();
  let evs=window.calData.covers(span.from,span.to)?window.calData.eventsIn(span.from,span.to):null;
  if(!evs){
    try{ evs=await Promise.race([window.calData.load(span.from,span.to),new Promise(function(r){ setTimeout(function(){ r(null); },6000); })]); }catch(e){ evs=null; }
  }
  if(!evs||window.calData.connected()===false)return null; // no calendar: the quick answer says so, as before
  try{ return calAnswer(said,evs,state.tasks,new Date(),function(f,t){ return f>=span.from&&t<=span.to; }); }catch(e){ return null; }
}
async function homeCalSend(said,got){
  const inp=$('homeInput'); inp.value=''; homeWelcomed(); buzz('send');
  let r; try{ r=await window.calAddFromLink(got); }catch(e){ r={ok:false,error:'Couldn’t add it: '+e.message}; }
  const text=r.ok?r.msg+(r.school?'':' Its events reach your to-do list in a few minutes.')+' You’ll find it in Settings, under Calendar & email.'
    :'I couldn’t add that calendar. '+r.error;
  const thread=homeThreadLoad(), entry={said:said,at:Date.now(),quick:true,plain:'ask',ansAt:Date.now(),text:text};
  thread.push(entry); homeThreadSave(thread);
  renderHome(); homeToEnd(); inp.focus();
  return entry;
}
function homeQuickOn(){
  if(window.desktop&&window.desktop.homeAsk)return agentAvailable()&&!homeAiMissing();
  if(homePhoneOwn())return true; // a phone with his AI keys on it
  return homeRelayOn()||homeCloudOn(); // a phone with none: one of his computers, then Romulus cloud
}
function homePhoneOwn(){ return !!(window.phoneAi&&window.phoneAi.ready())&&typeof homeAskPrompt==='function'; }
function homeRelayOn(){ return typeof syncEnabled==='function'&&syncEnabled()&&typeof window.sharedSync==='function'&&agentAvailable(); }
function homeCloudOn(){ return !!(window.cloudAgQuick&&window.cloudAgQuick.ready())&&typeof homeAskNotes==='function'; }
/* a phone: the same ask with the AI keys on the phone (phone-ai.js), its own calendars (mobile/cal-phone.js) and
   the prompt the computer uses (home-ask.js). A question with his private words or about his money becomes a task. */
let homePhoneEv=null; // {at, days, events}: his calendar, kept a few minutes so the next question is quick
async function homePhoneEvents(days){
  if(!(window.phoneCal&&window.phoneCal.calEvents))return null;
  if(homePhoneEv&&homePhoneEv.days>=days&&Date.now()-homePhoneEv.at<3*60*1000)return homePhoneEv.events;
  try{ homePhoneEv={at:Date.now(),days:days,events:await window.phoneCal.calEvents(1,days)}; }catch(e){ if(!homePhoneEv)return null; }
  return homePhoneEv.events;
}
// what a phone may send to an AI for this question: {task: true} when it is private, else what homeAskPrompt takes
// does this text have one of his private words in it? Where that can't be checked, it counts as private
function homePriv(text){
  const words=typeof window.cloudAgPrivateWords==='function'?window.cloudAgPrivateWords():null;
  return typeof cloudAgPrivateIn!=='function'||!!cloudAgPrivateIn(text,words);
}
function homeHis(said,talk){ return [said].concat((talk||[]).map(function(h){ return h.q; })); }
function homeTopics(said,talk){ return homeTopicsFor(said,(talk||[]).map(function(h){ return h.q; })); }
function homeMode(){ return typeof window.homeSrcModeNow==='function'?window.homeSrcModeNow():'split'; }
/* must this one be answered on a computer of his? By his own model (a private word, or a source that stays home:
   home-sources.js homeSrcLocal), or because only a computer can read his email */
function homeNeedsHome(said,talk){
  const topics=homeTopics(said,talk);
  return topics.indexOf('mail')>=0||homeSrcLocal(topics,homeMode(),homePriv(said),healthAiOk());
}
async function homePhonePack(said,talk,plain){
  const priv=homePriv;
  talk=(talk||[]).filter(function(h){ return !h.home&&!priv(h.q+'\n'+h.a); }); // what his own model answered stays with it
  const his=homeHis(said,talk).join('\n');
  if(typeof CLOUD_AG_MONEY!=='undefined'&&CLOUD_AG_MONEY.test(his))return {task:true};
  if(plain){ let z=''; try{ z=Intl.DateTimeFormat().resolvedOptions().timeZone; }catch(e){} return {question:said,now:new Date(),timeZone:z,tasks:[],events:null,history:talk,plain:true}; } // not about his things: nothing of his goes
  // the other things the question is about, minus any line with a private word (the ones that stay home never get here)
  const g=window.homeSrcGather(homeTopics(said,talk),said);
  const sections=g.open.concat(homeMode()==='cloud'?g.home.filter(function(x){ return x.topic!=='health'||healthAiOk(); }):[]).map(function(x){ return homeSrcSift(x,function(l){ return !priv(l); }); });
  const s=homeAskSendable(homeQuickTasks(state.tasks,todayStart().getTime()),function(t){ return !priv(t.title); });
  // a week of calendar, or as far as the question reaches ("in December": to the end of December)
  const now=new Date(), ahead=homeAskDaysAhead([said].concat(talk.map(function(h){ return h.q; })),now), events=await homePhoneEvents(ahead+2);
  let zone=''; try{ zone=Intl.DateTimeFormat().resolvedOptions().timeZone; }catch(e){}
  return {question:said,now:now,timeZone:zone,tasks:s.tasks,events:events,history:talk,held:s.held,ahead:ahead,sections:sections};
}
async function homePhoneAsk(said,talk,plain){
  const q=await homePhonePack(said,talk,plain); if(q.task)return q;
  const given=homeAskPrompt(q), r=await window.phoneAi.ask(given,null,1500);
  if(!r||!r.text)return {why:(r&&r.why)||'No answer.'};
  const out=homeAskAnswer(r.text,plain?null:given);
  return out.task?out:{text:out.text,via:r.via};
}
/* a phone with no AI of its own. First one of his computers: the question is already in the synced conversation,
   marked as asked (entry.ask), and a computer that sees it writes the answer onto it (homeServe). This waits for
   that, looking at the shared record every couple of seconds. → {text} | {task: true} | null when nobody answered */
const HOME_RELAY_KEY='home.relayHit.v1'; // when a computer last answered: it is worth waiting longer for one that has
// with Romulus cloud to fall back on, a computer gets less time to answer first
function homeRelayWait(){ let hit=0; try{ hit=+localStorage.getItem(HOME_RELAY_KEY)||0; }catch(e){} return homeCloudOn()?(hit?8000:4000):(hit?14000:7000); }
const HOME_RELAY_HOME_MS=75000; // his own model is slower than a cloud AI: one that must stay home gets this long
async function homeRelayAsk(entry,ms){
  const until=Date.now()+(ms||homeRelayWait());
  if(typeof schedulePush==='function')schedulePush();
  while(Date.now()<until){
    await new Promise(function(ok){ setTimeout(ok,1500); });
    try{ await window.sharedSync(); }catch(e){}
    const e=homeThreadLoad().find(function(x){ return x.quick&&x.at===entry.at; });
    if(!e)return null;
    if(e.text||e.pass){ try{ localStorage.setItem(HOME_RELAY_KEY,String(Date.now())); }catch(x){} return e.text?{text:e.text,via:'your computer',home:!!e.home}:{task:true}; }
  }
  return null;
}
// then Romulus cloud, the way a task goes there, when he has said it may always be used
async function homeCloudAsk(said,talk,entry){
  const plain=!!entry.plain, q=await homePhonePack(said,talk,plain); if(q.task)return q;
  homeAsking[entry.at]='cloud'; renderHome();
  const given=homeAskNotes(q,HOME_ASK_NOTES_QUICK), r=await window.cloudAgQuick.ask(said,given,90000,plain);
  if(!r||!r.text)return {why:(r&&r.why)||'No answer.'};
  const out=homeAskAnswer(r.text,plain?null:given+'\n'+said); // TASK: not one for the lists, so the Agent takes it
  return out.task?out:{text:homeHuman(out.text),via:r.via};
}
// what a computer's main process is asked (main/home-ask.js): the question, his tasks, and the other sources it is
// about, the ones that stay on his own model kept apart, with his choice from Settings
function homeDeskReq(said,talk,plain){
  if(plain)return {question:said,tasks:[],history:talk,sections:[],homeSections:[],mode:homeMode(),plain:true}; // not about his things: none of them go
  const g=window.homeSrcGather(homeTopics(said,talk),said);
  return {question:said,tasks:homeQuickTasks(state.tasks,todayStart().getTime()),history:talk,sections:g.open,homeSections:g.home,mode:homeMode(),healthAi:healthAiNow()};
}
async function homeQuickAsk(said,talk,entry){
  if(window.desktop&&window.desktop.homeAsk)return window.desktop.homeAsk(homeDeskReq(said,talk,entry.plain));
  const home=homeNeedsHome(said,talk); // one for a computer of his: never this phone's AI keys, never Romulus cloud
  if(!home&&homePhoneOwn())return homePhoneAsk(said,talk,entry.plain);
  let r=entry.ask?await homeRelayAsk(entry,home?HOME_RELAY_HOME_MS:0):null;
  if(!r&&!home&&homeCloudOn())r=await homeCloudAsk(said,talk,entry);
  if(r)return r;
  // about his notes, health or email and nobody home: say so, since a task could not read those either
  return home&&homeTopics(said,talk).length?{why:'That one is answered on your computer, and none picked it up. Open Romulus on your computer or mini PC, then ask again.'}:{task:true};
}
/* a computer: answer what a phone asked (entry.ask), once. The answer, or a pass when it is one for the Agent,
   is written onto the message and travels back with the conversation. */
const homeServing={};
const HOME_SERVE_MS=3*60*1000; // older than this, the phone has stopped waiting
function homeServe(){
  if(!(window.desktop&&window.desktop.homeAsk)||!agentAvailable()||homeAiMissing())return;
  const list=homeThreadLoad(), now=Date.now();
  list.forEach(function(e,n){
    if(!e||!e.quick||!e.ask||e.text||e.pass||homeServing[e.at]||Math.abs(now-e.ask)>HOME_SERVE_MS)return;
    homeServing[e.at]=1;
    (async function(){
      let r=null;
      try{ r=await window.desktop.homeAsk(homeDeskReq(e.said,homeQuickTalk(list.slice(0,n)),e.plain)); }catch(x){}
      const cur=homeThreadLoad(), i=cur.findIndex(function(x){ return x.quick&&x.at===e.at; });
      if(i<0||cur[i].text||cur[i].pass)return; // another computer got there first, or the phone gave up
      cur[i]=r&&r.text?Object.assign({},cur[i],{text:r.text,ansAt:Date.now()},r.home?{home:1}:{}):Object.assign({},cur[i],{pass:1});
      homeThreadSave(cur); renderHome();
    })();
  });
}
// plain: 'ask' or 'chat' when it is not about his things (homeLight): answered with none of his lists sent
async function homeQuickSend(said,thread,plain){
  const inp=$('homeInput'), entry={said:said,at:Date.now(),quick:true}, talk=homeQuickTalk(thread);
  if(plain)entry.plain=plain;
  if(!(window.desktop&&window.desktop.homeAsk)&&homeRelayOn()&&(!homePhoneOwn()||homeNeedsHome(said,talk)))entry.ask=entry.at; // asked of one of his computers
  thread.push(entry); homeThreadSave(thread); homeAsking[entry.at]=1;
  inp.value=''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
  let r=null;
  try{ r=await homeQuickAsk(said,talk,entry); }catch(e){}
  delete homeAsking[entry.at];
  const list=homeThreadLoad(), i=list.findIndex(function(e){ return e.quick&&e.at===entry.at; });
  // a plain question nobody could answer just now goes to the Agent, as it always did
  if(plain==='ask'&&(!r||(!r.text&&!r.task)))r={task:true};
  // small talk is never made a to-do
  if(plain==='chat'&&r&&r.task)r={text:'OK.'};
  if(r&&r.task){ // not one it can answer from his tasks and calendar: the Agent takes it, as before
    // one that was asked of a computer is in the shared conversation already: it is marked passed and no longer drawn
    if(i>=0){ if(list[i].ask)list[i]=Object.assign({},list[i],{pass:1}); else list.splice(i,1); homeThreadSave(list); }
    return homeTaskSend(said,true);
  }
  entry.text=(r&&(r.text||r.why))||'That didn’t go through. Try it again.'; entry.ansAt=Date.now();
  if(!r||!r.text)entry.failed=true;
  if(r&&r.home)entry.home=1; // his own model answered: the answer is not passed to another AI as chat history
  if(i>=0){ list[i]=entry; homeThreadSave(list); }
  renderHome(); homeToEnd();
  return entry;
}
// what he sent becomes a task: his own, or the Agent's. keepBox: the box may hold his next message already.
// whoIs: 'agent' when that is settled already (home-sense.js), else homeWho decides
async function homeTaskSend(said,keepBox,whoIs){
  const inp=$('homeInput');
  if(homeBusy)return;
  homeBusy=true; homeReplyTo=null;
  const who=agentAvailable()?(whoIs||homeWho(said)):'me';
  const before={}; state.tasks.forEach(function(t){ before[t.id]=1; });
  const mine=who==='me'?homeMine(said):null;
  $('newTitle').value=mine?mine.title:said;
  $('newDue').value=''; $('newTime').value=''; $('newTag').value='';
  addWsOverride=who==='agent'?'agent':mine.ws==='work'&&workConfigured()?'work':'personal';
  let res; try{ res=await addTask(); }catch(e){ res='error'; } finally{ addWsOverride=null; homeBusy=false; }
  const entry={said:said,at:Date.now()};
  if(res==='same'&&sameAskHeld){ entry.id=sameAskHeld.id; entry.same=true; hideSameAsk(); $('newTitle').value=''; } // he has this one already: show that task
  else{
    const made=state.tasks.find(function(t){ return !before[t.id]; });
    if(made)entry.id=made.id;
    else{ const vt=$('voiceToast'); entry.text=res==='error'?'That didn’t go through. Try it again.':(vt&&!vt.hidden&&vt.textContent)||'Done.'; } // groceries, a task sent to someone in the group
  }
  // tasks that are gone leave the thread here, once the list is known to be loaded
  const list=homeThreadLoad().filter(function(e){ return !e.id||state.tasks.some(function(t){ return t.id===e.id; }); });
  list.push(entry); homeThreadSave(list);
  if(!keepBox)inp.value='';
  homeWelcomed(); renderHome();
  inp.focus(); homeToEnd();
  return entry;
}
function homeToEnd(){
  if(homePhone()&&homePaneNow()==='chat'){ window.scrollTo(0,document.documentElement.scrollHeight); return; } // the newest message sits just over the box
  const th=$('homeThread'); th.scrollTop=th.scrollHeight; // a computer: the thread scrolls inside the window
  const last=th.lastElementChild; if(last&&last.scrollIntoView)last.scrollIntoView({block:'nearest'});
}
// is the newest message in view (or close)? false when he has scrolled up
function homeNearEnd(){
  if(homePhone()&&homePaneNow()==='chat'){ const d=document.documentElement; return d.scrollHeight-window.scrollY-window.innerHeight<120; }
  const th=$('homeThread'); if(!th)return true;
  if(th.scrollHeight>th.clientHeight+4)return th.scrollHeight-th.scrollTop-th.clientHeight<120;
  const d=document.documentElement; return d.scrollHeight-window.scrollY-window.innerHeight<120; // the page scrolls, not the thread
}
/* ── on a phone: the chat fills the screen; a swipe left shows the lists and tabs, a swipe right comes back ── */
function homePhone(){ return typeof matchMedia==='function'&&matchMedia('(max-width:520px)').matches; }
// 'chat' or 'dash' (Tasks: the lists)
function homePaneNow(){ return document.body.classList.contains('home-dash')?'dash':'chat'; }
// the little glide in when Home changes over, unless tab-slide.js is sliding the pages across itself
function homeAnim(){ document.body.classList.toggle('home-anim',!document.documentElement.classList.contains('tab-sliding')); }
function homePane(to){
  if(homePaneNow()===to)return;
  homeAnim();
  document.body.classList.toggle('home-dash',to!=='chat');
  renderHome(); if(to==='chat')homeToEnd(); else window.scrollTo(0,0);
}
// replies typed into a notification or a task's own box join the thread; nothing from before this was first run
function homeSince(){
  let s=0; try{ s=+localStorage.getItem('home.since.v1')||0; if(!s){ s=Date.now(); localStorage.setItem('home.since.v1',String(s)); } }catch(e){}
  return s||Date.now();
}

/* ── talking: say it, hear the answer, say the next thing. The same conversation as typing. ── */
const homeTalk={on:false,waitFor:0,partial:null};
const HOME_WAVE='<svg class="home-wave" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 8v2M5.5 5.5v7M9 2.5v13M12.5 5.5v7M16 8v2"/></svg>';
function homeTalkBtn(){
  const b=$('homeMicBtn'); if(!b)return;
  // a phone shows it as a Talk button with the word on it (home.css .home-wave, .home-mic-word); a computer keeps the small mic
  b.classList.toggle('on',homeTalk.on); b.innerHTML=(homeTalk.on?I.stop:'<span class="home-mic-ico">'+I.mic+'</span>'+HOME_WAVE)+'<span class="home-mic-word">'+(homeTalk.on?'Stop':'Talk')+'</span>';
  b.title=homeTalk.on?'Stop talking':'Talk to Romulus'; b.setAttribute('aria-label',b.title);
}
function homeTalkEnd(msg){
  homeTalk.on=false; homeTalk.waitFor=0;
  try{ if(window.speechSynthesis)window.speechSynthesis.cancel(); }catch(e){}
  $('homeInput').placeholder='Message Romulus'; homeTalkBtn(); renderHome();
  if(msg)voiceToast(msg,true);
}
function homeSpeak(text,then){
  const say=homePlain(text,700);
  if(!say||!window.speechSynthesis||typeof SpeechSynthesisUtterance==='undefined'){ then(); return; }
  let went=false; const done=function(){ if(went)return; went=true; then(); };
  try{
    const u=new SpeechSynthesisUtterance(say); u.onend=done; u.onerror=done;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
    setTimeout(done,90000); // a voice that never reports the end must not leave it stuck
  }catch(e){ done(); }
}
async function homeListen(){
  const v=voiceEngine(); if(!v||!homeTalk.on)return;
  if(voiceOn){ homeTalkEnd(); return; } // the Speak button is already listening
  const inp=$('homeInput'); let heard='', partial=null;
  voiceOn=true; inp.value=''; inp.placeholder='Listening…';
  try{ partial=v.onPartial(function(text){ heard=text; inp.value=text; }); }catch(e){}
  let r=null, err='';
  try{ r=await v.listen(); if(r&&r.error)err=r.error; }catch(e){ err=(e&&e.message)||'Voice didn’t work'; }
  voiceOn=false; try{ if(partial&&partial.remove)partial.remove(); }catch(e){}
  if(!homeTalk.on){ inp.value=''; return; } // stopped while listening
  if(err){ inp.value=''; homeTalkEnd(err); return; }
  const said=((r&&r.text)||heard||'').trim();
  if(!said){ inp.value=''; homeTalkEnd(); return; } // nothing said: the talk is over
  inp.value=said; inp.placeholder='Message Romulus';
  const entry=await homeSend();
  if(!homeTalk.on)return;
  const t=entry&&entry.id?state.tasks.find(function(x){ return x.id===entry.id; }):null;
  if(t&&taskWs(t)==='agent'&&!homeAnswer(t,entry)){ homeTalk.waitFor=entry.at; inp.placeholder='One sec…'; return; } // homeDrawThread speaks the answer when it lands
  homeSpeak(t?homeHuman((homeAnswer(t,entry)||{}).text)||'Got it. It’s on your list.':(entry&&entry.text)||'Done.',homeListen);
}
function homeTalkToggle(){
  if(homeTalk.on){ const v=voiceEngine(); homeTalkEnd(); if(v&&voiceOn){ try{ v.stop(); }catch(e){} } return; }
  if(!voiceEngine())return;
  homeTalk.on=true; homeTalkBtn(); buzz('tap'); homeListen();
}
// the guess was wrong: the task goes to the other side under a new id, and the thread follows it
function homeFlip(t,toWs){
  const nid=uid();
  homeThreadSave(homeThreadLoad().map(function(e){ if(e.id===t.id){ e.id=nid; delete e.same; } return e; }));
  moveTask(t,toWs,nid);
}
function homeCheck(t){
  const b=el('button','home-check'+(t.done?' on':'')); b.type='button'; b.innerHTML=t.done?I.check:'';
  b.setAttribute('aria-label',t.done?'Mark as not done':'Mark as done'); b.title=t.done?'Not done after all':'Done';
  b.addEventListener('click',function(e){ e.stopPropagation(); const live=liveTask(t); if(!live.done)buzz('check'); setDone(live,!live.done); touch(); });
  return b;
}
// {chip:[class,text], sub, need, acts:[[label,fn,accent]]} for a task on a card or a row
function homeStatus(t){
  const out={chip:null,sub:'',need:false,acts:[]};
  const open=function(){ openTaskById(t.id); };
  if(taskWs(t)!=='agent'){
    if(t.due){ const d=dateInfo(t.due,t.dueTime); out.chip=[d.cls==='late'?'late':'',d.text]; }
    out.sub=t.done?'Done.':'Got it. On your list.'+(t.recur?' It’ll come back each time.':'');
    return out;
  }
  const note=homePlain(homeHuman(t.note));
  if(t.done){ out.chip=['','done']; out.sub=note; if(t.note)out.acts.push(['See it',open]); return out; }
  if(t.status==='needs-you'&&!t.parked&&typeof homeApproveActs==='function'&&homeApproveActs(t,out,open)){} // a yes it waits on: Approve / Not now right on the card (home-made.js)
  else if(t.status==='needs-you'&&!t.parked){ out.chip=['needs','needs you']; out.need=true; out.sub=note||'I need something from you.'; out.acts.push(['Answer',open,true]); }
  else if(t.status==='needs-you'){ out.chip=['','set aside']; out.sub=note; out.acts.push(['See it',open]); }
  else if(t.status==='working'){ out.chip=['working','working']; out.sub='On it.'; out.acts.push(['Watch',open]); }
  else if(t.status==='done'){ out.chip=['ready','finished']; out.sub=note||'All done.'; out.acts.push(['See it',open]); }
  else if(homeAiMissing()){ out.chip=['','waiting']; out.sub='I need an AI connected first.'; out.acts.push(['Connect an AI',function(){ openSettingsAt('agentGroup','aiSection'); },true]); }
  else{ out.chip=['','waiting']; out.sub='I’ll take this one. I’ll ask before anything final.'; }
  return out;
}
// Romulus's side of the thread: a plain line, or an answer drawn as the text it is (lists, links, bold)
function homeFrom(text,rich){
  const f=el('div','home-from'+(rich?' home-answer':'')); f.appendChild(el('span','mono','Romulus'));
  if(rich){ const b=el('div','home-answer-text'); b.appendChild(richText(text)); f.appendChild(b); }
  else f.appendChild(document.createTextNode(text));
  return f;
}
function homeCard(t,entry,answered){
  const st=homeStatus(t), isAgent=taskWs(t)==='agent';
  if(answered)st.sub=''; // the answer is written out in full under the card
  const card=el('div','home-card'+(st.need?' need':'')+(t.done?' done':''));
  const top=el('div','home-card-top');
  top.appendChild(homeCheck(t));
  const title=el('span','home-title',t.title.replace(/(^|\s)#(legion|research)\b/ig,' ').trim()); title.title='Open this task';
  title.addEventListener('click',function(){ openTaskById(t.id); });
  top.appendChild(title);
  if(isAgent)top.appendChild(el('span','chip st home-who','Agent'));
  if(st.chip)top.appendChild(el('span','chip st'+(st.chip[0]?' '+st.chip[0]:''),st.chip[1]));
  card.appendChild(top);
  const sub=(entry&&entry.same&&!t.done?'You already had this one. ':'')+st.sub;
  if(sub)card.appendChild(el('div','home-sub',sub));
  if(st.cart&&typeof cartStrip==='function'){ const c=cartStrip(t); c.classList.add('home-cart'); card.appendChild(c); } // an order waiting on his yes: its picture cards, sizes and ideas (grocery-list.js)
  const acts=el('div','home-acts');
  st.acts.forEach(function(a){ const b=el('button',a[2]?'btn-accent':'ghost home-ghost',a[0]); b.type='button'; b.addEventListener('click',a[1]); acts.appendChild(b); });
  // wrong side? one tap moves it
  if(!t.done&&agentAvailable()&&(!isAgent||t.status==='queued')){
    const fl=el('button','home-link',isAgent?'I’ll do it myself':'Give it to the Agent'); fl.type='button';
    fl.addEventListener('click',function(){ homeFlip(liveTask(t),isAgent?'personal':'agent'); });
    acts.appendChild(fl);
  }
  if(acts.childNodes.length)card.appendChild(acts);
  return card;
}
function homeSetupLinks(){
  const row=el('div','home-setup');
  const add=function(label,fn){ const b=el('button','home-link',label); b.type='button'; b.addEventListener('click',function(){ homeWelcomed(); fn(); }); row.appendChild(b); };
  const desktop=!!(window.desktop&&window.desktop.aiStatus);
  if(homeAiMissing())add('Connect an AI',function(){ switchTab('agent'); window.scrollTo(0,0); });
  if(!syncEnabled())add(desktop?'Sync with my phone':'Sync with my computer',function(){ openSettingsAt(null,'syncSection'); });
  if((window.desktop&&window.desktop.calOverview)||window.phoneCal)add('Connect my calendar and email',function(){ if(window.openConnect)window.openConnect(); else openSettingsAt('calGroup','gcalSection'); });
  if(!state.tasks.length&&$('welcomeImportBtn'))add('Bring tasks from another app',function(){ switchTab('list'); $('welcomeImportBtn').click(); });
  return row.childNodes.length?row:null;
}
// Romulus working on an answer: the turning star and a shimmer (busy-line.js), and three dots that rise in turn
function homeThinking(words){
  const d=el('div','home-thinking home-think'); d.setAttribute('role','status'); d.setAttribute('aria-label',(words||'Romulus is thinking')+'…');
  if(typeof busyStar==='function')d.appendChild(busyStar());
  d.appendChild(el('span','busy-verb',words||'Thinking'));
  const dots=el('span','home-dots'); for(let i=0;i<3;i++)dots.appendChild(el('i')); d.appendChild(dots);
  return d;
}
function homeDrawThread(){
  const box=$('homeThread');
  // on a computer the thread scrolls on its own: a redraw keeps his place, or stays at the newest message
  const wasTop=box.scrollTop, atEnd=box.scrollHeight-box.scrollTop-box.clientHeight<40;
  box.textContent='';
  const all=homeThreadLoad().map(function(e){ return {e:e,t:e.id?state.tasks.find(function(t){ return t.id===e.id; }):null}; })
    .filter(function(x,i,l){ return x.t?!x.t.done&&!homeQuiet(x.t)&&!x.e.signin:(!x.e.id&&(x.e.text||(x.e.quick&&!x.e.pass)||(x.e.pick&&!x.e.picked))&&!(typeof homeBriefDupe==='function'&&homeBriefDupe(l.map(function(y){ return y.e; }),x.e))); }); // ticked off: it leaves the conversation (unticking it brings it back)
  const shown=homeShowAll?all:all.slice(-HOME_SHOW);
  if(!all.length){
    const intro=el('div','home-from'); intro.appendChild(el('span','mono','Romulus'));
    intro.appendChild(document.createTextNode(agentAvailable()
      ?'Hey. What do you need? I’ll put it on your list or do it myself. I ask before anything final.'
      :'Hey. What do you need? I’ll put it on your list and sort out the date.'));
    box.appendChild(intro);
    const links=homeSetupLinks(); if(links)box.appendChild(links);
  }
  if(shown.length<all.length){
    const more=el('button','home-link home-earlier','Earlier ('+(all.length-shown.length)+')'); more.type='button';
    more.addEventListener('click',function(){ homeShowAll=true; renderHome(); }); box.appendChild(more);
  }
  let spoken=null;
  // a message he can reply to: it drags to the right on a phone (the touch code below); btn adds the arrow a computer shows beside it
  const canReply=agentAvailable();
  const mark=function(n,t,quote,btn){
    if(!canReply||!homeReplyable(t))return n;
    n.dataset.rid=t.id; n.dataset.rq=homePlain(quote,120);
    if(btn){
      const b=el('button','home-reply-btn'); b.type='button'; b.innerHTML=HOME_REPLY_ICO; b.title='Reply to this'; b.setAttribute('aria-label','Reply to this');
      b.addEventListener('click',function(ev){ ev.stopPropagation(); homeReplySet(n.dataset.rid,n.dataset.rq); }); n.appendChild(b);
    }
    return n;
  };
  shown.forEach(function(x,i){
    if(homeGap(i?shown[i-1].e.at:0,x.e.at))box.appendChild(el('div','home-day',homeWhen(x.e.at))); // a time line over the thread after a break (home-menu.js)
    if(x.e.from!=='task'&&x.e.from!=='romulus'){ // romulus: a message Romulus started (the morning brief, home-flow.js)
      const me=el('div','home-me'); if(x.e.re)me.appendChild(el('div','home-re',x.e.re));
      me.appendChild(document.createTextNode(x.e.said)); homeMsg(box,mark(me,x.t,x.e.said,true),x,'me',x.e.said); // homeMsg (home-menu.js): a hold opens the message's menu
    }
    if(!x.t&&x.e.pick){ if(typeof window.homeSenseDraw==='function')window.homeSenseDraw(box,x.e); return; } // answer now or the Agent? (home-sense.js)
    if(!x.t&&x.e.quick){ // a quick answer, written out the way the Agent's are
      if(!x.e.text){ box.appendChild(homeAsking[x.e.at]==='cloud'?homeThinking('Asking Romulus cloud'):homeAsking[x.e.at]||(x.e.ask&&Math.abs(Date.now()-x.e.ask)<HOME_SERVE_MS)?homeThinking():el('div','home-thinking','That didn’t go through. Try it again.')); return; }
      if(x.e.pantry&&typeof window.homePantryDraw==='function'){ homeMsg(box,window.homePantryDraw(x.e),x,'from',x.e.text,x.e.ansAt); return; } // picture tiles (home-pantry.js)
      homeMsg(box,homeFrom(x.e.text,!x.e.failed),x,'from',x.e.text,x.e.ansAt); return;
    }
    if(!x.t){ homeMsg(box,homeFrom(x.e.text,x.e.from==='romulus'),x,'from',x.e.text); return; }
    if(x.e.signin){ // he has to sign in again somewhere: Romulus says so, with the link to the spot in Settings; it goes once the to-do is ticked off
      const f=homeFrom(''), words=titleWithSettingsLinks(x.t.title); words.className=''; f.appendChild(words); // task-row.js
      homeMsg(box,f,x,'from',x.t.title);
      const acts=el('div','home-acts'); acts.style.marginLeft='0';
      const ok=el('button','ghost home-ghost','I signed in'); ok.type='button'; ok.title='Take this off';
      ok.addEventListener('click',function(){ setDone(liveTask(x.t),true); touch(); });
      acts.appendChild(ok); box.appendChild(acts); return;
    }
    // Romulus brings a task back at the bottom (home-flow.js homeNudges): a line from him over its card
    if(x.e.nudge)box.appendChild(homeFrom(x.e.nudge==='wait'?'Still waiting on you for this one.':x.e.nudge==='done'?'Finished this one.'
      :typeof groceryTimerTask==='function'&&groceryTimerTask(x.t)?'It’s been 2 weeks since your last grocery order, so I built this one from your usual list. Change anything you like, then say yes and I’ll place it.' // grocery-list.js runGroceryTimer
      :'I need you on this one.'));
    // two messages sent before one answer share it: it is written under the later one (Romulus's own included)
    const ans=homeAnswer(x.t,x.e), mine=ans&&!shown.some(function(y,j){ return j>i&&y.t===x.t&&y.e.at<=ans.at; });
    if(!x.e.reply)box.appendChild(mark(homeCard(x.t,x.e,!!mine),x.t,x.t.title));
    if(mine){ const says=typeof homeYesWords==='function'?homeYesWords(x.t,homeHuman(ans.text)):homeHuman(ans.text); homeMsg(box,mark(homeFrom(says,true),x.t,says,true),x,'from',says,ans.at); if(homeTalk.waitFor===x.e.at)spoken=says; }
    else if(x.e.reply&&!ans&&!x.t.done&&(x.t.status==='queued'||x.t.status==='working'))box.appendChild(homeAiMissing()?el('div','home-thinking','I need an AI connected first.'):homeThinking());
  });
  box.scrollTop=atEnd?box.scrollHeight:wasTop;
  homeReplyDraw();
  if(!homeTalk.on)$('homeInput').placeholder=homeReplyTo?'Reply to Romulus':'Message Romulus';
  if(spoken&&homeTalk.on){ homeTalk.waitFor=0; $('homeInput').placeholder='Message Romulus'; homeSpeak(spoken,homeListen); }
  // things to try, only while the thread is empty
  const tryBox=$('homeTry'); tryBox.textContent=''; tryBox.hidden=all.length>0;
  if(!tryBox.hidden)HOME_TRY.forEach(function(p){
    if(p[1]==='agent'&&!agentAvailable())return;
    const b=el('button','home-try-chip'+(p[1]==='agent'?' agent':''),p[0]); b.type='button'; b.title=p[1]==='agent'?'One for the Agent':'One for your list';
    b.addEventListener('click',function(){ const i=$('homeInput'); i.value=p[0]; i.focus(); i.setSelectionRange(p[0].length,p[0].length); });
    tryBox.appendChild(b);
  });
}
/* ── everything open, by who it waits on ── */
// filter (your own list only): {tags, wsOn} puts the three-line filter button in the heading, the one the To do tab has
function homeRailGroup(box,label,tasks,max,accent,moreTab,filter){
  if(!tasks.length&&!filter)return;
  const head=el('div','home-rh'); head.appendChild(el('span','mono'+(accent?' home-accent':''),label));
  if(filter)fmenuDraw(head,filter.tags,filter.wsOn); // lists.js
  head.appendChild(el('span','mono',String(tasks.length))); box.appendChild(head);
  if(!tasks.length)box.appendChild(el('div','home-empty','Nothing open under this filter.')); // the heading stays, so the filter can be changed back
  tasks.slice(0,max).forEach(function(t){
    const st=homeStatus(t);
    const r=el('div','home-r'+(t.done?' done':''));
    r.appendChild(homeCheck(t));
    const n=el('span','home-r-title',t.title.replace(/(^|\s)#(legion|research)\b/ig,' ').trim()); r.appendChild(n);
    if(st.chip&&!t.done&&!st.need)r.appendChild(el('span','chip st'+(st.chip[0]?' '+st.chip[0]:''),st.chip[1]));
    r.title=st.need&&st.sub?st.sub:'Open this task';
    r.addEventListener('click',function(){ openTaskById(t.id); });
    box.appendChild(r);
  });
  if(tasks.length>max){
    const more=el('button','home-link home-more',(tasks.length-max)+' more'); more.type='button';
    more.addEventListener('click',function(){ if(moreTab==='done')state.showDone=true; switchTab(moreTab==='agent'?'agent':'list'); }); box.appendChild(more);
  }
}
function homeDrawRail(){
  const box=$('homeRail'); box.textContent='';
  const byKey=function(a,b){ return getSortKey(a)-getSortKey(b); };
  const agent=state.tasks.filter(function(t){ return inTab(t,'agent')&&!t.done; });
  const needs=agent.filter(function(t){ return t.status==='needs-you'&&!t.parked; }).sort(byKey);
  const allMine=state.tasks.filter(function(t){ return taskWs(t)!=='agent'&&inTab(t,'list')&&!t.done; }).sort(byKey);
  // the same list and tag filter as the To do tab (lists.js render), behind the same three-line button
  const wsOn=workConfigured();
  const listNamed=function(tg){ return wsOn&&['personal','work'].indexOf(tg.toLowerCase())!==-1; };
  const tags=[]; allMine.forEach(function(t){ if(t.tag&&!listNamed(t.tag)&&tags.indexOf(t.tag)===-1)tags.push(t.tag); }); tags.sort(function(a,b){ return a.localeCompare(b); });
  const mine=allMine.filter(function(t){
    if(wsOn&&state.wsFilter){ const w=taskWs(t); if(state.wsFilter==='work'?w!=='work':w==='work')return false; } // Personal includes school
    return state.filter===null||t.tag===state.filter;
  });
  const mineFilter=(wsOn||tags.length)&&allMine.length?{tags:tags,wsOn:wsOn}:null;
  const going=agent.filter(function(t){ return t.status==='queued'||t.status==='working'; }).sort(byKey);
  const day=todayStart().getTime();
  const done=state.tasks.filter(function(t){ return t.done&&t.doneAt&&t.doneAt>=day; }).sort(function(a,b){ return b.doneAt-a.doneAt; });
  homeRailGroup(box,'Needs you',needs,6,true,'agent');
  homeRailGroup(box,'Yours to do',mine,7,false,'list',mineFilter);
  homeRailGroup(box,'The Agent is on',going,5,false,'agent');
  homeRailGroup(box,'Done today',done,4,false,'done');
  if(!box.childNodes.length)box.appendChild(el('div','home-empty','Nothing open.'));
}
// Where he has to sign in, as cards at the top of Home with the suggestions (not in the conversation):
// an AI or a site that signed him out (the to-dos agent-results.js makes, homeSignIn), and a background look
// at his orders that hit a sign-in page (home-flow.js homeSignInLooks)
function homeDrawSignIns(box){
  if(!box)return;
  const card=function(title,ctx){
    const c=el('div','yes-card suggest-card'), head=el('div','yes-head');
    head.appendChild(el('span','yes-who','Sign in needed'));
    if(typeof title==='string')head.appendChild(el('b','yes-title',title)); else{ title.className='yes-title'; head.appendChild(title); }
    c.appendChild(head); if(ctx)c.appendChild(el('p','yes-ctx',ctx));
    const row=el('div','yes-btns'); c.appendChild(row); box.appendChild(c); box.hidden=false;
    return row;
  };
  const btn=function(row,cls,words,fn){ const b=el('button',cls,words); b.type='button'; b.addEventListener('click',fn); row.appendChild(b); };
  const seen={};
  homeThreadLoad().forEach(function(e){
    if(!e||!e.signin||seen[e.id])return; seen[e.id]=1;
    const t=state.tasks.find(function(x){ return x.id===e.id; }); if(!t||t.done||Date.now()-(t.signinLater||0)<86400000)return; // Ignore for now: off Home for a day, the to-do stays on his list
    const words=typeof titleWithSettingsLinks==='function'?titleWithSettingsLinks(t.title):t.title; // task-row.js: links to the spot in Settings
    const row=card(words,'');
    btn(row,'btn-accent','I signed in',function(){ setDone(liveTask(t),true); touch(); }); btn(row,'btn-ghost','Ignore for now',function(){ liveTask(t).signinLater=Date.now(); touch(); });
  });
  homeSignInLooks(state.tasks).forEach(function(t){
    const name=(typeof LOOK_NAMES==='object'&&LOOK_NAMES[t.orderLook])||t.orderLook;
    const row=card('Sign in to '+name,'So I can check your '+name+' orders for the pantry. Open it, tap Watch, sign in there, then Try again.');
    btn(row,'btn-accent','Open',function(){ openTaskById(t.id); });
    btn(row,'btn-ghost','Try again',function(){
      const l=liveTask(t); l.status='queued'; l.note=null; l.reply=null; l.lookAt=Date.now();
      agentSay(l,'sys','Looking at your recent '+name+' orders again'); touch();
    });
    btn(row,'btn-ghost','Not now',function(){ const l=liveTask(t); l.status='done'; l.note='Skipped for now.'; touch(); });
  });
}
function renderHome(){
  const view=$('homeView'); if(!view||view.hidden)return;
  const near=homeNearEnd(); // scrolled up to read: a new message does not pull him back down
  let grown=homeAdopt(homeThreadLoad(),state.tasks,homeSince()); if(grown)homeThreadSave(grown);
  if(typeof homeNudgeRun==='function'&&homeNudgeRun())grown=true; // Romulus speaks first: the brief, a task finished or waiting (home-flow.js)
  homeDrawThread(); homeDrawRail();
  if(typeof drawSuggestions==='function')drawSuggestions(true,$('homeSuggest')); // list-cards.js: suggestions sit at the top of the chat
  homeDrawSignIns($('homeSuggest')); // and with them, anywhere he has to sign in
  if(typeof drawYesPrompts==='function')drawYesPrompts(state.tasks.filter(function(t){ return taskWs(t)==='agent'&&!t.done&&t.status==='needs-you'&&!t.parked; }),$('homeSuggest')); // list-cards.js: what the Agent asks him, as on the To do tab
  if(typeof homeSegDraw==='function')homeSegDraw(); // the Chat / Tasks switch (home-made.js)
  if(grown&&near)homeToEnd();
}

if (typeof document !== 'undefined') {
$('tabHome').addEventListener('click',function(){ if(state.activeTab!=='home'||homePaneNow()!=='chat')homeAnim(); document.body.classList.remove('home-dash'); switchTab('home'); homeToEnd(); }); // on a phone, Home is the chat
homeSince();
(function(){ // the swipe between the chat and the lists (phone only, Home only)
  let sx=null, sy=0;
  document.addEventListener('touchstart',function(e){
    sx=null;
    if(e.touches.length!==1||state.activeTab!=='home'||!homePhone()||document.body.classList.contains('settings-open'))return;
    if(e.target.closest&&e.target.closest('.tabs,.home-try,input,textarea,pre,table,.swipe'))return; // these scroll sideways or take text
    sx=e.touches[0].clientX; sy=e.touches[0].clientY;
  },{passive:true});
  document.addEventListener('touchend',function(e){
    if(sx===null)return;
    const c=e.changedTouches[0], to=homeSwipeTo(c.clientX-sx,c.clientY-sy,homePaneNow()); sx=null;
    if(document.documentElement.classList.contains('tab-sliding'))return; // tab-slide.js had this one: the two sides rode across under the finger
    if(to){ buzz('tap'); homePane(to); }
  },{passive:true});
})();
(function(){ // drag a message to the right to reply to it (touch). In the chat a swipe right does nothing else.
  const th=$('homeThread'); let n=null, sx=0, sy=0, side=null, go=false;
  const drop=function(){ if(!n)return; n.classList.remove('home-pull'); n.style.transform=''; n.style.removeProperty('--pull'); n=null; };
  th.addEventListener('touchstart',function(e){
    drop();
    if(e.touches.length!==1||!e.target.closest||e.target.closest('pre,table'))return; // those scroll sideways
    n=e.target.closest('[data-rid]'); sx=e.touches[0].clientX; sy=e.touches[0].clientY; side=null; go=false;
  },{passive:true});
  th.addEventListener('touchmove',function(e){
    if(!n)return;
    const dx=e.touches[0].clientX-sx, dy=e.touches[0].clientY-sy;
    if(side===null){
      if(Math.abs(dx)<10&&Math.abs(dy)<10)return;
      side=dx>0&&Math.abs(dx)>Math.abs(dy)*1.3; if(!side){ n=null; return; } // a scroll, or the swipe left to the lists
      n.classList.add('home-pull');
    }
    const p=homeReplyPull(dx);
    n.style.transform='translateX('+p.x+'px)'; n.style.setProperty('--pull',String(p.x/HOME_PULL_MAX));
    if(p.go&&!go)buzz('tap'); go=p.go;
  },{passive:true});
  const end=function(e){ if(!n)return; const m=n, yes=go&&e.type==='touchend'; drop(); if(yes)homeReplySet(m.dataset.rid,m.dataset.rq); };
  th.addEventListener('touchend',end,{passive:true}); th.addEventListener('touchcancel',end,{passive:true});
})();
$('homeReplyX').addEventListener('click',function(){ homeReplyClear(); $('homeInput').focus(); });
$('homeInput').addEventListener('keydown',function(e){ if(e.key==='Escape'&&homeReplyTo){ e.stopPropagation(); homeReplyClear(); } });
$('homeSendBtn').addEventListener('click',homeSend);
$('homeMicBtn').addEventListener('click',homeTalkToggle);
if(voiceEngine()){ $('homeMicBtn').hidden=false; homeTalkBtn(); }
$('homeInput').addEventListener('keydown',function(e){ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); homeSend(); } });
// Home is where the app opens, unless it is switched off in Settings > Tabs (tab-picker.js ran just before this).
// Only the shell is shown here; init.js draws it once the tasks are loaded.
if(!$('tabHome').classList.contains('tab-off')){
  state.activeTab='home';
  $('tabList').classList.remove('active'); $('tabList').setAttribute('aria-selected','false');
  $('tabHome').classList.add('active'); $('tabHome').setAttribute('aria-selected','true');
  $('listView').hidden=true; $('homeView').hidden=false; document.querySelector('.composer').hidden=true; document.body.classList.add('home-mode');
}
}
