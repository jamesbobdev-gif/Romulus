/* What every Agent run is handed, whichever lane works it (this computer's Claude or the mini PC):
   his calendar when the task is about his time, the skills and site notes that match, how earlier
   similar tasks went, his memory rows, and the server claim that makes sure only one worker takes a task. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const supabase = require('./supabase');
const siteNotes = require('./site-notes');
const calendars = require('./calendars');
const { dayKey } = require('./util');

let ctx = null; // { userData, readConfig, agentLog, compactHowtos }
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const agentLog = (m) => ctx.agentLog(m);
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };

// Inbox check happens in the background, only for internship tasks (the daily internship hunt and
// any agent task about internships) — never for anything else. Read-only.
// Tasks about his schedule get his Google Calendar events (read-only, through the app's own calendar
// connection) handed over with the task, so Claude doesn't need to log in to Google anywhere.
// also questions about his free time ("a gym slot Thursday afternoon", "when am I free"): without his
// calendar the mini PC model went looking for the gym's class times on the web
const CALENDAR_WORDS = new RegExp('\\b(calendar|schedule|class(es)?|lectures?|meetings?|appointments?|events?|today|tonight|tomorrow|yesterday|this week|next week|weekend|' +
  '(mon|tues|wednes|thurs|fri|satur|sun)days?|mornings?|afternoons?|evenings?|free|busy|slots?|availab(le|ility)|fit( [\\w-]+){0,4} in|when (can|could|should) i)\\b', 'i');
function wantsCalendar(t) {
  const lastYou = (Array.isArray(t.history) ? t.history : []).filter((h) => h.who === 'you').slice(-1)[0];
  return CALENDAR_WORDS.test([t.title, t.reply, lastYou && lastYou.text].filter(Boolean).join(' '));
}
// yesterday through the next 7 days (the look-ahead asks for today + 14); null if no calendar is connected
async function calendarForAgent({ back = 1, days = 9, max = 150 } = {}) {
  if (!(readConfig().calAccounts || []).length) return null;
  try {
    const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - back);
    const to = new Date(from); to.setDate(to.getDate() + days);
    const iso = (x) => (x instanceof Date ? x.toISOString() : x);
    // anyone can put an event on his calendar by sending an invitation, and its title, place and
    // description are then their words in a run that can reach the web. Invitations he hasn't said yes
    // (or maybe) to come without them: just the time and who sent it. Declined ones are left out.
    const evs = (await calendars.upcoming(from, to)).filter((e) => !(e.invite && e.invite.answer === 'declined'))
      .sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, max);
    return { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, events: evs.map((e) => e.invite && !/^(accepted|tentative)$/.test(e.invite.answer)
      ? { start: iso(e.start), end: iso(e.end), title: '(invitation, not answered yet)', invitedBy: String(e.invite.from).replace(/[^\w.@+-]/g, '').slice(0, 80) || undefined }
      : { start: iso(e.start), end: iso(e.end), title: String(e.title || '').replace(/\s+/g, ' ').slice(0, 150),
        where: e.where ? String(e.where).slice(0, 100) : undefined, details: e.notes ? String(e.notes).slice(0, 200) : undefined,
        invitedBy: e.invite ? String(e.invite.from).replace(/[^\w.@+-]/g, '').slice(0, 80) || undefined : undefined }) };
  } catch (e) { agentLog('calendar for agent failed: ' + e.message); return null; }
}
/* Skills: short how-to files in agent/skills/*.md (frontmatter: name, description, match = a regex
   tested against the task). Matching ones are put in the run's instructions; all of them are copied
   to the work folder so Claude can open others it decides it needs. The mini PC reuses the same files. */
function loadSkills() {
  const dir = path.join(__dirname, 'skills');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort(); } catch (e) { return []; }
  return files.map((f) => {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '');
    const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const meta = {};
    if (m) m[1].split('\n').forEach((l) => { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    let match = null; try { if (meta.match) match = new RegExp(meta.match, 'i'); } catch (e) { agentLog('skill ' + f + ': bad match pattern'); }
    return { name: meta.name || f.replace(/\.md$/, ''), description: meta.description || '', match, nearby: /^(yes|true)$/i.test(meta.nearby || ''),
      browser: /^(yes|true)$/i.test(meta.browser || ''), // real browsing (seat maps, carts, forms): too much for the weakest models
      body: m ? m[2] : raw, raw };
  });
}
/* Tasks that get where he is now: a `nearby: yes` skill matches (movies, places, groceries), or his
   words ask for somewhere close ("closest Target", "in stock near me", "pick up today"). */
const NEAR_WORDS = /\b(near(by| me| here)?|nearest|closest|close by|around here|local|in[- ]store|in stock|pick ?up|walking distance|how far|directions)\b/i;
function wantsNearby(t, skills = loadSkills()) {
  const text = skillText(t);
  return NEAR_WORDS.test(text) || skills.some((s) => s.nearby && s.match && s.match.test(text));
}
/* Site notes (agent/site-notes.js): hand-written ones in agent/sites/, tips the mini PC learned in
   <userData>/site-notes/ (the app's own folder can't be written to once it's packaged). */
const siteNoteDirs = () => [path.join(__dirname, 'sites'), path.join(ctx.userData(), 'site-notes')];
// the task's own links: what he wrote (title, notes, replies) and the options shown to him; not links in an AI's note,
// which a page could have put there (they decide where a shopping run may go, agent/runner.js)
const taskLinks = (t) => (JSON.stringify([t.title, t.notes, t.reply, (Array.isArray(t.history) ? t.history : []).filter((h) => h && h.who === 'you'), t.options]).match(/https?:\/\/[^\s"'<>)\\]+/g) || []).slice(0, 40);
// how-tos: what worked on earlier, similar tasks (agent/howtos.js), shared between his computers (agent/learned-sync.js).
// One learned on a private task is marked, and a cloud lane (lane 'claude') is never shown it.
const howtos = require('./howtos');
const howtoFile = () => path.join(ctx.userData(), 'task-howtos.json');
function howtosFor(t, lane) { try { const all = howtos.load(howtoFile()); return howtos.forTask(lane === 'claude' ? howtos.open(all) : all, skillText(t), taskLinks(t)); } catch (e) { return []; } }
const isPrivate = (t) => { try { return !!require('./routing').privateMatch(t); } catch (e) { return true; } };
function learnHowto(t, text, urls, lane) {
  if (!text) return;
  try {
    const r = howtos.learn(howtos.load(howtoFile()), { task: t.title, text, urls, lane, today: dayKey(new Date()), priv: isPrivate(t) });
    if (!r) return;
    howtos.save(howtoFile(), r.list);
    agentLog((lane === 'local' ? 'local: ' : '') + 'learned a how-to for "' + String(t.title).slice(0, 50) + '"' + (r.replaced ? ' (replaced ' + r.replaced + ' older)' : ''));
    if (howtos.groups(r.list).length) setTimeout(() => ctx.compactHowtos(false).catch(() => {}), 30 * 1000);
  } catch (e) { agentLog('how-to not saved: ' + e.message); }
}
handle('howtos:list', () => howtos.load(howtoFile()).slice().reverse());
handle('howtos:delete', (_event, id) => {
  const list = howtos.load(howtoFile()), rest = list.filter((h) => h.id !== id);
  if (rest.length !== list.length) howtos.save(howtoFile(), rest);
  return rest.length !== list.length;
});
function siteNotesFor(urls, max = 3) { try { return siteNotes.forUrls(siteNotes.load(siteNoteDirs()), urls).slice(0, max); } catch (e) { return []; } }
// what a skill's pattern is tested against: only his words (title, replies, instructions), since
// Claude's own notes mention all sorts of things. A task that already has a cart is still an order
// however he words the follow-up ("add more protein"), so it keeps the shopping skill, and the
// groceries one when the cart holds food: the run rebuilds the cart and asks for his yes again.
function skillText(t) {
  const mine = (Array.isArray(t.history) ? t.history : []).filter((h) => h.who === 'you').slice(-2).map((h) => h.text || '');
  const cart = (Array.isArray(t.cart) ? t.cart : []).filter(Boolean);
  const order = !cart.length ? [] : ['(this task has a cart: order)'].concat(cart.some((it) => it.food) ? ['(groceries)'] : []);
  return [t.title, t.reply, t.notes, ...mine, ...order].filter(Boolean).join('\n');
}
/* The order so far, for whichever AI takes the task next (Claude, ChatGPT, Gemini, Lupa): the items he
   kept, with the size he switched to (cartPick), and the ones he took out (cartOff). null: no cart. */
function cartBrief(t) {
  const cart = (Array.isArray(t.cart) ? t.cart : []).filter((it) => it && it.name);
  if (!cart.length) return null;
  const off = Array.isArray(t.cartOff) ? t.cartOff : [], pick = t.cartPick && typeof t.cartPick === 'object' ? t.cartPick : {};
  const items = cart.filter((it) => !off.includes(it.name)).slice(0, 40).map((it) => {
    const op = pick[it.name] && Array.isArray(it.options) ? it.options.find((o) => o && o.name === pick[it.name]) : null;
    const s = op || it;
    return { name: s.name, qty: s.qty || undefined, price: s.price || undefined, url: s.url || undefined, swap: it.swap || undefined, food: typeof it.food === 'boolean' ? it.food : undefined };
  });
  const removed = cart.filter((it) => off.includes(it.name)).map((it) => it.name);
  return { items, removed: removed.length ? removed : undefined };
}
// an inbox run (agent/runner.js mailRun): internships, and tasks about his mailbox itself (agent/mail-mcp.js tools)
const MAILBOX_RE = /\b(inbox|gmail|outlook|unread|unsubscribe|my (e-?)?mails?|e-?mails? (from|about)|reply to|forward (the|this|that|my)|archive|label (my|the|these|all))\b/i;
function wantsInbox(t) { const s = String(t.title || ''); return !!t.useInbox || /\bintern(ship)?s?\b/i.test(s) || MAILBOX_RE.test(s); }
async function agentRow(suffix) { // a doc next to the agent list ({v, text}): ':prefs' or ':locked'
  const a = supabase.channel(readConfig());
  return a ? supabase.readText(a, suffix) : '';
}
// a preference an agent wants saved: {section, text} → "Section|text" (the renderer files it under that
// heading); a plain string still works. A list (e.g. a setup's answers) → a list of lines, up to 8
function prefLine(p) {
  if (!p) return null;
  if (Array.isArray(p)) { const l = p.slice(0, 8).map(prefLine).filter((x) => typeof x === 'string' && x); return l.length ? l : null; }
  if (typeof p === 'object') return p.text ? String(p.section || 'Other').replace(/[|\n]/g, ' ').slice(0, 40) + '|' + String(p.text).replace(/\n/g, ' ').slice(0, 200) : null;
  return String(p).replace(/\n/g, ' ').slice(0, 200);
}
// questions it wants him to tap through, one at a time (renderer/js/agent-ask.js):
// [{q, choices:[...], pick:'one'|'many', default, other}] → cleaned, or undefined
function cleanAsk(a) {
  if (!Array.isArray(a)) return undefined;
  const txt = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const out = a.slice(0, 12).map((x) => { // 12: the first grocery order's setup asks 11 (agent/skills/groceries.md)
    if (!x || typeof x !== 'object') return null;
    const q = txt(x.q || x.question, 200);
    const choices = (Array.isArray(x.choices) ? x.choices : []).map((c) => txt(c && typeof c === 'object' ? c.label : c, 80)).filter(Boolean).slice(0, 8);
    if (!q) return null;
    const many = x.pick === 'many';
    let def = (Array.isArray(x.default) ? x.default : x.default != null ? [x.default] : []).map((d) => txt(d, 80)).filter((d) => choices.includes(d));
    if (!many) def = def.slice(0, 1);
    return { q, choices, pick: many ? 'many' : 'one', default: def, other: x.other !== false || !choices.length };
  }).filter(Boolean);
  return out.length ? out : undefined;
}
// words it typed (or wrote) for him to post or send, waiting on his yes: shown in full on the task, where
// he can edit them before he says yes (renderer/js/agent-draft.js). {text, where}
function cleanDraft(d) {
  if (!d || typeof d !== 'object') return undefined;
  const text = String(d.text == null ? '' : d.text).replace(/\r\n/g, '\n').trim().slice(0, 20000);
  if (!text) return undefined;
  const where = String(d.where == null ? '' : d.where).replace(/\s+/g, ' ').trim().slice(0, 120);
  return where ? { text, where } : { text };
}
// notes it wants kept in his Notes tab (renderer/js/agent-results.js fileAgentNote): [{under, title, text}], up to 5.
// `under` = one of his groups or notes by name (or a new group); the page files it, so "added to your notes" is true
function cleanNotes(n) {
  const line = (x, max) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, max);
  const out = (Array.isArray(n) ? n : [n]).slice(0, 5).map((x) => {
    if (typeof x === 'string') x = { text: x };
    if (!x || typeof x !== 'object') return null;
    let title = line(x.title, 120);
    let text = String(x.text == null ? '' : x.text).replace(/\r\n/g, '\n').trim().slice(0, 8000);
    if (!title) { const i = text.indexOf('\n'); title = line(i < 0 ? text : text.slice(0, i), 120); text = i < 0 ? '' : text.slice(i + 1).trim(); }
    if (!title) return null;
    return { under: line(x.under || x.group, 60), title, text };
  }).filter(Boolean);
  return out.length ? out : undefined;
}
// the order it built, shown as cards he can deselect (renderer/js/grocery-list.js): [{name, qty, price, unit, image,
// swap, suggested, why, options: [{name, qty, price, unit, image, url}]}] — suggested = something new that goes with the rest, in the cart but unselected until he taps it
function cleanCart(c) {
  if (!Array.isArray(c)) return undefined;
  const txt = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const out = c.slice(0, 100).map((x) => {
    if (!x || typeof x !== 'object' || !txt(x.name, 120)) return null;
    const it = { name: txt(x.name, 120) };
    const q = Math.round(Number(x.qty)); if (q > 1 && q < 100) it.qty = q;
    if (txt(x.price, 20)) it.price = txt(x.price, 20);
    if (/^https:\/\//i.test(String(x.image || ''))) it.image = String(x.image).slice(0, 500);
    if (/^https:\/\//i.test(String(x.url || ''))) it.url = String(x.url).slice(0, 500); // its product page: where the app finds a picture if it has none
    if (txt(x.unit, 20)) it.unit = txt(x.unit, 20); // unit price ("$0.12/oz"), so he sees it's the best deal
    if (txt(x.swap, 120)) it.swap = txt(x.swap, 120);
    if (x.suggested) it.suggested = true; // an idea for the week: starts unselected
    if (typeof x.food === 'boolean') it.food = x.food; // eaten or drunk: into the Kitchen pantry once it's bought (grocery-list.js keepLastOrder)
    if (txt(x.why, 100)) it.why = txt(x.why, 100); // what an idea goes with, or why this size/brand was picked
    // the other sizes/brands it found for this item: he can switch to one on the card before checkout
    const opts = (Array.isArray(x.options) ? x.options : []).slice(0, 6).map((o) => {
      if (!o || typeof o !== 'object' || !txt(o.name, 120) || txt(o.name, 120) === it.name) return null;
      const op = { name: txt(o.name, 120) };
      const oq = Math.round(Number(o.qty)); if (oq > 1 && oq < 100) op.qty = oq; // its own count (one 18 ct vs two dozen)
      if (txt(o.price, 20)) op.price = txt(o.price, 20);
      if (txt(o.unit, 20)) op.unit = txt(o.unit, 20);
      if (/^https:\/\//i.test(String(o.image || ''))) op.image = String(o.image).slice(0, 500);
      if (/^https:\/\//i.test(String(o.url || ''))) op.url = String(o.url).slice(0, 500);
      return op;
    }).filter(Boolean);
    if (opts.length) it.options = opts;
    return it;
  }).filter(Boolean);
  return out.length ? out : undefined;
}
/* Orders he placed himself that a run found in his store account's order history (the groceries skill's
   "Orders he placed himself"): [{store, id, date, total, items: [{name, qty, price, image, url, food}]}].
   The app puts their food into the Kitchen pantry, once per order (renderer/js/grocery-list.js stockOrdered) */
function cleanOrdered(list) {
  if (!Array.isArray(list)) return undefined;
  const txt = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
  const out = list.slice(0, 6).map((o) => {
    if (!o || typeof o !== 'object' || !txt(o.store, 40)) return null;
    const items = cleanCart(o.items);
    if (!items) return null;
    const ord = { store: txt(o.store, 40), items: items.map((it) => ({ name: it.name, qty: it.qty, price: it.price, image: it.image, url: it.url, food: it.food })) };
    if (txt(o.id, 60)) ord.id = txt(o.id, 60);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(o.date || ''))) ord.date = String(o.date);
    const total = Number(String(o.total == null ? '' : o.total).replace(/[^0-9.]/g, ''));
    if (total > 0 && total < 100000) ord.total = Math.round(total * 100) / 100;
    return ord;
  }).filter(Boolean);
  return out.length ? out : undefined;
}
/* The items in an answer that came without a picture but have a product page to take one from (runner.js
   fills them in): the cart, each other size/brand on its menu, the look-at cards, and each item of an order
   he placed himself (so what goes into the Kitchen pantry has its picture). An order item with a page is on
   the list even when it came with a picture: read off an order history page, that picture can be the row
   next to it (the tuna showing the potatoes), and the page's own picture is the item's. At most 80. */
function missingPictures(u) {
  const ordered = [].concat(...(u.ordered || []).map((o) => o.items || [])).filter((it) => it && it.url);
  const rest = [].concat(u.cart || [], ...(u.cart || []).map((it) => it.options || []), u.cards || [])
    .filter((it) => it && !it.image && it.url);
  return ordered.concat(rest).slice(0, 80);
}
/* Pictures and pages that are the store's, not the item's: a logo, or the same picture (or the same page, such
   as the store's front page) on items with different names. They come off, so each card gets its own picture
   by name (picturesByName) instead of a wall of store logos. runner.js runs this before the product pages are
   asked and again after: a store's front page gives its logo as its preview picture. Sizes of one product
   ("Eggs, 12 ct", "Eggs, 18 ct") may share a picture. */
const STORE_LOGO = /\/logos?\/|[-_/]logo[-_.]/i;
function dropSharedPictures(u) {
  const all = [].concat(u.cart || [], ...(u.cart || []).map((it) => (it && it.options) || []), u.cards || [],
    ...(u.ordered || []).map((o) => (o && o.items) || [])).filter(Boolean);
  const product = (it) => String(it.name || '').split(',')[0].trim().toLowerCase();
  for (const key of ['image', 'url']) {
    const used = {};
    all.forEach((it) => { if (it[key]) (used[it[key]] = used[it[key]] || new Set()).add(product(it)); });
    all.forEach((it) => { if (it[key] && (used[it[key]].size > 1 || (key === 'image' && STORE_LOGO.test(it[key])))) delete it[key]; });
  }
  return u;
}
/* What still has no picture once the product pages were asked, in a grocery cart (one whose items are marked
   food or not): the AI read names and prices off the cart and sent no links, or a page had no picture. Each
   gets the closest product from the store's search by name (runner.js, previews.js namePicture), so the
   name to search is the item without its size or notes ("Ground Turkey (93% lean), 19.2 oz" → "Ground
   Turkey"). Things that aren't food are left as they are: the search is a grocery store's.
   → [{item, name}], at most 60 */
function picturesByName(u) {
  const cart = (u.cart || []).filter(Boolean);
  if (!cart.some((it) => typeof it.food === 'boolean')) return [];
  const food = cart.filter((it) => it.food !== false);
  return food.concat(...food.map((it) => it.options || []))
    .filter((it) => it && !it.image)
    .map((item) => ({ item, name: String(item.name || '').split(',')[0].replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() }))
    .filter((p) => p.name).slice(0, 60);
}
/* The same claim when the list is end-to-end encrypted (a.v2): the server can't read the task, so the worker
   opens the list, stamps the task and writes it back compare-and-swap. Two workers racing both read the same
   version, and the database takes only the first write back (sync_put's p_prev), so still only one wins.
   true = won, false = taken or changed, null = server unreachable. */
async function claimSealed(a, id, worker, lane) {
  try {
    const row = await supabase.readRow(a, '');
    const tasks = row && row.doc && Array.isArray(row.doc.tasks) ? row.doc.tasks : null;
    const t = tasks && tasks.find((x) => x.id === id);
    if (!t || t.done || (t.status || 'queued') !== 'queued' || (t.lane && t.lane !== lane)) return false;
    const now = Date.now();
    const doc = Object.assign({}, row.doc, { tasks: tasks.map((x) => (x.id === id
      ? Object.assign({}, x, { status: 'working', lane, claimedBy: worker.slice(0, 60), claimedAt: now, updatedAt: now }) : x)) });
    return await supabase.writeRow(a, '', doc, row.updated_at);
  } catch (e) { return null; }
}
/* the lane a claim names: the server only lets a lane claim a task saved with that lane (or none). A task saved
   on Claude that the app moves to the local model itself (a #legion title, his Finance, a private word:
   routing.js laneOf) is claimed under the lane it's saved with, or nobody could ever take it. Still atomic.
   The other way only for a study plan the cloud AIs take while Lupa is off (agent/study-plan.js): no other
   task on the local model's lane is ever claimed by Claude */
const claimLane = (t, lane) => (lane === 'local' && t && t.lane === 'claude' ? 'claude'
  : lane === 'claude' && t && t.lane === 'local' && !t.financeSeen && require('./study-plan').isStudy(t) ? 'local' : lane);
const CLAIM_WAITS = [1000, 2000, 5000];
// claim on the server first (atomic: only one worker can win a queued task) → the tasks we may run
async function claimAgentTasks(tasks, lane = 'claude') {
  const a = supabase.channel(readConfig());
  if (!a) return tasks;
  const worker = (lane === 'local' ? 'relay@' : 'claude@') + os.hostname();
  const won = [];
  for (const t of tasks) {
    let ok = null;
    const as = claimLane(t, lane);
    for (let i = 0; i < 4 && ok !== true; i++) { // our own reply may still be uploading: try a few times, soon at first
      if (i) await new Promise((r) => setTimeout(r, CLAIM_WAITS[i - 1]));
      if (a.v2) { ok = await claimSealed(a, t.id, worker, as); if (ok === null) break; continue; }
      try {
        const r = await fetch(supabase.base(a) + '/rpc/agent_claim_task', {
          method: 'POST', headers: supabase.headers(a, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ p_sync_key: a.syncKey, p_task_id: t.id, p_worker: worker, p_lane: as }), signal: AbortSignal.timeout(10000) });
        ok = r.ok ? (await r.json()) === true : null;
      } catch (e) { ok = null; }
      if (ok === null) break; // server unreachable: nobody else can claim it either — go ahead
    }
    if (ok === false) agentLog('claim: ' + t.id.slice(0, 8) + ' is taken or changed, skipping');
    else won.push(t);
  }
  return won;
}

// the task's latest note, for a cloud AI's brief (runner.js): not when the local model wrote it (the same rule as its
// lines in the conversation there: they can carry what it filled from the Locked profile or read in Finance)
function briefNote(t) {
  const last = (Array.isArray(t.history) ? t.history : []).filter((h) => h && h.who === 'claude').slice(-1)[0];
  return last && last.lane === 'local' ? null : t.note || null;
}
module.exports = { init, handlers, briefNote, wantsCalendar, calendarForAgent, loadSkills, wantsNearby, siteNoteDirs, taskLinks, howtos, howtoFile, howtosFor, learnHowto,
  siteNotesFor, skillText, cartBrief, wantsInbox, agentRow, prefLine, cleanAsk, cleanCart, cleanOrdered, cleanDraft, cleanNotes, claimAgentTasks, claimLane, missingPictures, picturesByName, dropSharedPictures };
