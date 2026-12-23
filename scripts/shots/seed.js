/* The example data `npm run shots` starts the app on: a tasks file with something on every list, a Notes board,
   two weeks of Hours and Health, and a Kitchen with a pantry and two recipes. All of it is made up (this
   repository is public): example names only, nothing from a real person.
   Nothing here can start work: no Agent task is queued or working, so the runner has nothing to pick up even
   if it were on (config() turns it off as well). Dates count from `now`, so the pictures look current.
   test/shots.test.js loads this. */
'use strict';

const DAY = 86400000;
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// → the document main/persistence.js hands the page as tasks.json
function tasksDoc(now) {
  now = now || Date.now();
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const inDays = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return ymd(d); };
  let n = 0;
  // not 'demo-': that prefix is the welcome card's examples (renderer/js/demo.js), which get a "Remove the examples" bar
  const id = () => 'shot-' + (++n);
  const task = (title, extra) => Object.assign({ id: id(), title, done: false, due: null, dueTime: null, tag: null, ws: 'personal', subs: [],
    googleEventId: null, created: now - 3 * DAY, updatedAt: now - 3 * DAY }, extra || {});
  const sub = (title, done) => ({ id: id(), title, done: !!done, due: null });
  const said = (who, text, ago) => ({ who, text, at: now - ago });
  const FLIGHT = 'Cheapest nonstop is $212 on Frontier (carry-on extra), or $248 on United with a carry-on included. Book the United one?';
  const VACUUM = 'Short version: the Roborock Q5 Pro ($279) is the best of the three. Strongest suction, the only one with a mop. The Eufy 11S ($149) is the quiet budget pick.';
  const tasks = [
    task('Pick up the dry cleaning', { due: inDays(0), dueTime: '17:30' }),
    task('Call the dentist about Thursday', { due: inDays(1), tag: 'health' }),
    task('Water the plants', { due: inDays(0), recur: { every: 'day', dom: today.getDate(), series: 'shot-plants', streak: 6, best: 9 } }),
    task('Birthday card for Mom', { due: inDays(5), tag: 'family', subs: [sub('Buy a card', true), sub('Post it by Friday')] }),
    task('Renew the car registration', { due: inDays(8) }),
    task('Book the campsite for the long weekend', { tag: 'trip' }),
    task('Return the library books', { done: true, doneAt: now - DAY, due: inDays(-1) }),
    // the Agent's list: one waiting for an answer, one finished. Never queued or working (see the top of this file).
    task('Find the cheapest round-trip flight to Denver', { ws: 'agent', status: 'needs-you', created: now - 2 * DAY, note: FLIGHT, history: [said('claude', FLIGHT, 2 * 3600000)] }),
    task('Compare three robot vacuums under $300', { ws: 'agent', status: 'done', done: true, doneAt: now - DAY, created: now - 4 * DAY, note: VACUUM, history: [said('claude', VACUUM, 26 * 3600000)] }),
    task('Problem set 4', { ws: 'school', kind: 'regular', tag: 'MATH 221', due: inDays(2) }),
    task('Reading response: chapters 5 and 6', { ws: 'school', kind: 'regular', tag: 'ENGL 110', due: inDays(4) }),
    task('Lab report 3: pendulum', { ws: 'school', kind: 'regular', tag: 'PHYS 150', due: inDays(1), dueTime: '23:59', subs: [sub('Graph the data', true), sub('Write the discussion')] }),
    task('Quiz 7', { ws: 'school', kind: 'regular', tag: 'PHYS 150', done: true, doneAt: now - DAY, due: inDays(-1) }),
    task('Send the Q4 numbers to Priya', { ws: 'work', due: inDays(1), dueTime: '11:00' }),
    task('Update the shift schedule for next month', { ws: 'work', due: inDays(3), tag: 'front desk' }),
    task('Order more printer paper', { ws: 'work', tag: 'front desk' }),
    task('Ask about holiday hours', { ws: 'work', done: true, doneAt: now - 2 * DAY }),
    task('Walk 8,000 steps', { tag: 'health', created: now - 20 * DAY }),
  ];

  // Health: two weeks of a phone's daily totals (fixed numbers, so two runs draw the same picture)
  const days = {};
  for (let i = 13; i >= 0; i--) {
    days[inDays(-i)] = { at: now - i * DAY, steps: 6200 + ((i * 937) % 5200), exerciseMin: 15 + ((i * 11) % 40), sleepMin: 390 + ((i * 23) % 90),
      restHr: 56 + (i % 7), activeKcal: 300 + ((i * 53) % 300), weightKg: 78.4 + (i % 5) / 10,
      from: { steps: ['Phone'], exercise: ['Phone'], sleep: ['Phone'] } };
  }

  // Notes: a board of cards in three groups
  const card = (text, group, extra) => Object.assign({ id: id(), text, group, order: n, updatedAt: now - 2 * DAY }, extra || {});
  const ideas = {
    inbox: { name: 'Unsorted', color: 'plain', order: -1, updatedAt: 0 },
    groups: [{ id: 'g-gifts', name: 'Gift ideas', color: 'pink', order: 0 }, { id: 'g-trip', name: 'Denver trip', color: 'blue', order: 1 }, { id: 'g-home', name: 'Apartment', color: 'green', order: 2 }],
    cards: [
      card('Mom: the blue scarf from the market on 5th', 'g-gifts', { pinned: now - DAY }),
      card('Sam: a good chef\'s knife, under $60', 'g-gifts'),
      card('Red Rocks: check the concert calendar', 'g-trip'),
      card('Packing list', 'g-trip', { sections: [{ id: id(), title: '', body: 'Warm jacket, hiking boots, charger, the good camera' }] }),
      card('Measure the window for blinds: 34 x 60?', 'g-home'),
      card('Landlord: the kitchen faucet drips again', 'g-home'),
      card('A podcast about how bridges are built', ''),
    ],
    tombstones: [],
  };

  // Hours: two weeks of a part-time job and study time, the older week turned in
  const entries = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i); const wd = d.getDay();
    if (wd === 2 || wd === 4 || wd === 6) { const e = { id: id(), date: ymd(d), kind: 'work', hours: wd === 6 ? 6 : 4.5, note: 'Front desk', updatedAt: d.getTime() }; if (i > 6) e.turnedIn = now - 5 * DAY; entries.push(e); }
    if (wd === 1 || wd === 3) entries.push({ id: id(), date: ymd(d), kind: 'school', hours: 2, note: wd === 1 ? 'Library, problem sets' : 'Study group', updatedAt: d.getTime() });
  }

  // Kitchen: a pantry and two recipes
  const item = (name, qty, unit) => ({ id: id(), name, qty, unit: unit || '', updatedAt: now - DAY });
  const kitchen = { v: 1,
    items: [item('Whole milk', 1, 'gal'), item('Eggs', 10), item('Baby spinach', 1, 'bag'), item('Chicken thighs', 2, 'lb'), item('Jasmine rice', 3, 'lb'),
      item('Olive oil', 1, 'bottle'), item('Canned tomatoes', 3, 'can'), item('Frozen peas', 1, 'bag'), item('Garlic', 4), item('Spaghetti', 2, 'box')],
    recipes: [
      { id: id(), name: 'Chicken and rice', ingredients: ['2 lb chicken thighs', '2 cups jasmine rice', '2 garlic'], liked: true, planned: true, made: [inDays(-6)], servings: 4, updatedAt: now - DAY },
      { id: id(), name: 'Spaghetti with tomato sauce', ingredients: ['1 box spaghetti', '2 can canned tomatoes', '2 garlic', 'olive oil'], liked: false, planned: false, made: [], servings: 3, updatedAt: now - 2 * DAY },
    ],
    asks: [], ideas: null, extra: [], tombstones: [] };

  return { v: 1, tasks, tombstones: [], ideas, hours: { entries, tombstones: [] }, health: { days }, kitchen };
}

// config.json for the run: the Agent's runner off. No sync, no key, no account: those stay unset.
const config = () => ({ agentRunner: { enabled: false } });

module.exports = { tasksDoc, config };
