/* The Calendar tab's events: read from every connected calendar for the days on screen (a computer: main/calendar-accounts.js
   cal:range; a phone: mobile/cal-phone.js calEvents, read only), kept a couple of minutes so moving between weeks and
   Home's instant answers (cal-answer.js) need no wait. Also the pure parts of drawing: which events sit side by side,
   a meeting's join link, calendar colours.
   One of the page scripts in renderer/js (they share one global scope); test/cal-data.test.js loads the logic above
   the DOM part. Every top-level name starts with calD or CAL_D. */
'use strict';

const CAL_D_COLORS = ['#2742C8', '#C0392B', '#1E8E5A', '#B7791F', '#7B3FBF', '#0E7C86', '#C2185B', '#5D6D7E'];
const calDPad = (n) => String(n).padStart(2, '0');
const calDKey = (d) => (typeof dayKey === 'function' ? dayKey : require('./util').dayKey)(d);
const calDDay = (k) => { const p = String(k).slice(0, 10).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };

// an event's start and end as Dates (an all-day one: midnight to midnight, end the day after its last)
function calDTimes(e) {
  if (e.allDay) { const s = calDDay(e.start); let en = e.end ? calDDay(e.end) : null; if (!en || !(en > s)) en = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1); return { s, e: en }; }
  const s = new Date(e.start); let en = e.end ? new Date(e.end) : null;
  if (!en || isNaN(en) || en <= s) en = new Date(s.getTime() + 30 * 60000);
  return { s, e: en };
}

/* the timed events of one day → each with col (0-based) and cols (how many side by side in its cluster), the way
   calendars lay out overlapping meetings. items: [{s: Date, e: Date, ...}] already cut to the day */
function calDLayout(items) {
  const list = items.slice().sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
  let cluster = [], cols = [], clusterEnd = 0;
  const done = () => { cluster.forEach((x) => { x.cols = cols.length; }); cluster = []; cols = []; };
  list.forEach((x) => {
    if (cluster.length && x.s >= clusterEnd) done();
    let c = cols.findIndex((end) => end <= x.s);
    if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = x.e; x.col = c; cluster.push(x);
    clusterEnd = Math.max(clusterEnd, +x.e);
  });
  done();
  return list;
}

// a video call's link: the calendar's own, else the first Zoom / Meet / Teams / Webex link in its place or notes
const CAL_D_JOIN = /https?:\/\/(?:[\w-]+\.)?(?:zoom\.us\/(?:j|my|w)\/|meet\.google\.com\/|teams\.microsoft\.com\/l\/meetup-join\/|teams\.live\.com\/meet\/|[\w-]+\.webex\.com\/|whereby\.com\/|meet\.jit\.si\/)[^\s<>"')\]]+/i;
function calDJoin(e) {
  if (e.link && /^https:\/\//i.test(e.link)) return e.link;
  const m = CAL_D_JOIN.exec(String(e.where || '') + '\n' + String(e.notes || ''));
  return m ? m[0] : '';
}
function calDJoinName(url) {
  return /zoom\.us/i.test(url) ? 'Zoom' : /meet\.google/i.test(url) ? 'Google Meet' : /teams\./i.test(url) ? 'Teams' : /webex/i.test(url) ? 'Webex' : 'the call';
}

// a calendar's colour: its own, else one of ours picked by its place in the list
function calDColor(cal, i) { return (cal && /^#[0-9a-f]{6}$/i.test(cal.color || '') ? cal.color : CAL_D_COLORS[(i || 0) % CAL_D_COLORS.length]); }

// a phone's events ({start, end, title, where}, all-day ones midnight to midnight) → the tab's shape
function calDFromPhone(list) {
  return (Array.isArray(list) ? list : []).map((x, i) => {
    const s = new Date(x.start), e = x.end ? new Date(x.end) : null;
    if (isNaN(s)) return null;
    const allDay = s.getHours() === 0 && s.getMinutes() === 0 && e && e > s && e.getHours() === 0 && e.getMinutes() === 0;
    return { id: 'p' + i + '-' + s.getTime(), ref: 'phone', title: x.title || '(no title)', allDay, start: allDay ? calDKey(s) : s.toISOString(),
      end: allDay ? calDKey(e) : e ? e.toISOString() : null, where: x.where || '', notes: '', canEdit: false };
  }).filter(Boolean);
}

/* a task due at a time → a block on the grid (30 minutes, or his own length when it says one) */
function calDTaskTimes(t) {
  const s = calDDay(t.due); const p = String(t.dueTime || '').split(':').map(Number);
  s.setHours(p[0] || 0, p[1] || 0, 0, 0);
  // an end time on the same day (date-pop.js) says how long; else his resize on the calendar, else half an hour
  if (t.dueEndTime && (!t.dueEnd || t.dueEnd === t.due) && t.dueEndTime > t.dueTime) { const q = t.dueEndTime.split(':').map(Number); const e = new Date(s); e.setHours(q[0] || 0, q[1] || 0, 0, 0); return { s, e }; }
  const mins = Number(t.minutes) > 0 ? Math.min(Number(t.minutes), 600) : 30;
  return { s, e: new Date(s.getTime() + mins * 60000) };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { calDLayout, calDJoin, calDJoinName, calDColor, calDFromPhone, calDTimes, calDTaskTimes, calDKey };
}

/* ── the page: fetching and keeping events ── */
if (typeof window !== 'undefined') {
  window.calData = (function () {
    const KEEP_MS = 2 * 60 * 1000;
    const VIEW_KEY = 'tasks.calShown'; // his own calendar switches: {hidden: [ref], shown: [ref]}
    let held = []; // [{from, to, at, events}]
    let calendars = [], errors = [], connected = null; // null: not known yet
    const listeners = [];
    const view = () => { try { const v = JSON.parse(localStorage.getItem(VIEW_KEY)) || {}; return { hidden: v.hidden || [], shown: v.shown || [] }; } catch (e) { return { hidden: [], shown: [] }; } };
    const canRead = () => !!((window.desktop && window.desktop.calRange) || (window.phoneCal && window.phoneCal.calEvents));
    const canWrite = () => !!(window.desktop && window.desktop.calAddEvent);
    function covers(from, to) { return held.some((h) => Date.now() - h.at < KEEP_MS && h.from <= from && h.to >= to); }
    function eventsIn(from, to) {
      // the newest read that holds the whole stretch; one that only overlaps it would leave days out
      const live = held.filter((x) => Date.now() - x.at < KEEP_MS * 3 && x.from < to && x.to > from).sort((a, b) => b.at - a.at);
      const h = live.find((x) => x.from <= from && x.to >= to) || live[0];
      if (!h) return null;
      return h.events.filter((e) => { const t = calDTimes(e); return t.s < to && t.e > from; });
    }
    async function fetchRange(from, to, fresh) {
      if (window.desktop && window.desktop.calRange) {
        const r = await window.desktop.calRange(from.toISOString(), to.toISOString(), view(), !!fresh);
        if (!r || !r.ok) throw new Error((r && r.why) || 'Could not read your calendars.');
        calendars = r.calendars || []; errors = r.errors || [];
        connected = calendars.length > 0;
        return r.events || [];
      }
      if (window.phoneCal && window.phoneCal.calEvents) {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        // it reads from (today - back) for that many days
        const back = Math.max(0, Math.round((today - from) / 86400000)), start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
        const list = await window.phoneCal.calEvents(back, Math.max(1, Math.ceil((to - start) / 86400000)));
        connected = list !== null; errors = (list && list.errors) || [];
        calendars = connected ? [{ ref: 'phone', name: 'Your calendars', shown: true }] : [];
        return calDFromPhone(list).filter((e) => { const t = calDTimes(e); return t.s < to && t.e > from; });
      }
      connected = false;
      return [];
    }
    const pending = {};
    // the events from..to: kept ones at once when fresh enough, else read (the same read is shared)
    async function load(from, to, fresh) {
      if (!canRead()) { connected = false; return []; }
      if (!fresh && covers(from, to)) return eventsIn(from, to);
      const k = from.getTime() + '|' + to.getTime() + '|' + !!fresh;
      if (!pending[k]) pending[k] = fetchRange(from, to, fresh).then((events) => {
        held = held.filter((h) => !(h.from >= from && h.to <= to) && Date.now() - h.at < KEEP_MS * 3).concat([{ from, to, at: Date.now(), events }]).slice(-8);
        listeners.forEach((f) => { try { f(); } catch (e) {} });
        return events;
      }).finally(() => { delete pending[k]; });
      return pending[k];
    }
    function forget() { held = []; }
    // Home's window: yesterday through three months on, read when Home opens so an answer needs no wait
    function homeSpan() { const f = new Date(); f.setHours(0, 0, 0, 0); f.setDate(f.getDate() - 1); const t = new Date(f); t.setDate(t.getDate() + 93); return { from: f, to: t }; }
    function warm() { if (!canRead()) return Promise.resolve(null); const s = homeSpan(); return load(s.from, s.to).catch(() => null); }
    function setShown(ref, on) {
      const v = view();
      v.hidden = v.hidden.filter((x) => x !== ref); v.shown = v.shown.filter((x) => x !== ref);
      (on ? v.shown : v.hidden).push(ref);
      try { localStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch (e) {}
      forget();
    }
    function changed() { forget(); listeners.forEach((f) => { try { f(); } catch (e) {} }); }
    return { load, eventsIn, covers, forget, warm, homeSpan, setShown, changed, canRead, canWrite,
      calendars: () => calendars, errors: () => errors, connected: () => connected, onChange: (f) => listeners.push(f) };
  })();
  // Home answers calendar questions at once (home.js homeCalAnswer): its three months are read soon after start,
  // and again while Home is open
  setTimeout(() => window.calData.warm(), 4000);
  setInterval(() => { if (!document.hidden && typeof state !== 'undefined' && state.activeTab === 'home') window.calData.warm(); }, 90 * 1000);
}
