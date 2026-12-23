/* Home: "stop the daily internship thing", "I no longer want the gym reminder": a message asking to stop something
   that repeats. homeStopWords() spots the ask and keeps the words that name the thing; homeStopFind() picks the one
   repeating task those words fit (an Agent task's repeat or his own task's recur). Home (home.js homeSend) asks him
   first, then turns the repeat off, the same as tapping the task's repeat chip. The task stays in his list. A message
   that names nothing repeating goes on as before. */

const HOME_STOP_ASK = /^(?:(?:hey|ok|okay|so|just|please|pls|romulus|can you|could you|would you|will you|i want you to)[\s,]+)*(?:stop|quit|cancel|pause|turn off|switch off|shut off|get rid of|no more|enough with|unsubscribe(?: me)? from|(?:i )?(?:no longer|don'?t|do not) (?:want|need)|i'?m (?:done|tired) (?:with|of))\b/i;
// words that say "stop" or "repeat" but not which thing
const HOME_STOP_SKIP = new Set(('a an the this that these those it its my me i i\'m im you your u we our for of to on in at with from about ' +
  'and or but so just please pls can could would will romulus hey ok okay anymore any more longer no not don\'t dont do want need ' +
  'stop quit cancel pause turn switch shut off get rid enough unsubscribe done tired thing things stuff one ones ' +
  'going go goes keep keeps keeping showing show shows sending send sends doing coming come comes popping pop up ' +
  'daily day days every everyday each morning mornings night nights week weekly weekdays weekday month monthly ' +
  'repeat repeats repeating recurring reminder reminders notification notifications alert alerts task tasks job ' +
  'agent all that\'s thats there').split(' '));

function homeStopStem(w){
  w = String(w || '').toLowerCase().replace(/[’']/g, '\'').replace(/'s$/, '');
  if (w.length > 5 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (w.length > 5 && /ing$/.test(w)) return w.slice(0, -3);
  if (w.length > 4 && /(?:ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
  return w;
}
function homeStopSplit(s){ return String(s || '').toLowerCase().replace(/[’]/g, '\'').split(/[^a-z0-9']+/).filter(Boolean); }

// → the words naming the thing he wants stopped, or null when the message isn't asking to stop something
function homeStopWords(text){
  const s = String(text || '').trim();
  if (!s || s.length > 160 || !HOME_STOP_ASK.test(s)) return null; // the ask comes first: "stop the...", "I no longer want..."
  if (/\?\s*$/.test(s) && !/^(?:can|could|will|would) you\b/i.test(s)) return null; // "why does it stop?" is a question
  const words = homeStopSplit(s).filter(function(w){ return !HOME_STOP_SKIP.has(w) && w.length > 1; }).map(homeStopStem);
  return words.length ? words : null;
}
function homeStopRepeats(t){
  if (!t || t.done) return '';
  if (t.ws === 'agent' && t.repeat && t.repeat.every) return t.repeat.every;
  if (t.ws !== 'agent' && t.recur && t.recur.every) return t.recur.every;
  return '';
}
function homeStopSame(a, b){ return a === b || (a.length >= 4 && b.length >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)); }
// → {task, every} for the one repeating task the message names, or null (nothing fits, or two fit equally)
function homeStopFind(text, tasks){
  const words = homeStopWords(text);
  if (!words) return null;
  const daily = /\b(?:daily|every ?day|each day|every morning|every night)\b/i.test(text);
  const weekly = /\b(?:weekly|every week)\b/i.test(text);
  let best = null, tie = false;
  (tasks || []).forEach(function(t){
    const every = homeStopRepeats(t);
    if (!every) return;
    const title = homeStopSplit(t.title).map(homeStopStem);
    let hit = 0;
    words.forEach(function(w){ if (title.some(function(x){ return homeStopSame(w, x); })) hit++; });
    if (!hit) return;
    let score = hit / words.length;
    if ((daily && every === 'day') || (weekly && every === 'week')) score += 0.25;
    if (!best || score > best.score) { best = { task: t, every: every, score: score }; tie = false; }
    else if (score === best.score) tie = true;
  });
  return best && !tie ? { task: best.task, every: best.every } : null;
}
// turn the repeat off, the way the repeat chip does (task-row.js)
function homeStopApply(t){
  if (!t) return;
  if (t.ws === 'agent') { t.repeat = null; t.nextRun = null; t.repeatDue = false; }
  else t.recur = null;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { homeStopWords, homeStopFind, homeStopApply, homeStopStem };

if (typeof document !== 'undefined') {
  // he asked to stop a repeat: ask first (a wrong match must not end the wrong thing), then answer in the chat
  window.homeStopSend = function(said, thread, hit){
    const inp = $('homeInput'), t = hit.task;
    const how = hit.every === 'day' ? 'every day' : hit.every === 'weekday' ? 'on weekdays' : hit.every === 'week' ? 'every week' : hit.every === 'month' ? 'every month' : 'again';
    const yes = confirm('Stop repeating “' + t.title + '”?\n\nIt stays in your list; it just won’t come back ' + how + '.');
    if (yes) { homeStopApply(t); touch(); }
    const entry = { said: said, at: Date.now(), quick: true, plain: 'ask', ansAt: Date.now(),
      text: yes ? 'Stopped. “' + t.title + '” won’t come back ' + how + '. It’s still in your list.' : 'OK, I left it as it is.' };
    thread.push(entry); homeThreadSave(thread);
    inp.value = ''; homeWelcomed(); buzz('send'); renderHome(); homeToEnd(); inp.focus();
    return entry;
  };
}
