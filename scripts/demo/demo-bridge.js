/* The demo's stand-in for the desktop bridge (preload.js): made-up tasks, a made-up bank, and an Agent run that
   plays itself out. scripts/demo/build.js copies the renderer and loads this ahead of the app's own scripts, so
   the page thinks it's inside the app. Nothing here touches the real app: no file, no key, no network.
   Everything in it is invented demo data. */
(function () {
  'use strict';
  const DAY = 86400000;
  const now = Date.now();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const ymd = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const inDays = function (n) { const d = new Date(today); d.setDate(d.getDate() + n); return ymd(d); };
  let seed = 7;
  const rnd = function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const between = function (a, b) { return Math.round((a + rnd() * (b - a)) * 100) / 100; };
  const pick = function (l) { return l[Math.floor(rnd() * l.length)]; };
  let n = 0;
  // not 'demo-': that prefix is the welcome card's example to-dos (demo.js), which get a "Remove the examples" bar
  const id = function () { return 'sample-' + (++n); };

  /* ── the lists ── */
  const task = function (title, extra) {
    return Object.assign({ id: id(), title: title, done: false, due: null, dueTime: null, tag: null, ws: 'personal', subs: [], googleEventId: null, created: now - 3 * DAY, updatedAt: now - 3 * DAY }, extra || {});
  };
  const said = function (who, text, ago) { return { who: who, text: text, at: now - ago }; };
  const FLIGHT = 'Cheapest nonstop is $212 on Frontier (carry-on extra), or $248 on United with a carry-on included. Book the United one?';
  const VACUUM = 'Short version: the Roborock Q5 Pro ($279) is the best of the three. Strongest suction, the only one with a mop, and the app works without an account. The Eufy 11S ($149) is the quiet budget pick; skip the iLife, its reviews mention it getting stuck.';
  const tasks = [
    task('Pick up the dry cleaning', { due: inDays(0), dueTime: '17:30' }),
    task('Call the dentist about Thursday', { due: inDays(1), tag: 'health' }),
    // a repeating to-do and its streak (recur.js): ticked off on time 6 days running
    task('Water the plants', { due: inDays(0), recur: { every: 'day', dom: today.getDate(), series: 'sample-plants', streak: 6, best: 9 } }),
    task('Birthday card for Mom', { due: inDays(5), tag: 'family', subs: [{ id: id(), title: 'Buy a card', done: true, due: null }, { id: id(), title: 'Post it by Friday', done: false, due: null }] }),
    task('Renew the car registration', { due: inDays(8) }),
    task('Book the campsite for Thanksgiving weekend', { tag: 'trip' }),
    task('Return the library books', { done: true, doneAt: now - DAY, due: inDays(-1) }),
    task('Find the cheapest round-trip flight to Denver, Nov 14–17', { ws: 'agent', status: 'needs-you', created: now - 2 * DAY, note: FLIGHT, history: [said('claude', FLIGHT, 2 * 3600000)] }),
    task('Compare three robot vacuums under $300', { ws: 'agent', status: 'done', created: now - 4 * DAY, note: VACUUM, history: [said('claude', VACUUM, 26 * 3600000)] }),
    task('Summarize this week’s tech news in 5 bullets', { ws: 'agent', status: 'queued', created: now - 3600000, history: [] }),
    task('Problem set 4', { ws: 'school', kind: 'regular', tag: 'MATH 221', due: inDays(2) }),
    task('Reading response: chapters 5–6', { ws: 'school', kind: 'regular', tag: 'ENGL 110', due: inDays(4) }),
    task('Lab report 3: pendulum', { ws: 'school', kind: 'regular', tag: 'PHYS 150', due: inDays(1), dueTime: '23:59', subs: [{ id: id(), title: 'Graph the data', done: true, due: null }, { id: id(), title: 'Write the discussion', done: false, due: null }] }),
    task('Midterm: MATH 221', { ws: 'school', kind: 'regular', tag: 'MATH 221', due: inDays(9), dueTime: '09:30' }),
    task('Discussion post: week 12', { ws: 'school', kind: 'regular', tag: 'ENGL 110', due: inDays(6) }),
    task('Quiz 7', { ws: 'school', kind: 'regular', tag: 'PHYS 150', done: true, doneAt: now - DAY, due: inDays(-1) }),
    task('Send the Q4 numbers to Priya', { ws: 'work', due: inDays(1), dueTime: '11:00' }),
    task('Update the shift schedule for December', { ws: 'work', due: inDays(3), tag: 'front desk' }),
    task('Order more printer paper', { ws: 'work', tag: 'front desk' }),
    task('Training video: new checkout system', { ws: 'work', due: inDays(7) }),
    task('Ask about holiday hours', { ws: 'work', done: true, doneAt: now - 2 * DAY })
  ];
  // the last grocery order, 15 days ago: the 2-week timer (grocery-list.js runGroceryTimer) opens the next one from its list
  const LAST = now - 15 * DAY, lastDay = ymd(new Date(LAST));
  tasks.push(task('Groceries', { ws: 'agent', status: 'done', done: true, doneAt: LAST, created: LAST - 3600000, updatedAt: LAST,
    list: ['Whole milk', 'Eggs', 'Bananas', 'Chicken thighs', 'Jasmine rice', 'Baby spinach', 'Ground coffee'].map(function (name) { return { name: name, every: 2, last: lastDay, out: false }; }),
    history: [said('sys', '2-week grocery order', 15 * DAY + 3600000), said('claude', 'Order placed: Walmart order 200013-8810, pickup 10–11am, $31.87.', 15 * DAY)] }));
  const doc = { v: 1, tasks: tasks, tombstones: [], ideas: null, hours: null };

  /* ── Health: two weeks of a phone's daily totals, two goals ticked off from them, and a Food plan ── */
  tasks.push(task('Walk 8,000 steps', { tag: 'health', created: now - 20 * DAY }), task('Sleep 7 hours', { tag: 'health', created: now - 20 * DAY }));
  const days = {};
  for (let i = 13; i >= 0; i--) {
    const d = { at: now - i * DAY, steps: Math.round(between(5200, 11800)), exerciseMin: Math.round(between(12, 55)), sleepMin: Math.round(between(380, 480)),
      restHr: Math.round(between(56, 63)), activeKcal: Math.round(between(280, 620)), weightKg: Math.round(between(78.2, 79.4) * 10) / 10,
      food: { kcal: Math.round(between(1900, 2400)), protein: Math.round(between(110, 160)), carbs: Math.round(between(190, 260)), fat: Math.round(between(55, 80)) },
      from: { steps: ['Samsung Health'], exercise: ['Strava'], sleep: ['Samsung Health'] } };
    if (i % 2 === 0) d.workouts = [{ type: i % 4 === 0 ? 'run' : 'strength', name: i % 4 === 0 ? 'Morning run' : 'Upper body', at: '07:10', min: i % 4 === 0 ? 32 : 45, distM: i % 4 === 0 ? 5100 : undefined, kcal: i % 4 === 0 ? 340 : 260, from: 'Strava' }];
    days[inDays(-i)] = d;
  }
  days[inDays(0)].steps = 8432; days[inDays(0)].sleepMin = 446; days[inDays(0)].at = now - 40 * 60000;
  doc.health = { days: days };
  try { localStorage.setItem('health.macros.v1', JSON.stringify({ kcal: 2200, protein: 150, carbs: 230, fat: 70, span: 'month', from: inDays(-6), until: inDays(23), at: now - 6 * DAY })); } catch (e) {}

  /* ── Notes: a board of cards in three groups ── */
  const card = function (text, group, extra) { return Object.assign({ id: id(), text: text, group: group, order: n, updatedAt: now - 2 * DAY }, extra || {}); };
  doc.ideas = {
    inbox: { name: 'Unsorted', color: 'plain', order: -1, updatedAt: 0 },
    groups: [{ id: 'g-gifts', name: 'Gift ideas', color: 'pink', order: 0 }, { id: 'g-trip', name: 'Denver trip', color: 'blue', order: 1 }, { id: 'g-home', name: 'Apartment', color: 'green', order: 2 }],
    cards: [
      card('Mom: the blue scarf from the market on 5th', 'g-gifts', { pinned: now - DAY }),
      card('Sam: a good chef’s knife, under $60', 'g-gifts'),
      card('Dad: the biography he mentioned, about the Apollo program', 'g-gifts'),
      card('Red Rocks: check the concert calendar for Nov 15', 'g-trip'),
      card('Ask Jess for her coffee place near Union Station', 'g-trip'),
      card('Packing list', 'g-trip', { sections: [{ id: id(), title: '', body: 'Warm jacket, hiking boots, charger, the good camera' }] }),
      card('Measure the window for blinds: 34 x 60?', 'g-home'),
      card('Landlord: the kitchen faucet drips again', 'g-home'),
      card('A podcast about how bridges are built', ''),
      card('Try the Thai place that opened on Main', '')
    ],
    tombstones: []
  };

  /* ── Hours: two weeks of a part-time job and study time, the older week turned in ── */
  const hourEntries = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i); const wd = d.getDay();
    if (wd === 2 || wd === 4 || wd === 6) hourEntries.push({ id: id(), date: ymd(d), kind: 'work', hours: wd === 6 ? 6 : 4.5, note: wd === 6 ? 'Front desk, Saturday shift' : 'Front desk', updatedAt: d.getTime(), turnedIn: i > 6 ? now - 5 * DAY : undefined });
    if (wd === 1 || wd === 3) hourEntries.push({ id: id(), date: ymd(d), kind: 'school', hours: 2, note: wd === 1 ? 'Library, problem sets' : 'Study group', updatedAt: d.getTime() });
  }
  doc.hours = { entries: hourEntries.map(function (e) { if (e.turnedIn === undefined) delete e.turnedIn; return e; }), tombstones: [] };

  /* ── the Calendar tab: two made-up calendars and this week's events ── */
  const CALS = [{ ref: 'demo|personal', name: 'Personal', color: '#2742C8', canWrite: true, canEdit: true, account: 'demo', provider: 'google', primary: true, shown: true },
    { ref: 'demo|work', name: 'Work', color: '#1E8E5A', canWrite: true, canEdit: true, account: 'demo', provider: 'google', primary: false, shown: true }];
  const at = function (dayOff, hh, mm) { const d = new Date(today); d.setDate(d.getDate() + dayOff); d.setHours(hh, mm || 0, 0, 0); return d.toISOString(); };
  const ev = function (ref, title, dayOff, h1, m1, h2, m2, where) { return { id: id(), ref: ref, title: title, allDay: false, start: at(dayOff, h1, m1), end: at(dayOff, h2, m2), where: where || '', notes: '', recurring: false, ours: false, invite: null, canEdit: true }; };
  const calEvents = [];
  for (let off = -7; off <= 14; off++) {
    const d = new Date(today); d.setDate(d.getDate() + off); const wd = d.getDay();
    if (wd === 2 || wd === 4) calEvents.push(ev('demo|work', 'Front desk shift', off, 13, 0, 17, 30, 'Riverside Library'));
    if (wd === 6) calEvents.push(ev('demo|work', 'Front desk shift', off, 10, 0, 16, 0, 'Riverside Library'));
    if (wd === 1 || wd === 3 || wd === 5) calEvents.push(ev('demo|personal', 'MATH 221', off, 9, 30, 10, 45, 'Hall B, room 204'));
    if (wd === 2 || wd === 4) calEvents.push(ev('demo|personal', 'ENGL 110', off, 11, 0, 12, 15, 'Hall A, room 12'));
    if (wd === 1 || wd === 3) calEvents.push(ev('demo|personal', 'Gym', off, 7, 0, 8, 0));
  }
  calEvents.push(ev('demo|personal', 'Dentist', 1, 15, 0, 16, 0, 'Maple Dental'), ev('demo|personal', 'Dinner with Sam', 2, 19, 0, 21, 0, 'Luca’s'),
    ev('demo|personal', 'Study group', 0, 18, 0, 19, 30, 'Library, 3rd floor'));
  calEvents.push({ id: id(), ref: 'demo|personal', title: 'Mom’s birthday', allDay: true, start: inDays(5), end: inDays(6), where: '', notes: '', recurring: false, ours: false, invite: null, canEdit: true });

  /* ── Group: a made-up group of three, kept only in this page's cache (family.js FAM_CACHE_KEY), with no group
     key, so nothing syncs ── */
  const rec = function (o) { return Object.assign({ created: now - 6 * DAY, updatedAt: now - DAY }, o); };
  try {
    localStorage.setItem('tasks.family.v1', JSON.stringify({ me: 'p-alex', doc: { v: 1,
      people: [rec({ id: 'p-alex', name: 'Alex', owner: true }), rec({ id: 'p-jordan', name: 'Jordan' }), rec({ id: 'p-riley', name: 'Riley' })],
      lists: [rec({ id: 'l-groc', name: 'Groceries' }), rec({ id: 'l-house', name: 'House' })],
      items: [rec({ id: 'i1', list: 'l-groc', text: 'Oat milk', by: 'p-jordan' }), rec({ id: 'i2', list: 'l-groc', text: 'Paper towels', by: 'p-riley' }),
        rec({ id: 'i3', list: 'l-groc', text: 'Lemons', by: 'p-alex' }), rec({ id: 'i4', list: 'l-groc', text: 'Coffee filters', by: 'p-jordan', done: true }),
        rec({ id: 'i5', list: 'l-house', text: 'Replace the hallway bulb', by: 'p-riley' }), rec({ id: 'i6', list: 'l-house', text: 'Take the recycling out Thursday', by: 'p-alex' })],
      offers: [rec({ id: 'o1', from: 'p-jordan', to: 'p-riley', title: 'Pick up the cake for Saturday', due: inDays(3), answer: 'added', answeredAt: now - DAY }),
        rec({ id: 'o2', from: 'p-alex', to: 'p-jordan', title: 'Book the campsite for Thanksgiving weekend', due: inDays(5) })],
      tombstones: [] } }));
  } catch (e) {}

  /* ── the bank: five months of made-up transactions ── */
  const txs = { chk: [], sav: [], card: [], brk: [] };
  const add = function (acct, daysAgo, amount, description, extra) {
    if (daysAgo < 0) return;
    const d = new Date(today); d.setDate(d.getDate() - daysAgo); d.setHours(9 + Math.floor(rnd() * 9), Math.floor(rnd() * 60));
    txs[acct].push(Object.assign({ id: acct + '-' + txs[acct].length, posted: Math.floor(d.getTime() / 1000), amount: amount, description: description, pending: false }, extra || {}));
  };
  const monthly = function (acct, day, amount, description, months) {
    for (let m = 0; m < (months || 6); m++) {
      const d = new Date(today.getFullYear(), today.getMonth() - m, day);
      const ago = Math.round((today - d) / DAY);
      if (ago < 0) continue;
      add(acct, ago, typeof amount === 'function' ? amount(m) : amount, description);
    }
  };
  const SPAN = 170;
  monthly('chk', 1, 2150, 'ACME CORP PAYROLL DIRECT DEP');
  monthly('chk', 15, 2150, 'ACME CORP PAYROLL DIRECT DEP');
  monthly('chk', 1, -1450, 'OAKWOOD APARTMENTS RENT');
  monthly('chk', 2, -500, 'ONLINE TRANSFER TO SAVINGS');
  monthly('chk', 5, -112.4, 'GEICO INSURANCE');
  monthly('chk', 12, -85, 'VERIZON WIRELESS');
  monthly('chk', 18, -70, 'XFINITY INTERNET');
  monthly('chk', 20, -24.99, 'PLANET FITNESS');
  monthly('chk', 25, -400, 'CREDIT CARD PAYMENT CHASE');
  for (let d = 2; d < SPAN; d += 6 + Math.floor(rnd() * 3)) add('chk', d, -between(58, 112), pick(['WALMART SUPERCENTER', 'TRADER JOE’S', 'WALMART SUPERCENTER']));
  for (let d = 4; d < SPAN; d += 9 + Math.floor(rnd() * 4)) add('chk', d, -between(36, 54), 'SHELL OIL');
  const ODD = ['TARGET', 'HOME DEPOT', 'CVS PHARMACY', 'USPS', 'BEST BUY', 'IKEA', 'REI', 'PETCO'];
  for (let d = 7, i = 0; d < SPAN; d += 20 + Math.floor(rnd() * 12), i++) add('chk', d, -between(20, 140), ODD[i % ODD.length]);
  monthly('sav', 2, 500, 'ONLINE TRANSFER FROM CHECKING');
  monthly('sav', 28, function () { return between(37, 43); }, 'INTEREST PAID');
  monthly('card', 8, function (m) { return m < 2 ? -17.99 : -15.49; }, 'NETFLIX.COM');
  monthly('card', 3, -11.99, 'SPOTIFY USA');
  monthly('card', 27, function (m) { return -[23.6, 19.1, 27.4, 17.8, 25.9, 21.2][m]; }, 'INTEREST CHARGE PURCHASE'); // varies, so it isn't taken for a subscription
  monthly('card', 25, 400, 'PAYMENT THANK YOU');
  for (let d = 1; d < SPAN; d += 5 + Math.floor(rnd() * 4)) add('card', d, -between(12, 64), 'AMAZON MKTPLACE PMTS', { bank: 'AMZN Mktp US*' + Math.floor(100000 + rnd() * 899999) });
  for (let d = 3; d < SPAN; d += 4 + Math.floor(rnd() * 4)) add('card', d, -between(14, 46), pick(['CHIPOTLE', 'SWEETGREEN', 'DOORDASH', 'PANERA BREAD', 'THAI BASIL']));
  for (let d = 1; d < SPAN; d += 3 + Math.floor(rnd() * 3)) add('card', d, -between(4.5, 7.25), 'STARBUCKS');
  monthly('brk', 10, -500, 'BUY VTI VANGUARD TOTAL STOCK');
  monthly('brk', 22, function () { return between(44, 58); }, 'DIVIDEND VTI', 6);
  txs.brk = txs.brk.filter(function (t) { return t.description !== 'DIVIDEND VTI' || rnd() < 0.4; });
  Object.keys(txs).forEach(function (k) { txs[k].sort(function (a, b) { return b.posted - a.posted; }); });
  const holdings = [
    { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF', shares: 45, value: 13455, cost: 11520, type: 'ETF' },
    { symbol: 'AAPL', name: 'Apple Inc.', shares: 25, value: 6712.5, cost: 4380, type: 'Stock', sector: 'Technology', industry: 'Consumer Electronics' },
    { symbol: 'NVDA', name: 'NVIDIA Corporation', shares: 20, value: 3684, cost: 1890, type: 'Stock', sector: 'Technology', industry: 'Semiconductors' },
    { symbol: 'MSFT', name: 'Microsoft Corporation', shares: 12, value: 5078.4, cost: 3960, type: 'Stock', sector: 'Technology', industry: 'Software' }
  ];
  const accounts = [
    { id: 'chk', name: 'Total Checking', org: 'Chase', currency: 'USD', balance: 3412.57, available: 3412.57, balanceDate: Math.floor(now / 1000), transactions: txs.chk, holdings: [] },
    { id: 'sav', name: 'Online Savings', org: 'Ally', currency: 'USD', balance: 12840.22, available: null, balanceDate: Math.floor(now / 1000), transactions: txs.sav, holdings: [] },
    { id: 'card', name: 'Sapphire Preferred', org: 'Chase', currency: 'USD', balance: -1238.4, available: 8761.6, balanceDate: Math.floor(now / 1000), transactions: txs.card, holdings: [] },
    { id: 'brk', name: 'Brokerage', org: 'Fidelity', currency: 'USD', balance: 28929.9, available: null, balanceDate: Math.floor(now / 1000), transactions: txs.brk, holdings: holdings.map(function (h) { return { symbol: h.symbol, name: h.name, shares: h.shares, value: h.value, cost: h.cost }; }) }
  ];
  // a year of prices for each holding: a random walk that ends at today's value
  const walk = function (end, days, drift) {
    const out = []; let v = end;
    for (let i = 0; i <= days; i++) out.push(v);
    for (let i = days - 1; i >= 0; i--) { v = v / (1 + drift / days + (rnd() - 0.5) * 0.03); out[i] = v; }
    return out.map(function (x, i) { return [today.getTime() - (days - i) * DAY, Math.round(x * 100) / 100]; });
  };
  // a row's days are the share price; the summary's days are what the whole lot was worth
  const rows = holdings.map(function (h) {
    const price = Math.round(h.value / h.shares * 100) / 100;
    const days = walk(price, 365, h.symbol === 'NVDA' ? 0.6 : 0.18);
    const changePct = between(-1.8, 2.4);
    return Object.assign({}, h, { price: price, live: true, changePct: changePct, change: Math.round(h.value * changePct / 100 * 100) / 100, gain: Math.round((h.value - h.cost) * 100) / 100, days: days });
  });
  const total = rows.reduce(function (s, r) { return s + r.value; }, 0), change = rows.reduce(function (s, r) { return s + r.change; }, 0);
  const stocks = { held: rows.length, rows: rows, total: Math.round(total * 100) / 100, change: Math.round(change * 100) / 100, changePct: Math.round(change / (total - change) * 10000) / 100,
    gain: rows.reduce(function (s, r) { return s + r.gain; }, 0), at: now, days: rows[0].days.map(function (p, i) { return [p[0], Math.round(rows.reduce(function (s, r) { return s + r.days[i][1] * r.shares; }, 0) * 100) / 100]; }) };
  const kinds = {};

  /* ── the Agent run that plays itself out: a grocery order, then its placing after the yes ── */
  const listeners = {};
  const on = function (name) { return function (cb) { (listeners[name] = listeners[name] || []).push(cb); }; };
  const emit = function (name, p) { (listeners[name] || []).forEach(function (cb) { try { cb(p); } catch (e) { console.error(e); } }); };
  const staged = {};
  // the pictures: free photos from Wikimedia Commons, loaded from there (milk, eggs: public domain; bananas: CC0;
  // chicken, spinach: CC BY 3.0; rice: CC BY-SA 3.0; coffee: CC BY 4.0; each file's page names its author)
  const pic = function (file) { return 'https://commons.wikimedia.org/wiki/Special:FilePath/' + file + '?width=330'; };
  // his usual items (bought 2 weeks ago), then two ideas for the week, off until he taps them; eggs, milk and coffee
  // have other sizes and brands in their menu
  const cart = [
    { name: 'Great Value Whole Milk, 1 gal', qty: 1, price: '$3.48', url: 'https://www.walmart.com/ip/10450114', image: pic('Square_milk_jug_side.JPG'), food: true,
      options: [{ name: 'Great Value Whole Milk, half gal', price: '$2.28', url: 'https://www.walmart.com/ip/10450115', image: pic('Square_milk_jug_side.JPG') }] },
    { name: 'Large Grade A Eggs, 18 ct', qty: 1, price: '$4.12', url: 'https://www.walmart.com/ip/172844767', image: pic('6-Pack-Chicken-Eggs.jpg'), food: true,
      options: [{ name: 'Large Grade A Eggs, 12 ct', price: '$2.87', url: 'https://www.walmart.com/ip/145051970', image: pic('6-Pack-Chicken-Eggs.jpg') }, { name: 'Eggland’s Best Large Eggs, 12 ct', price: '$4.47', url: 'https://www.walmart.com/ip/10535114', image: pic('6-Pack-Chicken-Eggs.jpg') }] },
    { name: 'Bananas, about 3 lb', qty: 1, price: '$1.62', unit: '$0.54/lb', url: 'https://www.walmart.com/ip/44390948', image: pic('Bunch_of_bananas_on_sale.jpg'), food: true },
    { name: 'Chicken Thighs, bone-in, 2.3 lb', qty: 1, price: '$7.59', url: 'https://www.walmart.com/ip/27935840', image: pic('Raw_chicken_thighs.jpg'), food: true },
    { name: 'Jasmine Rice, 5 lb', qty: 1, price: '$6.98', url: 'https://www.walmart.com/ip/10315695', image: pic('Thai_jasmine_rice_uncooked.jpg'), food: true },
    { name: 'Baby Spinach, 10 oz', qty: 1, price: '$3.24', url: 'https://www.walmart.com/ip/44391185', image: pic('Spinach_leaves.jpg'), food: true },
    { name: 'Café Bustelo Ground Coffee, 10 oz', qty: 1, price: '$5.48', url: 'https://www.walmart.com/ip/10291331', image: pic('Grounded_coffee_beans_in_white_bowl.png'), food: true,
      options: [{ name: 'Folgers Classic Roast, 25.9 oz', price: '$9.97', url: 'https://www.walmart.com/ip/10312256', image: pic('Grounded_coffee_beans_in_white_bowl.png') }] },
    { name: 'Hass Avocados, 4 ct', qty: 1, price: '$3.97', url: 'https://www.walmart.com/ip/51259211', image: pic('Avocado_Hass_-_single_and_halved.jpg'), food: true, suggested: true, why: 'goes with the chicken and rice' },
    { name: 'Broccoli Crowns, about 1 lb', qty: 1, price: '$1.94', url: 'https://www.walmart.com/ip/44390944', image: pic('Broccoli_and_cross_section_edit.jpg'), food: true, suggested: true, why: 'a second vegetable for the week' }
  ];
  // the Kitchen tab: the pantry the last order filled (with its pictures) and a few things bought elsewhere, and
  // three recipes made from it
  const pantry = [['Whole milk', 0.5, 'gal', 'Square_milk_jug_side.JPG'], ['Eggs', 7, '', '6-Pack-Chicken-Eggs.jpg'], ['Bananas', 2, '', 'Bunch_of_bananas_on_sale.jpg'],
    ['Chicken thighs', 1.2, 'lb', 'Raw_chicken_thighs.jpg'], ['Jasmine rice', 3, 'lb', 'Thai_jasmine_rice_uncooked.jpg'], ['Baby spinach', 4, 'oz', 'Spinach_leaves.jpg'],
    ['Ground coffee', 4, 'oz', 'Grounded_coffee_beans_in_white_bowl.png'], ['Olive oil'], ['Garlic', 1, 'head'], ['Yellow onions', 2], ['Soy sauce'], ['Spaghetti', 1, 'lb'], ['Cheddar cheese', 6, 'oz']];
  doc.kitchen = {
    items: pantry.map(function (p) { const it = { id: id(), name: p[0], qty: p[1] == null ? null : p[1], unit: p[2] || '', updatedAt: LAST }; if (p[3]) it.image = pic(p[3]); return it; }),
    recipes: [
      { id: id(), name: 'Chicken and rice with spinach', liked: true, planned: true, made: [inDays(-9), inDays(-2)], servings: 4, updatedAt: LAST,
        ingredients: ['1.5 lb chicken thighs', '2 cups jasmine rice', '4 oz baby spinach', '2 cloves garlic', '1 tbsp soy sauce'] },
      { id: id(), name: 'Spinach omelette', liked: true, made: [inDays(-4)], servings: 1, updatedAt: LAST, ingredients: ['3 eggs', '1 oz baby spinach', '1 oz cheddar cheese'] },
      { id: id(), name: 'Garlic spaghetti', made: [], servings: 2, updatedAt: LAST, ingredients: ['8 oz spaghetti', '4 cloves garlic', '3 tbsp olive oil'] }
    ],
    tombstones: []
  };
  const stage = function (t) {
    if (!/grocer/i.test(t.title)) return;
    const step = staged[t.id] || 0;
    if (step === 0 && !t.reply) {
      staged[t.id] = 1;
      setTimeout(function () { emit('agent:working', [t.id]); }, 900);
      setTimeout(function () {
        emit('agent:results', [{ id: t.id, status: 'needs-you', cart: cart,
          note: 'Your usual 7 are in stock at the Walmart Supercenter on Ridge Rd, for pickup tomorrow between 10 and 11am: $32.51, no substitutions. Two ideas for the week are at the end. Reply **yes** and I’ll place the order.' }]);
      }, 3800);
    } else if (step === 1 && /yes/i.test(t.reply || '')) {
      staged[t.id] = 2;
      const kept = cart.filter(function (c) { return c.suggested ? (t.reply || '').indexOf(c.name) !== -1 : (t.cartOff || []).indexOf(c.name) === -1; });
      const total = kept.reduce(function (s, c) { return s + Number(c.price.slice(1)); }, 0);
      setTimeout(function () { emit('agent:working', [t.id]); }, 700);
      setTimeout(function () {
        emit('agent:results', [{ id: t.id, status: 'done', list: { bought: kept.map(function (c) { return c.name; }) },
          note: 'Order placed: Walmart order 200014-3391, ' + kept.length + ' items, pickup tomorrow 10–11am, $' + total.toFixed(2) + ' on the card ending 4471. The confirmation email is in your inbox. Your next order opens in 2 weeks.' }]);
      }, 3600);
    }
  };

  window.desktop = {
    load: async function () { return JSON.stringify(doc); },
    calRange: async function (from, to) { return { ok: true, calendars: CALS, errors: [], events: calEvents.filter(function (e) { return e.start < to && e.end > from; }) }; },
    loadRestored: async function () { return null; },
    hostName: async function () { return 'demo'; },
    save: async function (raw) {
      try { JSON.parse(raw).tasks.forEach(function (t) { if (t.ws === 'agent' && !t.done && t.status === 'queued') stage(t); }); } catch (e) {}
      return true;
    },
    aiStatus: async function () {
      return { ready: true, order: [{ id: 'claude', on: true }], names: { claude: 'Claude' }, used: {},
        claude: { installed: true, ready: true, email: 'you@example.com', plan: 'Pro' }, gemini: { hasKey: false }, openai: { via: 'key', hasKey: false, codex: {} }, openrouter: { hasKey: false } };
    },
    onAgentWorking: on('agent:working'),
    onAgentResults: on('agent:results'),
    onAgentWaiting: on('agent:waiting'),
    financeStatus: async function () { return { setUp: true, unlocked: true, fetchedAt: now - 23 * 60000, waitSeconds: 0, minPassphrase: 8 }; },
    financeData: async function () { return { locked: false, fetchedAt: now - 23 * 60000, accounts: accounts, errors: [], kinds: kinds, hello: false, receipts: [], mail: { last: 0, error: null, off: true, busy: false } }; },
    financeStocks: async function () { return stocks; },
    financeRefresh: async function () { return { ok: true }; },
    financeLock: async function () { return { ok: true }; },
    financeUnlock: async function () { return { ok: true }; },
    financeSetKind: async function (payee, kind) { if (kind == null) delete kinds[payee]; else kinds[payee] = kind; return { ok: true, kinds: kinds }; },
    financeBills: async function () { return { bills: [], odd: [], reminded: {} }; },
    onFinanceLocked: function () {},
    onFinanceUpdated: function () {}
  };
  // no welcome card, a light theme, and no scrollbar in the frames; no sync nudge bar, and no start on the Romulus
  // server (hosted-sync.js hostedAutoStart): the page would wait on the network before showing the lists
  try { localStorage.setItem('tasks.welcomed.v1', String(now)); localStorage.setItem('tasks.themeMode.v1', 'light'); localStorage.setItem('tasks.syncNudge.later', String(now)); localStorage.setItem('tasks.syncHostedOff', '1'); localStorage.setItem('tabsOff', '["family"]');
    // today already planned, or Plan your day (swipe.js) opens over every frame
    localStorage.setItem('tasks.swipeDay', ymd(today));
    // Finance opens on the sections the recording walks through (the rest stay folded, as they start)
    localStorage.setItem('finOpen.accounts', '1'); localStorage.setItem('finOpen.worth', '1'); localStorage.setItem('finStocksOpen', '1'); } catch (e) {}
  // no toast either: Finance's "discount found" one would sit over the next frames
  const css = document.createElement('style'); css.textContent = '::-webkit-scrollbar{display:none}#voiceToast{display:none!important}'; document.head.appendChild(css);

  /* ── a caption at the bottom of the page, for the recording (at the top on Home, whose message box is at the bottom) ── */
  window.demoCaption = function (text, top) {
    let c = document.getElementById('demoCaption');
    if (!c) {
      c = document.createElement('div'); c.id = 'demoCaption';
      c.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:88%;padding:11px 18px;border-radius:999px;background:rgba(28,28,26,.9);color:#fff;font:500 15px/1.35 "Schibsted Grotesk",system-ui,sans-serif;letter-spacing:.01em;box-shadow:0 6px 24px rgba(0,0,0,.18);z-index:9999;text-align:center;pointer-events:none;white-space:nowrap';
      document.body.appendChild(c);
    }
    // a phone-size window (record.js --phone): the caption wraps, and always sits at the top, off the message box and tabs
    const narrow = innerWidth < 500;
    if (narrow) { top = true; c.style.whiteSpace = 'normal'; c.style.borderRadius = '18px'; c.style.width = 'max-content'; c.style.fontSize = '16px'; }
    c.style.top = top ? '18px' : 'auto'; c.style.bottom = top ? 'auto' : '22px';
    c.textContent = text || ''; c.hidden = !text;
  };
})();
