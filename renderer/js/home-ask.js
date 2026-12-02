/* Home's quick answers: a question about his own day ("what is next on my agenda today", "what is due this week")
   is answered at once from what the app already holds, in one straight call to an AI. Not an Agent task: nothing is
   queued or saved, and the AI gets no tools, browser, files or mail, only the question, his open tasks, his calendar
   and the last few turns of the chat.
   - Accurate: every date and time is written out in his own time zone before the AI sees it, each event is
     marked over, going on now or still to come, and the AI is told to use only what is listed.
   - A question this can't answer comes back as {task: true}, and Home makes an Agent task of it as before.
   - A plain question that is not about his things, and small talk, are answered the same way with no lists sent
     (HOME_ASK_PLAIN); one that needs the web or needs doing comes back as {task: true}.
   - Private tasks are left out before anything is sent (keep, handed in: agent/routing.js privateMatch on a
     computer, cloud-agent.js cloudAgPrivateIn on a phone).
   Shared by the computer (main/home-ask.js requires it through agent/home-ask.js) and the phone, which asks with
   its own copy of his AI keys (phone-ai.js, home.js homePhoneAsk). A page script, so no require of its own beyond
   the date helper, and every top-level name starts with homeAsk or HOME_ASK. */
'use strict';

const homeAskDayKey = typeof dayKey === 'function' ? dayKey : require('./util').dayKey;
const homeAskPad = (n) => String(n).padStart(2, '0');

// the rules in short, for Romulus cloud: the question is the task's title and this is its notes
const HOME_ASK_BRIEF = 'This is a quick question about my own day. Answer it only from the lists below, which come straight from my own app ' +
  'right now: do not search the web, and never invent an event, a task, a time or a number. Totals already added up are right: copy them. Times are already in my time zone. ' +
  'Leave out what is marked over. Say what matters first in a sentence or two, then a short numbered list with each name in **bold** ' +
  'and its time. No greeting, no sign-off, no emoji.';

const HOME_ASK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOME_ASK_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOME_ASK_MAX_TASKS = 150, HOME_ASK_MAX_EVENTS = 400;

const HOME_ASK_RULES = 'You are Romulus, the assistant inside the user\'s own to-do and calendar app. He asked you a question on the ' +
  'Home screen, the way he would text a person. Answer it from the lists below. They come straight from his own app ' +
  'right now: his tasks and calendar, and whichever of his notes, kitchen, groceries, health numbers, logged hours, ' +
  'group lists or inbox the question is about.\n' +
  '- Use only what is listed. Never invent an event, a task, a time, a number or a detail. If the lists do not say, say so.\n' +
  '- Totals that are already added up are right: copy them, do not add them up again.\n' +
  '- Times below are already in his time zone. Copy them as written. Work out "today", "tomorrow" and weekdays from ' +
  'the line that says what time it is now.\n' +
  '- "What is next" means from now on: leave out what is marked over, and say what is going on now and when it ends.\n' +
  '- Say what matters first, in a sentence or two, then a short numbered list when there are several things. ' +
  'Put the name of each thing in **bold**, with its time or due time after it. Group things that belong together ' +
  '(two assignments for one class).\n' +
  '- When an Agent task says why it is stuck or what it needs from him, say so in a few words.\n' +
  '- When he asks what he can make or cook, suggest two to four real meals built from what is in his pantry, ' +
  'whether or not they are among his saved recipes (put a saved one first when it fits). Take salt, pepper, oil and water ' +
  'as on hand. Under each, name the pantry items it uses and anything small he would still need. Do not answer that he cannot.\n' +
  '- A side note that is not part of the answer (things still open from before) goes last, as its own short paragraph.\n' +
  '- No greeting, no sign-off, no offer of more help, no emoji.\n' +
  '- If nothing in the lists can answer the question (it needs the web, a file, or something done for him), answer ' +
  'with the single word TASK and nothing else.';

/* a message that is not about his own things at all (homeLight in home.js): a plain question he could ask anyone
   ("how many ounces in a cup", "explain compound interest") or small talk ("thanks"). No lists are sent with it. */
const HOME_ASK_PLAIN = 'You are Romulus, the assistant inside the user\'s own to-do and calendar app. He sent you a message on the ' +
  'Home screen, the way he would text a person. You have no tools here: no web, no files, none of his lists.\n' +
  '- A question you can answer well from what you know (a fact, a meaning, a conversion, a sum, how something works, ' +
  'how to do something, advice): answer it, short and straight. A sentence or two when that is enough, a short list when it helps.\n' +
  '- Small talk (a hello, a thanks, an okay): a few friendly words back, no more.\n' +
  '- No greeting before an answer, no sign-off, no offer of more help, no emoji.\n' +
  '- Answer with the single word TASK and nothing else when it needs anything you do not have: something that changes ' +
  '(news, prices, weather, opening hours, scores, what is in stock, anything recent), a web page, a file, his email, ' +
  'his own tasks or calendar, or something done for him (find, book, buy, write and send, remind).\n' +
  '- A fact you do not know exactly (how many of something, how tall, how old, a detail of a building, place or person): ' +
  'do not answer TASK. Give your best answer or estimate at once, say plainly that it is an estimate and what it is based on, in a sentence or two.';

const homeAskClock = (d) => { const h = d.getHours(); return (h % 12 || 12) + ':' + homeAskPad(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); };
const homeAskDayName = (d) => HOME_ASK_DAYS[d.getDay()] + ', ' + HOME_ASK_MONTHS[d.getMonth()] + ' ' + d.getDate();
const homeAskLine = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// a task's due date ('YYYY-MM-DD', 'HH:MM') as words: "Monday, Nov 30 at 11:59 PM (today)"
function homeAskDueWords(due, dueTime, now) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(due || '')); if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(dueTime || ''));
  if (t) d.setHours(+t[1], +t[2]);
  const days = Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const rel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : days < 0 ? -days + ' days ago, overdue' : 'in ' + days + ' days';
  return homeAskDayName(d) + (t ? ' at ' + homeAskClock(d) : '') + ' (' + rel + ')';
}

/* his calendar, a heading for each day: yesterday through the days ahead. events: [{start, end, title, where, details, invitedBy}] */
function homeAskEventLines(events, now) {
  const today = homeAskDayKey(now), out = [], seen = {};
  (events || []).slice().sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, HOME_ASK_MAX_EVENTS).forEach((e) => {
    const s = new Date(e.start), en = e.end ? new Date(e.end) : null;
    if (isNaN(s)) return;
    const key = homeAskDayKey(s);
    if (!seen[key]) { seen[key] = 1; out.push('', homeAskDayName(s) + (key === today ? ' (today)' : '') + ':'); }
    const allDay = en && s.getHours() === 0 && s.getMinutes() === 0 && (en - s) % 86400000 === 0 && en > s;
    const state = allDay ? '' : en && en <= now ? ' [over]' : s <= now && en && en > now ? ' [going on now]' : '';
    out.push('- ' + (allDay ? 'all day' : homeAskClock(s) + (en ? ' to ' + homeAskClock(en) : '')) + ': ' + homeAskLine(e.title, 150) + state +
      (e.where ? ' (at ' + homeAskLine(e.where, 100) + ')' : '') + (e.invitedBy ? ' (invited by ' + homeAskLine(e.invitedBy, 80) + ')' : '') +
      (e.details ? ' — ' + homeAskLine(e.details, 200) : ''));
  });
  return out.join('\n').trim();
}

/* his tasks as lines. tasks: [{title, due, dueTime, ws, tag, status, note, parked, done, created, recur}] */
function homeAskTaskLines(tasks, now) {
  const today = homeAskDayKey(now), yesterday = homeAskDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const one = (t) => {
    const agent = t.ws === 'agent', made = t.created ? homeAskDayKey(new Date(t.created)) : '';
    const st = !agent ? '' : t.status === 'needs-you' ? (t.parked ? 'set aside' : 'needs him') : t.status === 'working' ? 'working on it now'
      : t.status === 'done' ? 'finished, not ticked off' : 'waiting to start';
    return '- ' + homeAskLine(t.title, 200) + (t.due ? ' | due ' + homeAskDueWords(t.due, t.dueTime, now) : ' | no date') +
      (agent ? ' | given to the Agent: ' + st : t.ws === 'school' ? ' | school' : t.ws === 'work' ? ' | work' : '') +
      (t.tag ? ' | tag ' + homeAskLine(t.tag, 30) : '') + (t.recur ? ' | repeats' : '') +
      (made === today ? ' | added today' : made === yesterday ? ' | added yesterday' : '') +
      (agent && t.note ? ' | the Agent says: ' + homeAskLine(t.note, 240) : '');
  };
  const open = (tasks || []).filter((t) => t && t.title && !t.done), done = (tasks || []).filter((t) => t && t.title && t.done);
  const key = (t) => (t.due || '9999-99-99') + ' ' + (t.dueTime || '99:99');
  open.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { open: open.slice(0, HOME_ASK_MAX_TASKS).map(one).join('\n'), done: done.slice(0, 20).map((t) => '- ' + homeAskLine(t.title, 200)).join('\n'), more: Math.max(0, open.length - HOME_ASK_MAX_TASKS) };
}

/* how many days of calendar the question needs: a week, or as far as its words reach ("next week", "in December":
   to the end of December). said: his words, or several (the chat so far). Never more than three months. */
const HOME_ASK_MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function homeAskDaysAhead(said, now) {
  now = now || new Date();
  const text = (Array.isArray(said) ? said : [said]).map((s) => String(s || '')).join('\n').toLowerCase();
  const y = now.getFullYear(), m = now.getMonth(), today = new Date(y, m, now.getDate());
  const until = (year, month) => Math.round((new Date(year, month + 1, 0) - today) / 86400000); // to that month's last day
  let days = 7;
  if (/\bnext week\b/.test(text)) days = Math.max(days, 14);
  if (/\b(?:this|the) month\b/.test(text)) days = Math.max(days, until(y, m));
  if (/\bnext month\b/.test(text)) days = Math.max(days, until(y, m + 1));
  HOME_ASK_MONTH_NAMES.forEach((name, i) => {
    // "may I skip class" is not the month; a name run into the word before it ("indecember") still counts
    if (!(name === 'may' ? /\bin may\b/ : new RegExp(name + '\\b')).test(text)) return;
    days = Math.max(days, until(i >= m ? y : y + 1, i));
  });
  return Math.min(days, 92);
}

/* tasks that may go to a cloud AI: keep(t) false leaves one out → {tasks, held} */
function homeAskSendable(tasks, keep) {
  const all = (Array.isArray(tasks) ? tasks : []).filter((t) => t && typeof t === 'object');
  const ok = all.filter((t) => !t.financeSeen && (!keep || keep(t)));
  return { tasks: ok, held: all.length - ok.length };
}

/* {question, now: Date, timeZone, tasks, events: array | null (no calendar connected), history: [{q, a}], held,
   ahead: how many days on the calendar was read for (homeAskDaysAhead), so the AI knows where it stops,
   brief: for Romulus cloud, where it rides as a task's notes (homeAskNotes): short rules, no question,
   sections: [{title, text}] the other sources the question is about (home-sources.js)} → the text sent */
function homeAskPrompt({ question, now, timeZone, tasks, events, history, held, ahead, brief, sections, plain }) {
  now = now || new Date();
  const last = ahead > 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead) : null;
  const t = homeAskTaskLines(tasks, now);
  const turns = (Array.isArray(history) ? history : []).slice(-4)
    .map((h) => 'He asked: ' + homeAskLine(h.q, 500) + '\nYou answered: ' + String(h.a || '').slice(0, 1500));
  // plain: the time and the chat so far, none of his lists (for Romulus cloud the rules are the server's own)
  if (plain) return ((brief ? '' : HOME_ASK_PLAIN + '\n\n') +
    '## Now\nIt is ' + homeAskDayName(now) + ', ' + now.getFullYear() + ', ' + homeAskClock(now) + (timeZone ? ' (' + timeZone + ')' : '') + '.' +
    (turns.length ? '\n\n## Earlier in this chat\n' + turns.join('\n\n') : '') +
    (brief ? '' : '\n\n## His message\n' + homeAskLine(question, 2000)));
  return (brief ? HOME_ASK_BRIEF : HOME_ASK_RULES) +
    '\n\n## Now\nIt is ' + homeAskDayName(now) + ', ' + now.getFullYear() + ', ' + homeAskClock(now) + (timeZone ? ' (' + timeZone + ')' : '') + '.\n' +
    homeAskDayHints([question].concat((Array.isArray(history) ? history : []).map((h) => h && h.q)), now) +
    '\n\n## His calendar' + (last ? ' (yesterday through ' + homeAskDayName(last) + ')' : '') + '\n' +
    (events ? homeAskEventLines(events, now) || (last ? 'Nothing on it in those days.' : 'Nothing on it from yesterday through the next week.') : 'No calendar is connected, so you only know his tasks. Say so if he asks about his calendar.') +
    '\n\n## His open tasks (soonest first)\n' + (t.open || 'None.') + (t.more ? '\n(and ' + t.more + ' more with later dates)' : '') +
    (held ? '\n(' + held + ' private ' + (held === 1 ? 'task is' : 'tasks are') + ' not shown to you. If it matters, tell him some private ones are left out.)' : '') +
    (t.done ? '\n\n## Ticked off today\n' + t.done : '') +
    (Array.isArray(sections) ? sections : []).filter((s) => s && s.title && s.text).map((s) => '\n\n## ' + s.title + '\n' + s.text).join('') +
    (turns.length ? '\n\n## Earlier in this chat\n' + turns.join('\n\n') : '') +
    (brief ? '' : '\n\n## His question\n' + homeAskLine(question, 2000));
}

/* the same, as the notes of a Romulus cloud task whose title is the question: the server keeps 4,000 characters of
   notes, so the latest-dated tasks are left off until it fits (they are the ones a question about his day needs least) */
const HOME_ASK_NOTES_MAX = 3900;
const HOME_ASK_NOTES_QUICK = 12000; // what supabase/functions/home-ask takes
function homeAskNotes(q, max) {
  max = max || HOME_ASK_NOTES_MAX;
  let tasks = (q.tasks || []).slice().sort((a, b) => ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : 0));
  let text = homeAskPrompt(Object.assign({}, q, { tasks, brief: true }));
  while (text.length > max && tasks.length) {
    tasks = tasks.slice(0, Math.max(0, tasks.length - Math.max(1, Math.ceil(tasks.length / 8))));
    text = homeAskPrompt(Object.assign({}, q, { tasks, brief: true }));
  }
  return text.slice(0, max);
}

/* the days his words name, worked out by the app so the AI does not have to: "tomorrow", "the weekend", and each
   weekday he said (the next one coming; today when it is that day) */
function homeAskDayHints(said, now) {
  const text = (Array.isArray(said) ? said : [said]).map((s) => String(s || '')).join('\n').toLowerCase();
  const at = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const out = ['Tomorrow is ' + homeAskDayName(at(1)) + '. Yesterday was ' + homeAskDayName(at(-1)) + '.'];
  HOME_ASK_DAYS.forEach((name, i) => {
    if (!new RegExp('\\b' + name.toLowerCase() + 's?\\b').test(text)) return;
    const n = (i - now.getDay() + 7) % 7;
    out.push(n === 0 ? 'Today is a ' + name + '; the next one after it is ' + homeAskDayName(at(7)) + '.' : 'The coming ' + name + ' is ' + homeAskDayName(at(n)) + '.');
  });
  if (/\bweekend\b/.test(text)) {
    const sat = (6 - now.getDay() + 7) % 7;
    out.push('The weekend is ' + homeAskDayName(at(sat)) + ' and ' + homeAskDayName(at(sat + 1)) + '.');
  }
  return out.join('\n');
}

/* the times in an answer that are nowhere in what the AI was given (the lists, the question, the time it is):
   → ["3:30 PM"]. A check in code, so it costs no time. "4:15" with no AM or PM passes when any 4:15 was given. */
function homeAskCheck(answer, given) {
  const re = /\b(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s?m\b\.?)?/gi;
  const norm = (m, ap) => (+m[1]) + ':' + m[2] + (ap && m[3] ? ' ' + m[3].toUpperCase() + 'M' : '');
  const known = {}, bad = [];
  let m;
  while ((m = re.exec(String(given || '')))) { known[norm(m, true)] = 1; known[norm(m, false)] = 1; }
  re.lastIndex = 0;
  while ((m = re.exec(String(answer || '')))) { const k = norm(m, true); if (!known[k] && bad.indexOf(k) < 0) bad.push(k); }
  return bad;
}

/* the AI's words → {text} to show, or {task: true} when it said this one needs the Agent. given: what it was handed;
   a time in the answer that is not in there is pointed out under the answer */
function homeAskAnswer(text, given) {
  const s = String(text || '').trim();
  if (!s || /^["'`*\s]*TASK["'`*.\s]*$/i.test(s)) return { task: true };
  const bad = given ? homeAskCheck(s, given) : [];
  return bad.length ? { text: s + '\n\nCheck this: ' + bad.join(', ') + (bad.length === 1 ? ' is not a time' : ' are not times') + ' in your calendar or lists.', unsure: bad } : { text: s };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { prompt: homeAskPrompt, answer: homeAskAnswer, sendable: homeAskSendable, eventLines: homeAskEventLines,
    taskLines: homeAskTaskLines, dueWords: homeAskDueWords, daysAhead: homeAskDaysAhead, dayHints: homeAskDayHints, check: homeAskCheck, notes: homeAskNotes, RULES: HOME_ASK_RULES, PLAIN: HOME_ASK_PLAIN, NOTES_MAX: HOME_ASK_NOTES_MAX, NOTES_QUICK: HOME_ASK_NOTES_QUICK };
}
