/* Home as one conversation that Romulus also starts (the way Claude Duet and Instinct work):
   - One thread, no topics. Each message goes on the Agent task it answers, or starts a new one (homeRoute). The
     task the thread last talked about takes the next message when it reads like a reply ("make it vegetarian",
     "the second one", "yes"), while that task waits on him or was talked about in the last few hours. A new ask
     ("find a cheap flight to Denver") or a to-do of his own starts something new.
   - Romulus speaks first (homeNudges): when an Agent task finishes or needs him and that would be lost further up
     the thread, the task comes back at the bottom with its answer. A task that has waited on him for a day comes
     back once with "Still waiting on you". Only answers from after this was first run, and from the last 3 days.
   - Each morning (from 5 am), the first time Home is drawn, a short brief from his own lists: what is due today,
     what is late, what needs him, what the Agent is on, what it finished overnight (homeBrief), one task a line,
     each a link that opens it. No AI reads it.
   These are thread messages like any other, so they reach his other devices on the next sync (home-sync.js). A
   message has a fixed time (an answer's own time), so two devices make the same one and the join keeps one.
   Loads after home.js and uses its words (HOME_LEAD, homeOwn...); a test loads it in Node. No DOM here. */
'use strict';

const homeFl=typeof homeOwn==='function'
  ?{HOME_LEAD:HOME_LEAD,HOME_AGENT_START:HOME_AGENT_START,homeOwn:homeOwn,homeWho:homeWho,homeLastAt:homeLastAt,homeMine:homeMine}
  :require('./home.js');

/* ── which task a message goes on ── */
const HOME_ROUTE_MS=6*60*60*1000; // a task talked about this recently still takes a reply
// words that point back at what was said ("that one", "instead", "the second")
const HOME_BACKREF=/\b(?:it|its|it's|that|this|them|those|these|they|one|ones|instead|also|too|again|same|above|first|second|third|last|other|either|both|cheaper|closer|earlier|later)\b/i;
// how a reply starts
const HOME_REPLYISH=/^(?:yes|yeah|yep|yup|no|nope|nah|ok(?:ay)?|sure|sounds good|go ahead|do it|perfect|great|thanks|thank you|the|and|but|or|what about|how about|actually|also|instead|not|only|just|make it|make them|change|more|less|fewer|another|try|pick|choose|go with|skip|remove|swap|switch|use|keep|under|over|around|before|after|without|with)\b/i;
// → the task this message goes on, or null for something new
function homeRoute(said,thread,tasks,now){
  const s=String(said||'').trim().replace(homeFl.HOME_LEAD,'');
  if(!s||homeFl.homeOwn(said))return null;
  if(homeFl.homeMine(s).title!==s)return null; // "add milk to my list": his own
  now=now||Date.now();
  // the thread's last word: a task (a quick answer or a brief in between means he has moved on)
  let entry=null;
  for(let i=(thread||[]).length-1;i>=0;i--){ const e=thread[i]; if(!e)continue; if(e.id){ entry=e; } break; }
  if(!entry||entry.closed)return null;
  const t=(tasks||[]).find(function(x){ return x&&x.id===entry.id; });
  if(!t||t.ws!=='agent'||t.done||t.parked||t.status==='suggested')return null;
  if(t.status!=='needs-you'&&now-homeFl.homeLastAt(entry,t)>HOME_ROUTE_MS)return null;
  const back=HOME_BACKREF.test(s), reply=HOME_REPLYISH.test(s);
  if(homeFl.HOME_AGENT_START.test(s)&&!back)return null; // a new ask
  if(/^(?:book|reserve|buy|order)\b/i.test(s)&&!back)return null;
  if(homeFl.homeWho(s)==='me'&&!back&&!reply&&s.split(/\s+/).length>=3)return null; // a to-do of his own ("call mom tomorrow")
  return t;
}

/* ── Romulus speaks first ── */
// a task the app runs on its own in the background (a look at his orders, order-match.js quietLook): never in the
// thread or the brief unless it needs him
// (one that needs him, a sign-in, shows as a card at the top of Home instead: homeSignInLooks)
function homeQuiet(t){ return !!(t&&t.orderLook); }
const HOME_SIGNIN_RE=/\b(sign[\s-]?in|log[\s-]?in|signed out|logged out)\b/i;
// the background looks stopped by a sign-in: waiting on him, or finished saying the page wanted one
function homeSignInLooks(tasks){
  return (tasks||[]).filter(function(t){
    return t&&t.ws==='agent'&&t.orderLook&&!t.done&&(t.status==='needs-you'||(t.status==='done'&&HOME_SIGNIN_RE.test(t.note||'')));
  });
}
const HOME_WAIT_MS=24*60*60*1000; // waiting on him this long: said once more
const HOME_NUDGE_AGE=3*24*60*60*1000; // nothing older than this comes back
function homeLastWord(t){
  const h=Array.isArray(t.history)?t.history:[];
  for(let i=h.length-1;i>=0;i--){ const x=h[i]; if(x&&x.who==='claude'&&x.text&&x.at)return x; }
  return null;
}
// was the thread busy with something else between this task's last message (at or before `at`) and `at`?
function homeBuried(thread,id,at){
  let last=-1;
  thread.forEach(function(e,i){ if(e&&e.id===id&&e.at<=at)last=i; });
  if(last<0)return true; // never in the thread
  for(let i=last+1;i<thread.length;i++){ const e=thread[i]; if(e&&e.at<=at&&e.id!==id)return true; }
  return false;
}
// → the thread with Romulus's new messages in, or null when there are none.
// since: nothing from before this was first run on this device
function homeNudges(thread,tasks,since,now){
  thread=thread||[]; now=now||Date.now();
  const add=[], has=function(at,id){ return thread.some(function(e){ return e&&e.at===at&&e.id===id; }); };
  (tasks||[]).forEach(function(t){
    if(!t||!t.id||t.ws!=='agent'||t.done||(t.status!=='needs-you'&&t.status!=='done')||homeQuiet(t))return;
    const ans=homeLastWord(t);
    if(!ans||!(ans.at>since)||now-ans.at>HOME_NUDGE_AGE+HOME_WAIT_MS)return;
    if(now-ans.at<=HOME_NUDGE_AGE&&!has(ans.at,t.id)&&homeBuried(thread,t.id,ans.at))
      add.push({said:t.title,at:ans.at,id:t.id,from:'task',nudge:t.status==='done'?'done':'needs'});
    const wait=ans.at+HOME_WAIT_MS;
    if(t.status==='needs-you'&&!t.parked&&wait<=now&&!has(wait,t.id)){
      const mine=thread.concat(add).filter(function(e){ return e&&e.id===t.id; });
      const answered=mine.some(function(e){ return e.at>ans.at&&!e.from; }); // he said something on it since
      if(!answered&&homeBuried(thread.concat(add).sort(function(a,b){ return a.at-b.at; }),t.id,wait))
        add.push({said:t.title,at:wait,id:t.id,from:'task',nudge:'wait'});
    }
  });
  return add.length?thread.concat(add).sort(function(a,b){ return a.at-b.at; }):null;
}

/* ── the morning brief: from his own lists, no AI ── */
function homeBriefDay(now){ return (typeof dayKey==='function'?dayKey:require('./util').dayKey)(now); }
// a heading, then one task per line, each a link that opens it (markdown.js reads task:<id>)
function homeBriefGroup(label,list,n){
  const rows=list.slice(0,n).map(function(t){
    const name=String(t.title||'').replace(/(^|\s)#\w+/g,' ').replace(/[\[\]*`_]/g,'').replace(/\s+/g,' ').trim();
    if(!name)return '';
    return '- '+(t.id&&/^[\w-]+$/.test(t.id)?'['+name+'](task:'+t.id+')':name);
  }).filter(Boolean);
  const more=list.length-rows.length;
  if(more>0)rows.push('- and '+more+' more');
  return '**'+label+'**\n'+rows.join('\n');
}
// → the brief's text, or '' when there is nothing to say
function homeBrief(tasks,now){
  now=now||Date.now();
  const today=homeBriefDay(now), d0=new Date(now); d0.setHours(0,0,0,0);
  const night=d0.getTime()-6*60*60*1000; // since 6 pm yesterday
  const open=(tasks||[]).filter(function(t){ return t&&t.title&&!t.done&&t.status!=='suggested'&&t.ws!=='family'; });
  const mine=open.filter(function(t){ return t.ws!=='agent'; });
  const due=mine.filter(function(t){ return t.due===today; });
  const late=mine.filter(function(t){ return t.due&&(t.dueEnd&&t.dueEnd>t.due?t.dueEnd:t.due)<today; }); // a stretch is late after its last day
  const agent=open.filter(function(t){ return t.ws==='agent'&&!homeQuiet(t); });
  const needs=agent.filter(function(t){ return t.status==='needs-you'&&!t.parked; });
  const going=agent.filter(function(t){ return t.status==='working'||t.status==='queued'; });
  const ready=agent.filter(function(t){ const a=homeLastWord(t); return t.status==='done'&&a&&a.at>=night; });
  const lines=[];
  if(due.length)lines.push(homeBriefGroup('Due today',due,6));
  if(late.length)lines.push(homeBriefGroup('Late',late,6));
  if(needs.length)lines.push(homeBriefGroup('Waiting on you',needs,6));
  if(ready.length)lines.push(homeBriefGroup('I finished',ready,4));
  if(going.length)lines.push(homeBriefGroup('I’m on',going,4));
  if(!lines.length)return '';
  const head=[due.length?due.length+(due.length===1?' thing':' things')+' due today':'',needs.length?needs.length+' need'+(needs.length===1?'s':'')+' you':''].filter(Boolean).join(', ');
  const hr=new Date(now).getHours();
  return (hr<12?'Morning.':hr<17?'Afternoon.':'Evening.')+(head?' '+head.charAt(0).toUpperCase()+head.slice(1)+'.':'')+'\n\n'+lines.join('\n\n');
}
const HOME_BRIEF_V=2; // 2: one task per line, each a link
// → the thread with today's brief in, or null when it is there already, too early, or nothing to say.
// Today's brief in the old shape (all on one line) is written again in place.
function homeBriefAdd(thread,tasks,now){
  now=now||Date.now();
  if(new Date(now).getHours()<5)return null;
  const day=homeBriefDay(now);
  const was=(thread||[]).find(function(e){ return e&&e.brief===day; });
  if(was&&was.v>=HOME_BRIEF_V){
    // today's brief keeps up with his lists: a to-do ticked off since it was written leaves it
    // the greeting stays the one it was written with: another device's clock may be in another time zone, and the
    // two would put their own back on every sync
    const hello=/^(?:Morning|Afternoon|Evening)\./, hi=(hello.exec(was.text||'')||['Morning.'])[0];
    const fresh=(homeBrief(tasks,was.at||now)||'Morning. Nothing left on today’s list.').replace(hello,hi);
    if(fresh===was.text)return null;
    return thread.map(function(e){ return e===was?Object.assign({},e,{text:fresh}):e; });
  }
  const text=homeBrief(tasks,now); if(!text)return null;
  if(was)return thread.map(function(e){ return e===was?Object.assign({},e,{text:text,v:HOME_BRIEF_V}):e; });
  return (thread||[]).concat([{said:'',at:now,from:'romulus',brief:day,text:text,v:HOME_BRIEF_V}]);
}
// two devices that each made today's brief before they synced: only the newer shows
function homeBriefDupe(list,e){ return !!e.brief&&list.some(function(x){ return x&&x.brief===e.brief&&x.at>e.at; }); }

if (typeof module !== 'undefined' && module.exports) module.exports = { homeRoute, homeQuiet, homeSignInLooks, homeNudges, homeBrief, homeBriefAdd, homeBriefDupe, homeBuried, HOME_ROUTE_MS, HOME_WAIT_MS };

/* ── on the page: run on every draw of Home (home.js renderHome) ── */
// nothing from before this version first ran here comes back as a message
function homeNudgeSince(){
  let s=0; try{ s=+localStorage.getItem('home.nudge.since.v1')||0; if(!s){ s=Date.now(); localStorage.setItem('home.nudge.since.v1',String(s)); } }catch(e){}
  return s||Date.now();
}
// → true when the thread grew
function homeNudgeRun(){
  if(typeof state==='undefined'||typeof homeThreadLoad!=='function')return false;
  let list=homeThreadLoad(), grew=false;
  if(typeof agentAvailable!=='function'||agentAvailable()){
    const n=homeNudges(list,state.tasks,homeNudgeSince(),Date.now()); if(n){ list=n; grew=true; }
  }
  const b=state.tasks.length?homeBriefAdd(list,state.tasks,Date.now()):null; if(b){ list=b; grew=true; }
  if(grew)homeThreadSave(list);
  return grew;
}
