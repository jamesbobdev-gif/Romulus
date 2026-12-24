/* Calendar events the Agent adds. Its answer's `events` ([{title, date, time, minutes, where, details}]) go onto
   his calendar: the one tasks go onto (Settings → Calendars), else the first main calendar the app can write to.
   Only his own calendar, never guests, so nothing is sent to anyone. A run that read his mail adds none (agent/runner.js):
   an email's words could ask for one. No Electron here, so it can be tested on its own. */
const { pad2: pad, dayKey } = require('./util');

const MAX_EVENTS = 5;
const line = (x, max) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, max);
const realDay = (s) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d; };

// the answer's events → the ones that make sense, or undefined
function cleanEvents(list) {
  const out = (Array.isArray(list) ? list : list ? [list] : []).slice(0, 20).map((e) => {
    if (!e || typeof e !== 'object') return null;
    const title = line(e.title || e.summary, 120);
    const date = line(e.date || e.day, 10);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !realDay(date)) return null;
    let time = line(e.time || e.start, 5);
    const tm = time.match(/^(\d{1,2}):(\d{2})$/);
    time = tm && +tm[1] < 24 && +tm[2] < 60 ? pad(+tm[1]) + ':' + tm[2] : null;
    const mins = Math.round(Number(e.minutes));
    return { title, date, time, minutes: time ? (mins >= 5 && mins <= 24 * 60 ? mins : 60) : null,
      where: line(e.where || e.location, 200) || null, details: String(e.details || e.notes || '').replace(/\r\n/g, '\n').trim().slice(0, 2000) || null };
  }).filter(Boolean).slice(0, MAX_EVENTS);
  return out.length ? out : undefined;
}

const localIso = (dt) => dayKey(dt) + 'T' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()) + ':00';
// one cleaned event → what agent/calendars.js putEvent takes (the same shape as a task's, main/gcal-sync.js eventFor)
function toEvent(e, tz) {
  const [y, m, d] = e.date.split('-').map(Number);
  const description = [e.where ? 'Where: ' + e.where : '', e.details || ''].filter(Boolean).join('\n\n') || undefined;
  if (!e.time) return { summary: e.title, allDay: true, date: e.date, endDate: dayKey(new Date(y, m - 1, d + 1)), description };
  const [h, mi] = e.time.split(':').map(Number);
  return { summary: e.title, allDay: false, start: localIso(new Date(y, m - 1, d, h, mi)), end: localIso(new Date(y, m - 1, d, h, mi + e.minutes)), tz, description };
}

// "Tue, Dec 8, 3:00 PM" / "Tue, Dec 8"
function whenText(e) {
  const [y, m, d] = e.date.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  if (!e.time) return day;
  const [h, mi] = e.time.split(':').map(Number);
  return day + ', ' + ((h % 12) || 12) + ':' + pad(mi) + (h < 12 ? ' AM' : ' PM');
}

// puts each on his calendar → [{title, when, ok, why}]; cal = agent/calendars.js
async function addEvents(cal, events, tz = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const target = await cal.agentTarget().catch(() => null);
  const out = [];
  for (const e of events || []) {
    const r = { title: e.title, when: whenText(e), ok: false, why: null };
    if (!target) r.why = 'no calendar connected that the app can add to (Settings → Calendars)';
    else {
      try { r.ok = !!(await cal.putEvent(target, null, toEvent(e, tz))); if (!r.ok) r.why = 'the calendar gave no event back'; }
      catch (err) { r.why = line(err && err.message, 120) || 'the calendar refused it'; }
    }
    out.push(r);
  }
  return out;
}

// the task's note with what happened, in his words
function noteWith(note, results) {
  const ok = results.filter((r) => r.ok), bad = results.filter((r) => !r.ok);
  const parts = [];
  if (ok.length) parts.push('Added to your calendar: ' + ok.map((r) => r.title + ' (' + r.when + ')').join('; ') + '.');
  if (bad.length) parts.push('Couldn\'t add to your calendar: ' + bad.map((r) => r.title + ' (' + r.when + '): ' + r.why).join('; ') + '.');
  return [String(note || '').trim(), parts.join(' ')].filter(Boolean).join('\n\n');
}

// "added it to your calendar" with no `events` in the answer: nothing went on it
const ADDED_RE = /\b(added|put|placed|scheduled|created|booked)\b[^.\n]{0,60}\b(on|to|in)\s+(your|his)\s+(google\s+|outlook\s+)?calendar\b/i;
function saidAddedButDidnt(u) {
  return !!u && !cleanEvents(u.events) && ADDED_RE.test(String(u.note || ''));
}
const NOT_ADDED = 'Nothing was added to your calendar: the answer said it was, but it didn\'t send the event. Reply "try again" to have it added.';

// a run that read his mail: its events could be an email's doing, so none go on
const MAIL_HELD = 'Nothing was added to your calendar: this run read your email, and events from it aren\'t added on their own. ' +
  'Make a new task with the event\'s name, day and time (for example "put dentist on my calendar Tuesday 3pm") and it will be added.';

module.exports = { cleanEvents, toEvent, whenText, addEvents, noteWith, saidAddedButDidnt, NOT_ADDED, MAIL_HELD };
