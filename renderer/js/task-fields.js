/* Task fields the start-up loader does not know are kept, not erased.
   init.js rebuilds every saved task field by field. A field it had never heard of was dropped at each start:
   one a newer version of the app added on another device (which this device then synced back without it), or
   one the code sets but nobody listed in the loader (a draft waiting on his yes, histFrom). Now the loader's
   own fields are named here, and anything else on a saved task is carried over as it is.
   A field the loader handles stays the loader's business, also when it decides to leave it out (stuck on a task
   that is no longer waiting, routeAsk): add a new one to TASK_FIELDS_HANDLED when init.js starts reading it
   (test/task-fields.test.js fails until it is).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

const TASK_FIELDS_HANDLED=('ask askSeen buyEmail calRef cards cart cartAt cartCheck cartLooks cartOff cartPick claimedAt claimedBy cloud cloudRun '+
  'created done doneAt due dueTime fromCal fromWs goalDone goalId goalPlan goalStarted goalStep goalWait googleEventId history id images kind lane '+
  'lastOrder list lookAt nextRun note notes options orderLook orders page parked pin recur recurNext repeat repeatDue reply replyImages routeAsk '+
  'routedLane runFrom seats shot showtimes site status stuck subs suggest tag taskType theaters title trigger triggered updatedAt useInbox waitUntil ws').split(' ');

// out = the task as the loader rebuilt it, saved = the task as it was saved → out, with the fields it doesn't handle
function carryTaskFields(out,saved){
  if(!out||!saved||typeof saved!=='object')return out;
  Object.keys(saved).forEach(function(k){
    if(TASK_FIELDS_HANDLED.indexOf(k)!==-1||k==='__proto__'||k==='constructor'||k==='prototype')return;
    if(saved[k]===undefined||typeof saved[k]==='function'||Object.prototype.hasOwnProperty.call(out,k))return;
    out[k]=saved[k];
  });
  return out;
}

if(typeof module!=='undefined'&&module.exports)module.exports={TASK_FIELDS_HANDLED,carryTaskFields};
