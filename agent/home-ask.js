/* Home's quick answers (main/home-ask.js): a question about his own day ("what is next on my agenda today",
   "what is due this week") is answered at once from what the app already holds, in one straight call to an AI.
   Not an Agent task: nothing is queued or saved, and the AI gets no tools, browser, files or mail, only the
   question, his open tasks, his calendar and the last few turns of the chat.
   - Accurate: every date and time is written out in his own time zone before the AI sees it, each event is
     marked over, going on now or still to come, and the AI is told to use only what is listed.
   - A question this can't answer comes back as {task: true}, and Home makes an Agent task of it as before.
   - Private tasks are left out before anything is sent (keep, handed in: agent/routing.js privateMatch).
   No Electron here, so it can be tested on its own. */
const { pad2, dayKey } = require('./util');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_TASKS = 150, MAX_EVENTS = 120;

const RULES = 'You are Romulus, the assistant inside the user\'s own to-do and calendar app. He asked you a question on the ' +
  'Home screen, the way he would text a person. Answer it from the lists below, which are his real tasks and calendar ' +
  'right now.\n' +
  '- Use only what is listed. Never invent an event, a task, a time or a detail. If the lists do not say, say so.\n' +
  '- Times below are already in his time zone. Copy them as written. Work out "today", "tomorrow" and weekdays from ' +
  'the line that says what time it is now.\n' +
  '- "What is next" means from now on: leave out what is marked over, and say what is going on now and when it ends.\n' +
  '- Say what matters first, in a sentence or two, then a short numbered list when there are several things. ' +
  'Put the name of each thing in **bold**, with its time or due time after it. Group things that belong together ' +
  '(two assignments for one class).\n' +
  '- When an Agent task says why it is stuck or what it needs from him, say so in a few words.\n' +
  '- A side note that is not part of the answer (things still open from before) goes last, as its own short paragraph.\n' +
  '- No greeting, no sign-off, no offer of more help, no emoji.\n' +
  '- If the question is not about his tasks, calendar or time (it needs the web, a file, his email, or something done ' +
  'for him), answer with the single word TASK and nothing else.';

const clock = (d) => { const h = d.getHours(); return (h % 12 || 12) + ':' + pad2(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM'); };
const dayName = (d) => DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
const line = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// a task's due date ('YYYY-MM-DD', 'HH:MM') as words: "Monday, Nov 30 at 11:59 PM (today)"
function dueWords(due, dueTime, now) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(due || '')); if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(dueTime || ''));
  if (t) d.setHours(+t[1], +t[2]);
  const days = Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const rel = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : days < 0 ? -days + ' days ago, overdue' : 'in ' + days + ' days';
  return dayName(d) + (t ? ' at ' + clock(d) : '') + ' (' + rel + ')';
}

/* his calendar, a heading for each day: yesterday through the days ahead. events: [{start, end, title, where, details, invitedBy}] */
function eventLines(events, now) {
  const today = dayKey(now), out = [], seen = {};
  (events || []).slice().sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, MAX_EVENTS).forEach((e) => {
    const s = new Date(e.start), en = e.end ? new Date(e.end) : null;
    if (isNaN(s)) return;
    const key = dayKey(s);
    if (!seen[key]) { seen[key] = 1; out.push('', dayName(s) + (key === today ? ' (today)' : '') + ':'); }
    const allDay = en && s.getHours() === 0 && s.getMinutes() === 0 && (en - s) % 86400000 === 0 && en > s;
    const state = allDay ? '' : en && en <= now ? ' [over]' : s <= now && en && en > now ? ' [going on now]' : '';
    out.push('- ' + (allDay ? 'all day' : clock(s) + (en ? ' to ' + clock(en) : '')) + ': ' + line(e.title, 150) + state +
      (e.where ? ' (at ' + line(e.where, 100) + ')' : '') + (e.invitedBy ? ' (invited by ' + line(e.invitedBy, 80) + ')' : '') +
      (e.details ? ' — ' + line(e.details, 200) : ''));
  });
  return out.join('\n').trim();
}

/* his tasks as lines. tasks: [{title, due, dueTime, ws, tag, status, note, parked, done, created, recur}] */
function taskLines(tasks, now) {
  const today = dayKey(now), yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const one = (t) => {
    const agent = t.ws === 'agent', made = t.created ? dayKey(new Date(t.created)) : '';
    const st = !agent ? '' : t.status === 'needs-you' ? (t.parked ? 'set aside' : 'needs him') : t.status === 'working' ? 'working on it now'
      : t.status === 'done' ? 'finished, not ticked off' : 'waiting to start';
    return '- ' + line(t.title, 200) + (t.due ? ' | due ' + dueWords(t.due, t.dueTime, now) : ' | no date') +
      (agent ? ' | given to the Agent: ' + st : t.ws === 'school' ? ' | school' : t.ws === 'work' ? ' | work' : '') +
      (t.tag ? ' | tag ' + line(t.tag, 30) : '') + (t.recur ? ' | repeats' : '') +
      (made === today ? ' | added today' : made === yesterday ? ' | added yesterday' : '') +
      (agent && t.note ? ' | the Agent says: ' + line(t.note, 240) : '');
  };
  const open = (tasks || []).filter((t) => t && t.title && !t.done), done = (tasks || []).filter((t) => t && t.title && t.done);
  const key = (t) => (t.due || '9999-99-99') + ' ' + (t.dueTime || '99:99');
  open.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { open: open.slice(0, MAX_TASKS).map(one).join('\n'), done: done.slice(0, 20).map((t) => '- ' + line(t.title, 200)).join('\n'), more: Math.max(0, open.length - MAX_TASKS) };
}

/* tasks that may go to a cloud AI: keep(t) false leaves one out → {tasks, held} */
function sendable(tasks, keep) {
  const all = (Array.isArray(tasks) ? tasks : []).filter((t) => t && typeof t === 'object');
  const ok = all.filter((t) => !t.financeSeen && (!keep || keep(t)));
  return { tasks: ok, held: all.length - ok.length };
}

/* {question, now: Date, timeZone, tasks, events: array | null (no calendar connected), history: [{q, a}], held} → the text sent */
function prompt({ question, now, timeZone, tasks, events, history, held }) {
  now = now || new Date();
  const t = taskLines(tasks, now);
  const turns = (Array.isArray(history) ? history : []).slice(-4)
    .map((h) => 'He asked: ' + line(h.q, 500) + '\nYou answered: ' + String(h.a || '').slice(0, 1500));
  return RULES +
    '\n\n## Now\nIt is ' + dayName(now) + ', ' + now.getFullYear() + ', ' + clock(now) + (timeZone ? ' (' + timeZone + ')' : '') + '.' +
    '\n\n## His calendar\n' + (events ? eventLines(events, now) || 'Nothing on it from yesterday through the next week.' : 'No calendar is connected, so you only know his tasks. Say so if he asks about his calendar.') +
    '\n\n## His open tasks (soonest first)\n' + (t.open || 'None.') + (t.more ? '\n(and ' + t.more + ' more with later dates)' : '') +
    (held ? '\n(' + held + ' private ' + (held === 1 ? 'task is' : 'tasks are') + ' not shown to you. If it matters, tell him some private ones are left out.)' : '') +
    (t.done ? '\n\n## Ticked off today\n' + t.done : '') +
    (turns.length ? '\n\n## Earlier in this chat\n' + turns.join('\n\n') : '') +
    '\n\n## His question\n' + line(question, 2000);
}

/* the AI's words → {text} to show, or {task: true} when it said this one needs the Agent */
function answer(text) {
  const s = String(text || '').trim();
  if (!s || /^["'`*\s]*TASK["'`*.\s]*$/i.test(s)) return { task: true };
  return { text: s };
}

module.exports = { prompt, answer, sendable, eventLines, taskLines, dueWords, RULES };
