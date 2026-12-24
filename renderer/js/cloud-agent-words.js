/* What a task says when Romulus cloud can't take it, when a scheduled run didn't happen, and under its answers
   (cloud-agent.js uses these). Words only, nothing of the page, so test/cloud-agent.test.js can load it. */
'use strict';

// why the server said no → what the task says
// noAi: asked from a computer with no AI connected, where "your computer" is this one and can't take it either
function cloudAgWhyText(why,r,noAi){
  const waits=cloudAgWaits(noAi);
  if(why==='limit')return 'You’ve used this month’s '+((r&&r.limit)||'')+' Romulus cloud tasks. '+(noAi?waits:'It waits for your computer, or a paid plan (Settings, Device sync) gives you more.');
  if(why==='spend')return 'Romulus cloud has done as much as your plan covers this month. '+waits;
  if(why==='server'||why==='ip')return 'Romulus cloud is full right now. '+(noAi?waits:'It waits for your computer; try again tomorrow.');
  if(why==='off')return 'Romulus cloud isn’t switched on yet. '+waits;
  if(why==='no_account')return 'Romulus cloud works with lists that sync on the Romulus server. '+waits;
  if(why==='new_account')return 'New accounts get a few Romulus cloud tasks on their first day, and the full allowance from the next. '+(noAi?waits:'It waits for your computer until then.');
  if(why==='busy')return 'Romulus cloud is still on your other tasks. This one starts when one of them finishes.';
  return 'Romulus cloud couldn’t take it. '+waits;
}
// what a task Romulus cloud can't take waits for
function cloudAgWaits(noAi){ return noAi?'Connect an AI of your own to go on: the Agent tab has a free one.':'It waits for your computer.'; }

// why the server didn't run a round, or wouldn't keep the task → what the task says
function cloudSchedWhyText(why,r){
  if(why==='plan')return 'Running a repeating task while all your devices are off comes with a paid plan (Settings, Device sync). It runs when one of your devices is on, as before.';
  if(why==='limit'&&r&&r.limit)return 'Your plan keeps up to '+r.limit+' repeating tasks on Romulus cloud. Switch one off to add this one.';
  if(why==='limit'||why==='spend'||why==='new_account')return 'This month’s Romulus cloud allowance is used up, so this round didn’t run while your devices were off. It starts again by itself in the new month, and runs on your own devices meanwhile.';
  if(why==='off'||why==='no_account')return 'Romulus cloud can’t keep repeating tasks for this account yet. It runs when one of your devices is on, as before.';
  return 'Romulus cloud couldn’t run this round while your devices were off: '+String(why||'no reason given').slice(0,300);
}

// said under every Romulus cloud answer that has links: a web page could have planted one
const CLOUD_AG_LINK_NOTE='Answered by Romulus cloud with web search. Its links come from the web and aren’t checked: look at the address before you sign in or pay anywhere.';

if(typeof module!=='undefined'&&module.exports)module.exports={cloudAgWhyText,cloudAgWaits,cloudSchedWhyText,CLOUD_AG_LINK_NOTE};
