/* Instant calendar answers on Home: "what's on my calendar tomorrow", "what's next", "am I free at 3 on Friday",
   "when am I free today", "when is my dentist appointment", "how many meetings this week". Worked out here from the
   events the Calendar tab already holds (cal-data.js) and his tasks, with no AI asked, so the answer is there the
   moment he sends it. A question this can't be sure of comes back null, and Home asks an AI as before (home-ask.js).
   Also reads days and times out of words for the Calendar tab's quick add (calWords).
   One of the page scripts in renderer/js (they share one global scope); test/cal-answer.test.js loads it, so it uses
   no page globals. Every top-level name starts with calA or CAL_A. */
'use strict';

const CAL_A_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const CAL_A_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const CAL_A_DAY_RE = '(sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?';
const CAL_A_MON_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';

const calAPad = (n) => String(n).padStart(2, '0');
const calAKey = (d) => (typeof dayKey === 'function' ? dayKey : require('./util').dayKey)(d);
const calAAt = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const calAMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function calAClock(d) { const h = d.getHours(), m = d.getMinutes(); return (h % 12 || 12) + (m ? ':' + calAPad(m) : '') + ' ' + (h < 12 ? 'AM' : 'PM'); }
// "2 – 3:30 PM", "11 AM – 1 PM"
function calASpan(s, e) {
  if (!e || e <= s) return calAClock(s);
  const a = calAClock(s), b = calAClock(e);
  return (a.slice(-2) === b.slice(-2) && calAKey(s) === calAKey(e) ? a.slice(0, -3) : a) + ' – ' + b;
}
function calADayName(d, now) {
  const diff = Math.round((calAMidnight(d) - calAMidnight(now)) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  const name = CAL_A_DAYS[d.getDay()][0].toUpperCase() + CAL_A_DAYS[d.getDay()].slice(1);
  if (diff > 1 && diff < 7) return name;
  return name + ', ' + CAL_A_MONTHS[d.getMonth()][0].toUpperCase() + CAL_A_MONTHS[d.getMonth()].slice(1, 3) + ' ' + d.getDate();
}
const calACap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/* events from the Calendar tab ({title, start, end, allDay, where}; all-day ones as 'YYYY-MM-DD', end the day after)
   → the same with Date starts and ends, in order */
function calANorm(events) {
  return (Array.isArray(events) ? events : []).map((e) => {
    if (!e || !e.start) return null;
    let s, en;
    if (e.allDay) {
      const p = String(e.start).slice(0, 10).split('-').map(Number); s = new Date(p[0], p[1] - 1, p[2]);
      const q = e.end ? String(e.end).slice(0, 10).split('-').map(Number) : null;
      en = q ? new Date(q[0], q[1] - 1, q[2]) : calAAt(s, 1);
      if (!(en > s)) en = calAAt(s, 1);
    } else { s = new Date(e.start); en = e.end ? new Date(e.end) : new Date(s.getTime() + 3600000); }
    if (isNaN(s) || isNaN(en)) return null;
    return { title: String(e.title || '(no title)').replace(/\s+/g, ' ').trim(), start: s, end: en, allDay: !!e.allDay, where: e.where || '' };
  }).filter(Boolean).sort((a, b) => a.start - b.start || a.end - b.end);
}

/* the days his words name → {from, to (the day after the last), label, part?} or null.
   part: 'morning' | 'afternoon' | 'evening' narrows the hours */
function calASpanOf(text, now) {
  const s = ' ' + String(text || '').toLowerCase().replace(/[’']/g, '\'') + ' ';
  const today = calAMidnight(now);
  const part = /\bmorning\b/.test(s) ? 'morning' : /\bafternoon\b/.test(s) ? 'afternoon' : /\b(?:evening|tonight)\b/.test(s) ? 'evening' : '';
  const day = (d, label) => ({ from: d, to: calAAt(d, 1), label, part });
  let m;
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening)|my day)\b/.test(s)) return day(today, 'today');
  if (/\bday after tomorrow\b/.test(s)) return day(calAAt(today, 2), calADayName(calAAt(today, 2), now)); // before "tomorrow", which it contains
  if (/\bto?m+or+ow\b|\btmrw?\b/.test(s)) return day(calAAt(today, 1), 'tomorrow');
  if (/\byesterday\b/.test(s)) return day(calAAt(today, -1), 'yesterday');
  if ((m = /\b(this|next) weekend\b|\bthe weekend\b|\bweekend\b/.exec(s))) {
    let sat = calAAt(today, (6 - today.getDay() + 7) % 7);
    if (today.getDay() === 0) sat = calAAt(today, -1); // Sunday: this weekend is the one we're in
    if (m[1] === 'next') sat = calAAt(sat, 7);
    const from = sat < today ? today : sat;
    return { from, to: calAAt(sat, 2), label: (m[1] === 'next' ? 'next' : 'this') + ' weekend', part };
  }
  if ((m = /\b(this|next|last) week\b/.exec(s)) || /\b(?:the|rest of the|my) week\b/.test(s)) {
    const mon = calAAt(today, -((today.getDay() + 6) % 7)); // weeks start Monday
    if (m && m[1] === 'next') return { from: calAAt(mon, 7), to: calAAt(mon, 14), label: 'next week', part };
    if (m && m[1] === 'last') return { from: calAAt(mon, -7), to: mon, label: 'last week', part };
    return { from: today, to: calAAt(mon, 7), label: 'this week', part };
  }
  if ((m = /\b(this|next) month\b/.exec(s))) {
    if (m[1] === 'next') { const f = new Date(now.getFullYear(), now.getMonth() + 1, 1); return { from: f, to: new Date(f.getFullYear(), f.getMonth() + 1, 1), label: 'next month', part }; }
    return { from: today, to: new Date(now.getFullYear(), now.getMonth() + 1, 1), label: 'this month', part };
  }
  if ((m = new RegExp('\\b(next |this |on |last )?' + CAL_A_DAY_RE + '\\b').exec(s))) {
    const i = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[2].slice(0, 3));
    let n = (i - today.getDay() + 7) % 7;
    if (m[1] === 'last ') n = n === 0 ? -7 : n - 7;
    else if (m[1] === 'next ' && n < 2) n += 7; // "next friday" said on a Thursday means the one after tomorrow's
    const d = calAAt(today, n);
    return day(d, calADayName(d, now));
  }
  // "dec 8", "december 8th", "8 december", "12/8"
  const mk = (mo, dd) => {
    let d = new Date(now.getFullYear(), mo, dd);
    if (d.getMonth() !== mo) return null;
    if (d < calAAt(today, -60)) d = new Date(now.getFullYear() + 1, mo, dd);
    return day(d, calADayName(d, now));
  };
  if ((m = new RegExp('\\b' + CAL_A_MON_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b').exec(s))) { const r = mk(CAL_A_MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3))), +m[2]); if (r) return r; }
  if ((m = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + CAL_A_MON_RE).exec(s))) { const r = mk(CAL_A_MONTHS.findIndex((x) => x.startsWith(m[2].slice(0, 3))), +m[1]); if (r) return r; }
  if ((m = /\b(\d{1,2})\/(\d{1,2})\b(?!\/)/.exec(s)) && +m[1] >= 1 && +m[1] <= 12) { const r = mk(+m[1] - 1, +m[2]); if (r) return r; }
  if ((m = /\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)\b/.exec(s))) {
    let d = new Date(now.getFullYear(), now.getMonth(), +m[1]);
    if (d < today) d = new Date(now.getFullYear(), now.getMonth() + 1, +m[1]);
    if (d.getDate() === +m[1]) return day(d, calADayName(d, now));
  }
  if ((m = new RegExp('\\bin ' + CAL_A_MON_RE).exec(s))) {
    const mo = CAL_A_MONTHS.findIndex((x) => x.startsWith(m[1].slice(0, 3)));
    let y = now.getFullYear(); if (mo < now.getMonth()) y++;
    const f = new Date(y, mo, 1);
    return { from: f < today ? today : f, to: new Date(y, mo + 1, 1), label: 'in ' + calACap(CAL_A_MONTHS[mo]), part };
  }
  return null;
}

// said under an answer when some of his calendars could not be read: "you're free" may not be so. errors: "name: why"
function calAMissing(errors) {
  const names = (errors || []).map((e) => String(e).split(': ')[0]).filter(Boolean);
  return names.length ? '\n\nI couldn’t read ' + (names.length > 1 ? names.length + ' of your calendars' : names[0]) + ' just now, so something may be missing.' : '';
}

/* a time of day in his words → {h, m} or null: "3", "3pm", "3:30 pm", "15:00", "noon", "midnight".
   A bare "3" with no am/pm is read as the afternoon from 1 to 7, and the morning from 8 to 11 */
function calATimeOf(text) {
  const s = ' ' + String(text || '').toLowerCase() + ' ';
  if (/\bnoon\b|\bmidday\b/.test(s)) return { h: 12, m: 0 };
  if (/\bmidnight\b/.test(s)) return { h: 0, m: 0 };
  const re = /(?:\bat|\b@|\baround|\bby|\bfrom|\bbefore|\bafter|\buntil|\btil)?\s*\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?(?=[\s,?.!]|$)/g;
  // the first number that is a time: "dinner for 4 at 7pm" is at 7
  for (const m of s.replace(/\b\d{1,2}\/\d{1,2}\b/g, ' ').replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, ' ').matchAll(re)) { const t = calATimeIn(s, m); if (t) return t; }
  return null;
}
function calATimeIn(s, m) {
  const hasAt = /\b(?:at|@|around|by|from|before|after|until|til)\s*$/.test(s.slice(0, m.index + m[0].indexOf(m[1]) + 1)) || /(?:at|@|around|by|from|before|after|until|til)\s*\d/.test(m[0]);
  if (!m[2] && !m[3] && !hasAt) return null; // a number on its own ("2 meetings") is not a time
  let h = +m[1]; const mi = m[2] ? +m[2] : 0;
  if (h > 23 || mi > 59) return null;
  if (m[3]) { const pm = m[3][0] === 'p'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  else if (h >= 1 && h <= 7) h += 12;
  return { h, m: mi };
}

const CAL_A_PARTS = { morning: [6, 12], afternoon: [12, 17], evening: [17, 23] };
const CAL_A_WORK = [8, 22]; // the hours "when am I free" looks at
const CAL_A_KINDS = /\b(meetings?|events?|appointments?|appts?|classe?s?|lectures?|calls?|interviews?|shifts?|practices?|games?|exams?|tests?|lessons?|sessions?|plans?)\b/;
const CAL_A_SKIP = new Set(('a an the my me i i\'m im you your our is are am was were be do does did have has had any anything something what whats what\'s when whens ' +
  'when\'s where wheres where\'s who how many much time times on in at for of to from with this that next coming upcoming up again ' +
  'today tonight tomorrow yesterday week weekend month morning afternoon evening calendar schedule agenda day days there going happening ' +
  'scheduled planned booked set get got left until till before after first last start starts end ends begin begins look looks like').split(' '));

// the events in [from, to) (all-day ones count on each day they cover), narrowed to a part of the day
function calAIn(evs, from, to, part) {
  return evs.filter((e) => {
    if (!(e.start < to && e.end > from)) return false;
    if (!part || e.allDay) return !part || !e.allDay;
    const p = CAL_A_PARTS[part], h = e.start.getHours() + e.start.getMinutes() / 60;
    return h < p[1] && (e.end.getHours() + e.end.getMinutes() / 60 || 24) > p[0];
  });
}
function calALine(e, now, withDay) {
  const when = e.allDay ? 'all day' : calASpan(e.start, e.end);
  const live = !e.allDay && e.start <= now && e.end > now ? ' (now)' : '';
  return '**' + e.title + '** ' + (withDay ? calADayName(e.start, now) + ', ' : '') + when + live + (e.where ? ' · ' + e.where : '');
}
function calAList(lines) { return lines.map((l, i) => (i + 1) + '. ' + l).join('\n'); }

// tasks due in [from, to): {title, due, dueTime, done}
function calATasksIn(tasks, from, to) {
  const a = calAKey(from), b = calAKey(new Date(to.getTime() - 1));
  return (Array.isArray(tasks) ? tasks : []).filter((t) => t && t.title && !t.done && t.due && t.due >= a && t.due <= b && !/^cal-/.test(t.id || ''))
    .sort((x, y) => ((x.due + (x.dueTime || '99')) < (y.due + (y.dueTime || '99')) ? -1 : 1));
}
function calATaskLine(t, now, withDay) {
  const p = t.due.split('-').map(Number), d = new Date(p[0], p[1] - 1, p[2]);
  if (t.dueTime) { const q = t.dueTime.split(':').map(Number); d.setHours(q[0], q[1]); }
  const name = '**' + String(t.title).replace(/\s+/g, ' ').trim() + '**';
  if (withDay) return name + ' ' + calADayName(d, now) + (t.dueTime ? ' at ' + calAClock(d) : '');
  return name + (t.dueTime ? ' due ' + calAClock(d) : '');
}

// free stretches of at least 30 minutes in [from, to), inside the waking hours
function calAFree(evs, from, to, now, part) {
  const out = [];
  for (let d = calAMidnight(from); d < to; d = calAAt(d, 1)) {
    const hrs = part ? CAL_A_PARTS[part] : CAL_A_WORK;
    let a = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hrs[0]);
    const z = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hrs[1]);
    if (a < now) { a = new Date(now); a.setMinutes(Math.ceil(a.getMinutes() / 15) * 15, 0, 0); }
    if (a >= z) continue;
    const busy = evs.filter((e) => !e.allDay && e.start < z && e.end > a).sort((x, y) => x.start - y.start);
    let at = a;
    busy.forEach((e) => { if (e.start - at >= 30 * 60000) out.push([new Date(at), new Date(e.start)]); if (e.end > at) at = e.end; });
    if (z - at >= 30 * 60000) out.push([new Date(at), z]);
  }
  return out;
}
const calAHours = (ms) => { const m = Math.round(ms / 60000), h = Math.floor(m / 60), r = m % 60; return h ? h + (r ? 'h ' + r + 'm' : (h === 1 ? ' hour' : ' hours')) : r + ' min'; };

/* question → the answer's text, or null when this is not one to answer here.
   events: the Calendar tab's events (cal-data.js) covering the days asked about; null when no calendar is connected.
   tasks: his tasks. covered(from, to): true when the events held reach that far */
// could this be one to answer here? (a cheap look before any events are read)
function calAQuestion(question) {
  const q = String(question || '').toLowerCase().replace(/[’]/g, '\'').replace(/\s+/g, ' ').trim();
  if (!q) return false;
  // only questions
  if (!/\?$/.test(q) && !/^(?:what|whats|what's|when|whens|when's|where|am i|do i|did i|is there|are there|any|anything|how|show|list|tell|give|which|who|next|my|is my|does my)\b/.test(q)) return false;
  // more than a look-up: changing, choosing, reasons, travel, other people's plans → the AI or the Agent
  if (/\b(?:should|could you|can you|would|why|move|reschedule|cancel|add|book|schedule (?:a|an|me)|remind|email|text|weather|traffic|drive|leave by|how long (?:does|will|to)|and then|compare|plan (?:my|a)|suggest)\b/.test(q)) return false;
  if (/\b(?:due|deadline|homework|assignment|to-?do|task)s?\b/.test(q) && !/\b(?:calendar|schedule|agenda)\b/.test(q)) return false; // about tasks: the AI reads those better
  return true;
}
function calAnswer(question, events, tasks, now, covered) {
  now = now || new Date();
  const q = String(question || '').toLowerCase().replace(/[’]/g, '\'').replace(/\s+/g, ' ').trim();
  if (events == null || !calAQuestion(q)) return null;
  const span = calASpanOf(q, now);
  const time = calATimeOf(q);
  const ev = calANorm(events);
  const ok = (f, t) => !covered || covered(f, t);
  const kind = (CAL_A_KINDS.exec(q) || [])[1] || '';
  // the words that name a thing ("dentist", "soccer practice"), with the date and question words taken out
  const words = q.replace(/[^a-z0-9' ]/g, ' ').split(' ').filter((w) => w && !CAL_A_SKIP.has(w) && !CAL_A_KINDS.test(w) && !CAL_A_DAYS.some((d) => d.startsWith(w.slice(0, 3)) && w.length >= 3 && /^(sun|mon|tue|wed|thu|fri|sat)/.test(w)) &&
    !CAL_A_MONTHS.some((m) => w.startsWith(m.slice(0, 3)) && m.startsWith(w.replace(/\.$/, '').slice(0, Math.max(3, w.length)))) && !/^\d/.test(w) && !/^(?:am|pm|noon|midnight|free|busy|available|open|both|all|so|then|again|still|else|other|only|really|actually|right|now|later|soon|ever|on|by|around)$/.test(w));
  const named = (e) => words.length && words.every((w) => e.title.toLowerCase().indexOf(w.replace(/s$/, '')) >= 0 || (e.where || '').toLowerCase().indexOf(w) >= 0);

  // am I free / busy at a time ("am I free at 3 tomorrow", "do I have anything at 10")
  if (time && /\b(?:free|busy|available|open|anything|something|booked|do i have)\b/.test(q) && !/\bwhen\b/.test(q)) {
    const d = span ? span.from : calAMidnight(now);
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), time.h, time.m);
    const until = new Date(at.getTime() + 60 * 60000);
    if (!ok(at, until)) return null;
    const hit = ev.filter((e) => !e.allDay && e.start < until && e.end > at);
    const whenWords = calAClock(at) + ' ' + calADayName(at, now);
    if (!hit.length) return 'Yes, you’re free at ' + whenWords + '.' + calANextAfter(ev, until, d, now);
    const first = hit[0];
    if (first.start > at) return 'You’re free at ' + whenWords + ', until **' + first.title + '** at ' + calAClock(first.start) + '.';
    return 'No. ' + (hit.length === 1 ? 'You have **' + first.title + '** ' + calASpan(first.start, first.end) + (first.where ? ' · ' + first.where : '') + '.' :
      'You have:\n' + calAList(hit.map((e) => calALine(e, now))));
  }

  // when am I free
  if (/\b(?:when am i|when'?s|when is|what time am i|am i) (?:free|available|open)\b|\bfree (?:time|slots?|stretch)\b|\bopenings?\b|\bgaps?\b/.test(q)) {
    const sp = span || { from: calAMidnight(now), to: calAAt(calAMidnight(now), 1), label: 'today' };
    if (!ok(sp.from, sp.to) || sp.to - sp.from > 8 * 86400000) return null;
    const free = calAFree(calAIn(ev, sp.from, sp.to), sp.from, sp.to, now, sp.part || span && span.part);
    if (!free.length) return 'You have no free stretch of 30 minutes or more ' + sp.label + (sp.part && sp.label !== 'tonight' ? ' ' + sp.part : '') + (sp.part ? '.' : ' between 8 AM and 10 PM.');
    const multi = sp.to - sp.from > 86400000;
    const lines = free.slice(0, 8).map((f) => (multi ? calACap(calADayName(f[0], now)) + ', ' : '') + calASpan(f[0], f[1]) + ' (' + calAHours(f[1] - f[0]) + ')');
    return 'You’re free ' + sp.label + (multi ? '' : ':') + (multi ? ' at these times:' : '') + '\n' + calAList(lines);
  }

  // what's next / when is my next X
  if (/\bnext\b/.test(q) && !/\bnext (?:week|weekend|month|(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/.test(q) || /\b(?:coming up|up next)\b/.test(q)) {
    const until = calAAt(calAMidnight(now), 60);
    if (!ok(now, until)) return null;
    const pool = ev.filter((e) => !e.allDay && e.end > now && e.start < until && (!words.length || named(e)) && (!kind || /^(?:events?|plans?)$/.test(kind) || words.length || calAKindFits(e, kind)));
    if (!pool.length) {
      if (words.length || (kind && !/^(?:events?|plans?)$/.test(kind))) return null; // maybe its name is a task: the AI looks wider
      return 'Nothing else is on your calendar in the next two months.';
    }
    const e = pool[0];
    if (e.start <= now) {
      const after = pool[1];
      return 'You’re in **' + e.title + '** now, until ' + calAClock(e.end) + '.' + (after ? ' Next is **' + after.title + '** ' + calADayName(after.start, now) + ' at ' + calAClock(after.start) + (after.where ? ' · ' + after.where : '') + '.' : '');
    }
    const mins = Math.round((e.start - now) / 60000);
    const soon = mins < 60 ? ' (in ' + mins + ' min)' : mins < 6 * 60 && calAKey(e.start) === calAKey(now) ? ' (in ' + calAHours(e.start - now) + ')' : '';
    return 'Next is **' + e.title + '** ' + calADayName(e.start, now) + ', ' + calASpan(e.start, e.end) + soon + (e.where ? ' · ' + e.where : '') + '.';
  }

  // first / last thing on a day ("what time do I start tomorrow", "when is my last class today")
  const fl = /\b(first|earliest|start|begin|last|latest|finish|end|done)\b/.exec(q);
  if (fl && /\b(?:what time|when)\b/.test(q) && !words.length) {
    const sp = span || { from: calAMidnight(now), to: calAAt(calAMidnight(now), 1), label: 'today' };
    if (sp.to - sp.from > 86400000 || !ok(sp.from, sp.to)) return null;
    const day = calAIn(ev, sp.from, sp.to, sp.part).filter((e) => !e.allDay && (!kind || /^(?:events?|plans?)$/.test(kind) || calAKindFits(e, kind)));
    if (!day.length) return 'Nothing is on your calendar ' + sp.label + '.';
    const first = /first|earliest|start|begin/.test(fl[1]);
    const e = first ? day[0] : day.reduce((a, b) => (b.end > a.end ? b : a));
    return first ? calACap(sp.label) + ' starts with **' + e.title + '** at ' + calAClock(e.start) + '.' : calACap(sp.label) + ' ends with **' + e.title + '**, done at ' + calAClock(e.end) + '.';
  }

  // when is my X ("when is my dentist appointment", "when do I have soccer")
  if (/^(?:when|what day|what time|which day)\b/.test(q) && words.length && !/\b(?:free|busy|available)\b/.test(q)) {
    const from = span ? span.from : calAAt(calAMidnight(now), -1), to = span ? span.to : calAAt(calAMidnight(now), 92);
    if (!ok(from, to)) return null;
    const hits = calAIn(ev, from, to).filter(named).filter((e) => e.end > now || span);
    if (!hits.length) return null; // not on the calendar: maybe a task or a note, the AI reads those
    const e = hits[0];
    const more = hits.length > 1 ? '\n\nAfter that:\n' + calAList(hits.slice(1, 5).map((x) => calALine(x, now, true))) : '';
    return calACap(calADayName(e.start, now)) + (e.allDay ? ' (all day)' : ', ' + calASpan(e.start, e.end)) + ': **' + e.title + '**' + (e.where ? ' · ' + e.where : '') + '.' + more;
  }

  // how many meetings / events
  if (/\bhow (?:many|busy)\b/.test(q)) {
    const sp = span || { from: calAMidnight(now), to: calAAt(calAMidnight(now), 1), label: 'today' };
    if (!ok(sp.from, sp.to)) return null;
    const list = calAIn(ev, sp.from, sp.to, sp.part).filter((e) => !e.allDay && (!kind || /^(?:events?|plans?)$/.test(kind) || calAKindFits(e, kind)) && (!words.length || named(e)));
    const busyMs = list.reduce((s, e) => s + (Math.min(e.end, sp.to) - Math.max(e.start, sp.from)), 0);
    const noun = kind && !/^(?:events?|plans?)$/.test(kind) ? calAOne(kind) : 'event';
    if (!list.length && words.length) return null; // "how many steps this week": not about the calendar, the AI reads his other things
    if (!list.length) return 'None. Nothing ' + (noun === 'event' ? '' : 'like that ') + 'is on your calendar ' + sp.label + '.';
    return list.length + ' ' + noun + (list.length === 1 ? '' : noun.endsWith('s') ? 'es' : 's') + ' ' + sp.label + ', ' + calAHours(busyMs) + ' in all.\n' +
      calAList(list.slice(0, 12).map((e) => calALine(e, now, sp.to - sp.from > 86400000)));
  }

  // what's on my calendar / what do I have / my schedule
  if (/\b(?:calendar|schedule|agenda|plans?|on for|going on|happening|what do i have|do i have (?:anything|something|any)|anything (?:on|planned|scheduled)|what'?s on|what is on|look(?:s|ing)? like|busy|free)\b/.test(q) || (span && (kind || /^any(?:thing)?\b/.test(q)) && /^(?:what|any|do i)/.test(q))) {
    if (words.length && !/\b(?:calendar|schedule|agenda)\b/.test(q)) return null; // "what's on the menu friday": not the calendar
    const sp = span || { from: calAMidnight(now), to: calAAt(calAMidnight(now), 1), label: 'today' };
    if (!ok(sp.from, sp.to)) return null;
    let list = calAIn(ev, sp.from, sp.to, sp.part);
    if (kind && !/^(?:events?|plans?)$/.test(kind)) list = list.filter((e) => calAKindFits(e, kind));
    const isToday = calAKey(sp.from) === calAKey(now) && sp.to - sp.from <= 86400000;
    const ahead = isToday && !/\b(?:all|whole|entire)\b/.test(q) ? list.filter((e) => e.allDay || e.end > now) : list;
    const multi = sp.to - sp.from > 86400000;
    const due = calATasksIn(tasks, sp.from, sp.to);
    const label = sp.label + (sp.part && sp.label !== 'tonight' ? ' ' + sp.part : '');
    if (!ahead.length) {
      const was = list.length - ahead.length;
      return (was ? 'Nothing more on your calendar ' + label + ' (' + was + ' already over).' : 'Nothing on your calendar ' + label + '.') +
        (due.length ? '\n\nDue ' + sp.label + ':\n' + calAList(due.slice(0, 8).map((t) => calATaskLine(t, now, multi))) : '');
    }
    const timed = ahead.filter((e) => !e.allDay), busyMs = timed.reduce((s, e) => s + (Math.min(e.end, sp.to) - Math.max(e.start, sp.from)), 0);
    const head = calACap(label) + ': ' + ahead.length + (ahead.length === 1 ? ' thing' : ' things') + (isToday && list.length > ahead.length ? ' still to come' : '') +
      (timed.length && !multi ? ', ' + calAHours(busyMs) + ' booked' : '') + '.';
    let body;
    if (multi) {
      const byDay = []; ahead.forEach((e) => { const k = calAKey(e.start < sp.from ? sp.from : e.start); let g = byDay.find((x) => x.k === k); if (!g) byDay.push(g = { k, d: e.start < sp.from ? sp.from : e.start, list: [] }); g.list.push(e); });
      body = byDay.slice(0, 10).map((g) => '**' + calACap(calADayName(g.d, now)) + '**\n' + g.list.slice(0, 8).map((e) => '- ' + calALine(e, now).replace(/^\*\*(.*?)\*\*/, '$1')).join('\n')).join('\n\n');
    } else body = calAList(ahead.slice(0, 15).map((e) => calALine(e, now)));
    return head + '\n' + body + (due.length ? '\n\nDue ' + sp.label + ':\n' + calAList(due.slice(0, 8).map((t) => calATaskLine(t, now, multi))) : '');
  }
  return null;
}
const calAOne = (k) => k.replace(/sses$/, 'ss').replace(/([^s])s$/, '$1');
function calAKindFits(e, kind) {
  const k = calAOne(kind), t = e.title.toLowerCase();
  if (/^(?:class|lecture|lesson)/.test(k)) return /\b(?:class|lecture|lab|seminar|lesson|section|recitation|[a-z]{2,4}\s?\d{3,4})\b/.test(t);
  if (/^(?:meeting|call|appointment|appt|interview|session)/.test(k)) return !/\b(?:class|lecture|lab)\b/.test(t) && !/\bbirthday\b/.test(t);
  return t.indexOf(k) >= 0;
}
function calANextAfter(ev, after, day, now) {
  const e = ev.find((x) => !x.allDay && x.start >= after && calAKey(x.start) === calAKey(day));
  return e ? ' Next after that is **' + e.title + '** at ' + calAClock(e.start) + '.' : '';
}

/* the Calendar tab's quick add: "Lunch with Sam tomorrow 1pm for 90 min" → {title, date: Date, time: {h, m} | null,
   minutes}. Any day and time words are taken out of the title; no day means the one he is looking at */
function calWords(text, now, onDay) {
  let s = String(text || '').trim();
  const span = calASpanOf(s, now), time = calATimeOf(s);
  let minutes = 60, m;
  if ((m = /\b(?:for )?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)\b/i.exec(s))) {
    minutes = Math.round(+m[1] * (/^h/i.test(m[2]) ? 60 : 1)); s = s.replace(m[0], ' ');
  }
  let endTime = null;
  if ((m = /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|a|p)?)\s*(?:-|–|to|until|till)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm|a|p)?)\b/i.exec(s))) {
    const a = calATimeOf('at ' + m[1] + (/[ap]/i.test(m[1]) ? '' : (/p/i.test(m[2]) ? 'pm' : /a/i.test(m[2]) ? 'am' : ''))), b = calATimeOf('at ' + m[2]);
    if (a && b) { endTime = b; s = s.replace(m[0], ' '); return calWordsDone(s, span, a, endTime, minutes, now, onDay); }
  }
  return calWordsDone(s, span, time, null, minutes, now, onDay);
}
function calWordsDone(s, span, time, endTime, minutes, now, onDay) {
  s = s.replace(/\b(?:today|tonight|(?:the )?day after tomorrow|tomorrow|tmrw?|yesterday|this (?:morning|afternoon|evening)|(?:this |next |on )?(?:sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?|(?:on )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?|\d{1,2}\/\d{1,2}|(?:on )?the \d{1,2}(?:st|nd|rd|th))\b/gi, ' ')
    .replace(/\b(?:at|@|from|around)?\s*\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)(?=\s|$|[,.])/gi, ' ').replace(/\b(?:at|@)\s*\d{1,2}(?::\d{2})?\b/gi, ' ').replace(/\b(?:at )?(?:noon|midnight)\b/gi, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').replace(/\s+(?:at|on|from|for)$/i, '').trim();
  const date = span ? span.from : onDay || calAMidnight(now);
  if (endTime && time) { const a = time.h * 60 + time.m, b = endTime.h * 60 + endTime.m; minutes = b > a ? b - a : b + 24 * 60 - a; }
  return { title: s, date, time: time || null, minutes: Math.max(5, Math.min(minutes, 24 * 60)) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { calAnswer, calAMissing, calAQuestion, calASpanOf, calATimeOf, calANorm, calAFree, calWords, calASpan, calAClock };
}
