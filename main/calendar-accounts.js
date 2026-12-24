/* Calendar accounts (agent/calendars.js): sign in, pick where tasks go and which calendars become to-dos. */
const fs = require('fs');
const calendars = require('../agent/calendars');
const { performSync } = require('./gcal-sync');
const { dayKey } = require('../agent/util');

let ctx = null; // { readConfig, dataFile }
function init(c) { ctx = c; }
const dataFile = () => ctx.dataFile();
// the tasks file's text: it is encrypted on disk (main/tasks-file.js), so main.js hands the reader in
const readTasks = () => (ctx.readTasks ? ctx.readTasks() : fs.readFileSync(ctx.dataFile(), 'utf8'));
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };

handle('cal:overview', (_e, fresh) => calendars.overview(!!fresh));
handle('cal:connect', async (_e, provider, own) => {
  const r = await calendars.connect(String(provider), Object.assign(own && own.clientId ? { clientId: String(own.clientId), clientSecret: String(own.clientSecret || '') } : {},
    own && own.loginHint ? { loginHint: String(own.loginHint) } : {}, own && own.noMail ? { noMail: true } : {}));
  if (r.ok) performSync().catch((e) => console.error('calendar sync failed:', e.message));
  return r;
});
// Finance reads purchase emails from this Gmail account, or not
handle('cal:set-receipts', (_e, id, on) => calendars.setReceipts(String(id), !!on));
handle('cal:add-link', (_e, url, name) => calendars.addLink(url, name));
// iCloud / Fastmail / Nextcloud…: address + app password, so tasks can go on it too
handle('cal:add-caldav', async (_e, opts) => {
  const o = opts || {};
  const r = await calendars.addCaldav({ username: String(o.username || ''), password: String(o.password || ''), server: String(o.server || ''), name: String(o.name || '') });
  if (r.ok) performSync().catch((e) => console.error('calendar sync failed:', e.message));
  return r;
});
handle('cal:remove', async (_e, id) => {
  // its task events come off the calendar first, while the account can still be reached
  const t = calendars.pushTarget();
  if (t && t.startsWith(id + '|')) { calendars.setPrefs({ push: null }); await performSync().catch(() => {}); }
  return calendars.removeAccount(String(id));
});
handle('cal:set-prefs', (_e, change) => {
  const before = calendars.pushTarget();
  const p = calendars.setPrefs(change || {});
  if (calendars.pushTarget() !== before) performSync().catch((e) => console.error('calendar sync failed:', e.message));
  return p;
});
// events from the calendars switched on, as to-dos; the app's own task events are left out
handle('cal:pull', async () => {
  let own = [];
  try { own = (JSON.parse(readTasks()).tasks || []).map((t) => t.googleEventId).filter(Boolean); } catch (e) {}
  return calendars.pull(own);
});
handle('gcal:sync-now', async () => performSync());

/* the Calendar tab (renderer/js/cal-view.js): the events in the days it shows, and events he makes, moves, changes
   or deletes there himself. Nothing here runs for the Agent. */
const line = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
// the page's {title, allDay, date, endDate, start, end, where, details} → what agent/calendars.js writes
function whenOf(w) {
  if (!w) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (w.allDay) {
    if (!day.test(w.date || '')) throw new Error('No day given.');
    return { allDay: true, date: w.date, endDate: day.test(w.endDate || '') && w.endDate > w.date ? w.endDate : nextDay(w.date) };
  }
  const s = new Date(w.start), e = new Date(w.end);
  if (isNaN(s) || isNaN(e) || e <= s) throw new Error('The end has to be after the start.');
  return { allDay: false, start: s.toISOString(), end: e.toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
}
function nextDay(d) { const [y, m, n] = d.split('-').map(Number); return dayKey(new Date(y, m - 1, n + 1)); }
const fail = (e) => ({ ok: false, why: String((e && e.message) || e).slice(0, 200) });
handle('cal:range', async (_e, from, to, view, fresh) => {
  try { return Object.assign({ ok: true }, await calendars.range(from, to, view && typeof view === 'object' ? { hidden: [].concat(view.hidden || []).map(String), shown: [].concat(view.shown || []).map(String) } : null, !!fresh)); }
  catch (e) { return fail(e); }
});
handle('cal:add-event', async (_e, ref, ev) => {
  try {
    ev = ev || {};
    const w = whenOf(ev), title = line(ev.title, 300) || 'New event';
    const r = await calendars.addViewEvent(ref ? String(ref) : null, Object.assign({ summary: title, description: String(ev.details || '').slice(0, 8000) || undefined, where: line(ev.where, 300) || undefined }, w));
    return Object.assign({ ok: true }, r);
  } catch (e) { return fail(e); }
});
handle('cal:edit-event', async (_e, ref, id, change) => {
  try {
    const c = change || {}, ch = {};
    if ('title' in c) ch.title = line(c.title, 300) || '(no title)';
    if ('where' in c) ch.where = line(c.where, 300);
    if ('details' in c) ch.details = String(c.details || '').slice(0, 8000);
    if (c.when) ch.when = whenOf(c.when);
    await calendars.editViewEvent(String(ref), String(id), ch);
    return { ok: true };
  } catch (e) { return fail(e); }
});
handle('cal:delete-event', async (_e, ref, id) => {
  try { await calendars.deleteViewEvent(String(ref), String(id)); return { ok: true }; } catch (e) { return fail(e); }
});


handle('gcal:delete-event', async (_e, eventId, calRef) => {
  if (!eventId) return false;
  try { await calendars.deleteEvent(calRef || 'g-legacy|primary', eventId); } catch (e) {}
  return true;
});


module.exports = { init, handlers };
