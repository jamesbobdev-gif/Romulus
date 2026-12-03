/* Home: answer it now, or give it to the Agent? (homeSense). home.js homeSend asks this once a message is not
   arithmetic, his calendar, a question about his own day, or a reply to an Agent task.
   - 'answer': a question he could ask anyone and the AI knows ("explain compound interest", "how do I boil an egg",
     "write a poem for mom"). Answered in the chat with none of his lists sent (home.js homeQuickSend). The AI still
     hands it to the Agent when it turns out to need the web.
   - 'chat': small talk.
   - 'agent': something that changes or sits on a web page ("cheapest flight to Denver", "find a plumber near me", a
     link). An Agent task, as before.
   - 'unsure': it could be either ("find a pancake recipe", "recommend a book", "write an email to my landlord",
     "who won the game"). Romulus asks him which (homeSenseAsk), and remembers what he picked for that kind of message,
     so the same kind is not asked again (localStorage 'home.sense.v1', by homeSenseKey).
   - '': something to be done ("book a table", "pay rent on the 1st"), or not a question at all: never answered here,
     and home.js homeWho decides whose it is, as before.
   While he talks to Home out loud there is no button to press, so 'unsure' is answered.
   Also the date and time, worked out here with no AI (homeSenseClock).
   Loads after home.js and uses its words; a test loads it in Node. Every top-level name starts with homeSense or
   HOME_SENSE. */
'use strict';

const homeSn=typeof homeOwn==='function'
  ?{HOME_LEAD:HOME_LEAD,homeOwn:homeOwn}
  :require('./home.js');

const HOME_SENSE_SMALL=/^(?:hi|hiya|hey|hello|yo|sup|thank(?:s| you)(?: so much| a lot)?|thx|ty|ok(?:ay)?|k|cool|nice|great|awesome|perfect|sweet|got it|sounds good|good (?:morning|afternoon|evening|night|job|one)|gm|gn|lol|lmao|haha+|never ?mind|nvm|sorry|bye|goodbye|see (?:you|ya)|how are you|how(?:'s| is) it going|what(?:'s|s| is) up|who are you|what can you do|(?:are )?you there|love (?:it|you))(?:[\s,]+(?:romulus|man|dude|bro|there|again|then|doing|today|later))*[\s!.?]*$/i;
// something done for him, out in the world
const HOME_SENSE_DO=/^(?:order|reorder|re-order|buy|purchase|book|reserve|track|pay|send|email|e-mail|text|message|dm|reply to|respond to|answer (?:the|my|that) (?:email|message|text)|cancel|unsubscribe|sign (?:me )?up|register|enroll|apply|fill (?:out|in)|submit|schedule|reschedule|set up|monitor|keep (?:an eye|track|checking)|download|upload|post|tweet|share|log ?in|sign ?in|go to|open|visit|add .+ to (?:my )?cart|check (?:my|the) (?:email|inbox|mail|order|orders|account|bank|balance|package|delivery|status|site|website|page|grades?))\b/i;
// watching something for him
const HOME_SENSE_WATCH=/\b(?:let me know (?:when|if)|tell me when|alert me|notify me|ping me when)\b/i;
// what changes or sits on a web page: the Agent, without asking
const HOME_SENSE_LIVE=/\b(?:cheapest|cheap(?:er)?|best (?:price|deal)|lowest price|prices?|pricing|costs?|in stock|deals?|on sale|coupons?|promo codes?|near me|nearby|around here|open (?:now|today|late|on|right now)|opening hours|hours (?:of|for)|weather|forecast|news|headlines?|stock price|share price|exchange rate|scores?|standings|showtimes?|flights?|tickets?|traffic|reviews?|ratings?|availability|available (?:on|in|at)|delivery|shipping)\b/i;
// words that may mean it changes: asked about, unless a past year says it doesn't
const HOME_SENSE_NOW=/\b(?:latest|newest|recent(?:ly)?|current(?:ly)?|right now|this (?:week|weekend|month|year|season)|tonight|today|yesterday|tomorrow|won|win|wins|winning|released?|coming out|still|anymore)\b/i;
const HOME_SENSE_EVENT=/\b(?:won|win|wins|winning|released?)\b/i;
// a question about how things are, what things mean, how to do something: answered
const HOME_SENSE_TELL=/^(?:explain|understand|describe|define|translate|teach me|walk me through|brainstorm|proofread|rewrite|reword|rephrase|paraphrase|shorten|simplify|fix (?:the |my |this )?(?:grammar|spelling|wording|sentence|paragraph)|make (?:this|it) (?:shorter|longer|clearer|simpler|sound|more|less)|spell|pronounce|convert|calculate|quiz me|give me (?:a |an |some |\d+ )?(?:ideas?|tips?|examples?|names?|synonyms?|words?|jokes?|facts?|reasons?|ways?|options?|suggestions?|questions?|prompts?|quotes?|list)|tell me (?:a |an |some )?(?:joke|story|fact|riddle)|tell me (?:about|how|why|what|who)|help me (?:understand|think|decide|choose|figure|write|word|come up))\b/i;
const HOME_SENSE_ASKS=/^(?:what|what's|whats|when|when's|where|where's|who|who's|whose|which|how|how's|why|is|are|am|was|were|does|do|did|can|could|should|would|will|has|have|any|anything)\b/i;
// verbs that could go either way: what follows decides
const HOME_SENSE_MIXED=/^(?:find(?: me)?|look up|look for|look into|search(?: for)?|research|compare|recommend|suggest|show me|get me|tell me|give me|write(?: me)?|draft|compose|plan|figure out|price out|summari[sz]e|check|list)\b/i;
// what's asked for is words he can have at once (a recipe, ideas, a name)
const HOME_SENSE_SOFT=/\b(?:recipes?|ideas?|synonyms?|words? (?:for|that)|quotes?|meanings?|definitions?|examples?|jokes?|names?|riddles?|tips?|ways? to|things to|steps|instructions|outline|poem|story|caption|bio|toast|speech|haiku|song|limerick|essay|paragraph|summary|list of)\b/i;
// what's asked for is a thing to buy or a place to go: that is on the web
const HOME_SENSE_SHOP=/\b(?:buy|laptops?|phones?|headphones|earbuds|tvs?|monitors?|cars?|shoes|under \$|\$\s?\d|budget|stores?|shops?|restaurants?|places? to (?:eat|stay|go)|bars?|cafes?|coffee shops?|hotels?|airbnbs?|apartments?|gyms?|doctors?|dentists?|plumbers?|electricians?|mechanics?)\b/i;
// a message to someone: drafting it is quick, but sending, or reading what came in, is the Agent's
const HOME_SENSE_LETTER=/\b(?:emails?|e-mails?|letters?|messages?|texts?|notes?|replies|reply|responses?|cover letter)\b/i;
const HOME_SENSE_REPLY=/\b(?:reply|respond|response|answer|back) (?:to|for)\b|\b(?:his|her|their|the) (?:email|message|text)\b|\bin my inbox\b/i;
const HOME_SENSE_LINK=/\bhttps?:\/\/|\bwww\.|\b[\w-]+\.(?:com|org|net|io|edu|gov|co)\b/i;
// small words skipped to find what a message is about, for homeSenseKey
const HOME_SENSE_SKIP=new Set('a an the me my some any good great best nice easy quick simple few couple of for to on about with and or this that these those i you it is are be please new cool fun one two three four five 2 3 4 5 10'.split(' '));

// → the message with the filler and "can you" off the front
function homeSenseWords(text){ return String(text||'').trim().replace(homeSn.HOME_LEAD,'').trim(); }
// a past year in the message ("in 1998", "the 2010 world cup"): what happened then does not change
function homeSensePast(s,now){
  const y=new Date(now||Date.now()).getFullYear();
  return (s.match(/\b(1[5-9]\d\d|20\d\d)\b/g)||[]).some(function(n){ return +n<y; });
}
/* → {pick: 'answer' | 'chat' | 'agent' | 'unsure' | '', key}. key names the kind of message for an 'unsure' one
   ("find:recipe", "write:email"), so what he picks for it can be kept */
function homeSense(text,now){
  const s=homeSenseWords(text), out=function(pick,key){ return {pick:pick,key:key||''}; };
  if(!s||homeSn.homeOwn(text))return out('');
  if(HOME_SENSE_SMALL.test(s))return out('chat');
  if(HOME_SENSE_LINK.test(s))return out('agent');
  if(HOME_SENSE_WATCH.test(s))return out('agent');
  if(/^(?:reply|respond|write back|answer)\b/i.test(s)&&/\b(?:e-?mails?|inbox)\b/i.test(s))return out('agent'); // needs what came in; the Agent asks before sending
  // something done ("book a table", "pay rent on the 1st"): never answered here; homeWho says whose it is
  if(HOME_SENSE_DO.test(s)||/\b(?:every|daily|weekly|monthly|each (?:day|week|month))\b/i.test(s))return out('');
  const long=s.length>240; // he pasted the text in: the words are here, nothing to look up
  if(HOME_SENSE_LIVE.test(s)&&!long)return out('agent');
  const key=homeSenseKey(s);
  const changes=!long&&HOME_SENSE_NOW.test(s)&&!(HOME_SENSE_EVENT.test(s)&&homeSensePast(s,now));
  if(HOME_SENSE_TELL.test(s))return out(changes?'unsure':'answer',key);
  if(/^summari[sz]e\b/i.test(s))return out(long||/:\s*\S[\s\S]{60,}/.test(s)?'answer':'unsure',key);
  const mixed=s.match(HOME_SENSE_MIXED);
  if(mixed){
    const v=mixed[0].toLowerCase();
    if(/^(?:write|draft|compose)/.test(v)){
      if(HOME_SENSE_REPLY.test(s))return out('agent'); // a reply needs what came in
      return out(HOME_SENSE_LETTER.test(s)?'unsure':'answer',key);
    }
    if(/^(?:recommend|suggest|give me|tell me|list)/.test(v)){
      if(HOME_SENSE_SHOP.test(s))return out('agent');
      return out(HOME_SENSE_SOFT.test(s)&&!changes?'answer':'unsure',key);
    }
    if(/^(?:get me|check|price out)/.test(v))return out('agent');
    if(/^(?:show me|plan|figure out)/.test(v))return out(HOME_SENSE_SHOP.test(s)?'agent':'unsure',key);
    // find, look up, search, research, compare: the web, unless what he wants is words he can have at once
    if(HOME_SENSE_SHOP.test(s))return out('agent');
    return out(HOME_SENSE_SOFT.test(s)?'unsure':'agent',key);
  }
  const asks=HOME_SENSE_ASKS.test(s)||/\?\s*$/.test(s);
  if(!asks)return out('');
  if(/^where (?:can|could|do|should) (?:i|we) (?:buy|get|find|order)\b/i.test(s))return out('agent');
  if(HOME_SENSE_SHOP.test(s)&&/\b(?:best|good|which|what)\b/i.test(s)&&!/\bhow\b/i.test(s))return out('unsure',key);
  return out(changes?'unsure':'answer',key);
}
// the kind of message, for keeping what he picked: its first word and the first word that says what about
function homeSenseKey(s){
  const w=String(s||'').toLowerCase().replace(/[’]/g,'\'').split(/[^a-z0-9'$]+/).filter(Boolean);
  if(!w.length)return '';
  let i=1; const two={look:1,find:1,search:1,tell:1,give:1,show:1,get:1,write:1,figure:1,price:1};
  let verb=w[0];
  if(two[verb]&&w[1]&&/^(?:up|for|into|me|out)$/.test(w[1])){ verb+=' '+w[1]; i=2; }
  while(i<w.length&&(HOME_SENSE_SKIP.has(w[i])||/^\d+$/.test(w[i])))i++;
  let what=w[i]||'';
  if(what.length>4&&/s$/.test(what)&&!/ss$/.test(what))what=what.slice(0,-1);
  return verb+':'+what;
}
// what he picked before for this kind of message → 'answer', 'agent' or ''
function homeSenseLearned(map,key){ return key&&map&&(map[key]==='answer'||map[key]==='agent')?map[key]:''; }
// → the map with his pick kept (the newest 200 kinds)
function homeSenseKeep(map,key,pick){
  const m=Object.assign({},map||{});
  if(!key||(pick!=='answer'&&pick!=='agent'))return m;
  delete m[key]; m[key]=pick;
  const keys=Object.keys(m); keys.slice(0,Math.max(0,keys.length-200)).forEach(function(k){ delete m[k]; });
  return m;
}
/* the date or the time: worked out here, no AI. → the answer line, or '' */
function homeSenseClock(text,now){
  const s=homeSenseWords(text).toLowerCase().replace(/[?!.\s]+$/,'');
  const d=new Date(now||Date.now());
  if(/^(?:what(?:'s| is)?\s+(?:the\s+)?(?:date|today'?s date)(?:\s+today)?|what day is (?:it|today)(?:\s+today)?|what(?:'s| is) today|what is the day today|today'?s date)$/.test(s))
    return 'It’s '+d.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'})+'.';
  if(/^(?:what(?:'s| is)?\s+(?:the\s+)?time(?:\s+(?:is it|now|right now))?|what time is it(?:\s+(?:now|right now))?)$/.test(s))
    return 'It’s '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+'.';
  if(/^what (?:year|month) is it$/.test(s))
    return /year/.test(s)?'It’s '+d.getFullYear()+'.':'It’s '+d.toLocaleDateString('en-US',{month:'long'})+'.';
  return '';
}

if (typeof module !== 'undefined' && module.exports) module.exports = { homeSense, homeSenseKey, homeSenseLearned, homeSenseKeep, homeSenseClock, homeSensePast };

if (typeof document !== 'undefined') {
  const HOME_SENSE_KEY='home.sense.v1';
  const homeSenseMap=function(){ try{ const m=JSON.parse(localStorage.getItem(HOME_SENSE_KEY)||'{}'); return m&&typeof m==='object'?m:{}; }catch(e){ return {}; } };
  /* home.js homeSend: → 'answer', 'chat', 'agent', 'unsure' or ''. What he picked before for this kind of message
     stands in for 'unsure'; talking out loud there is no button, so it is answered */
  window.homeSensePick=function(said){
    const r=homeSense(said);
    if(r.pick!=='unsure')return r.pick;
    return homeSenseLearned(homeSenseMap(),r.key)||(homeTalk&&homeTalk.on?'answer':'unsure');
  };
  // ask him: his message, then Romulus's question with a button for each
  window.homeSenseAsk=function(said,thread){
    const inp=$('homeInput'), entry={said:said,at:Date.now(),pick:1,key:homeSense(said).key};
    thread.push(entry); homeThreadSave(thread);
    inp.value=''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
    return entry;
  };
  window.homeSenseDraw=function(box,e){
    box.appendChild(homeFrom('Want a quick answer now, or should the Agent work on it? The Agent can search the web and do things for you, but takes a few minutes.'));
    const acts=el('div','home-acts'); acts.style.marginLeft='0';
    [['answer','Answer now'],['agent','Give it to the Agent']].forEach(function(p){
      const b=el('button','ghost home-ghost',p[1]); b.type='button';
      b.title=p[0]==='answer'?'Answered here in a few seconds. I’ll remember for messages like this':'Made an Agent task. I’ll remember for messages like this';
      b.addEventListener('click',function(){ homeSensePicked(e.at,p[0]); });
      acts.appendChild(b);
    });
    box.appendChild(acts);
  };
  function homeSensePicked(at,pick){
    const list=homeThreadLoad(), i=list.findIndex(function(x){ return x&&x.pick&&x.at===at; });
    if(i<0||list[i].picked)return;
    const e=list[i];
    list[i]=Object.assign({},e,{picked:pick}); homeThreadSave(list);
    try{ localStorage.setItem(HOME_SENSE_KEY,JSON.stringify(homeSenseKeep(homeSenseMap(),e.key,pick))); }catch(x){}
    if(pick==='agent'){ homeTaskSend(e.said,true,'agent'); return; }
    const inp=$('homeInput'), was=inp.value; // what he is typing now stays in the box
    homeQuickSend(e.said,list,'ask'); inp.value=was;
  }
}
