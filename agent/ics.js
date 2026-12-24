/* Reads an iCalendar file (.ics): a calendar link he pasted, or what a CalDAV server sends. Used by
   agent/calendars.js and agent/caldav.js; the phone has a copy in mobile/cal-phone.js. */
'use strict';
const { dayKey } = require('./util');

function parseIcs(text) {
  const lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const un = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
  const out = [];
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') {
      const st = ev && when(ev.DTSTART);
      if (ev && ev.UID && st && !(ev.STATUS && /CANCELLED/i.test(ev.STATUS.value))) {
        out.push({ id: un(ev.UID.value) + (ev['RECURRENCE-ID'] ? '@' + ev['RECURRENCE-ID'].value : ''), title: un(ev.SUMMARY && ev.SUMMARY.value),
          recurring: !!(ev.RRULE || ev['RECURRENCE-ID']), ours: !!ev['X-TASKS-APP'], allDay: typeof st === 'string', start: st, end: when(ev.DTEND) || lasts(st, ev.DURATION),
          where: un(ev.LOCATION && ev.LOCATION.value), notes: un(ev.DESCRIPTION && ev.DESCRIPTION.value).slice(0, 1000) });
      }
      ev = null; continue;
    }
    if (!ev) continue;
    const m = line.match(/^([A-Z-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/);
    if (m && !(m[1] in ev)) ev[m[1]] = { params: m[2], value: m[3] };
  }
  return out;
}
// an event written with how long it runs instead of when it ends (DURATION:PT3H) → its end, or null
function lasts(st, p) {
  const m = p && p.value.trim().match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const days = (+m[1] || 0) * 7 + (+m[2] || 0);
  if (typeof st === 'string') { const [y, mo, d] = st.split('-').map(Number); return dayKey(new Date(y, mo - 1, d + (days || 1))); }
  return new Date(st.getTime() + ((days * 24 + (+m[3] || 0)) * 60 + (+m[4] || 0)) * 60000 + (+m[5] || 0) * 1000);
}
// the clock in a named time zone (Europe/London) → the moment it is, or null for a name this computer doesn't know
const zones = {};
function inZone(utc, tz) {
  try {
    const f = zones[tz] || (zones[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
    const ahead = (t) => { const p = {}; f.formatToParts(new Date(t)).forEach((x) => { p[x.type] = +x.value; }); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t; };
    return new Date(utc - ahead(utc - ahead(utc)));
  } catch (e) { return null; }
}
// all-day → 'YYYY-MM-DD'; timed → Date ("…Z" is UTC; one with a time zone is read in it; a floating time, or a
// zone this computer has no name for, is taken as this computer's)
function when(p) {
  if (!p) return null;
  const v = p.value.trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]), tz = /;TZID="?([^";]+)/.exec(p.params || '');
  if (m[7]) return new Date(utc);
  return (tz && inZone(utc, tz[1])) || new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

// is an event on at any time in from..to? One under way since before counts (Google and Outlook answer the same way)
function inSpan(e, from, to) {
  const at = (x) => (typeof x === 'string' ? new Date(x + 'T00:00:00') : x);
  const s = at(e.start);
  let en = e.end ? at(e.end) : null;
  if (!en || en <= s) { en = new Date(s); if (e.allDay) en.setDate(en.getDate() + 1); }
  return s < to && (en > from || s >= from);
}

module.exports = { parseIcs, inSpan };
