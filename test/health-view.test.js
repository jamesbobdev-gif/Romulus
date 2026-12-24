const test = require('node:test');
const assert = require('node:assert');
const health = require('../renderer/js/health');
// health-view.js is a page script: health.js's names are globals there
Object.assign(global, { healthYmdAdd: health.healthYmdAdd, healthFromAll: health.healthFromAll });
const { healthAskWords, healthAskIdeas, healthSources } = require('../renderer/js/health-view');
const { topics } = require('../renderer/js/home-sources');

test('a health question goes to Home as he wrote it; one Home would not take for health gets "(my health)"', () => {
  assert.strictEqual(healthAskWords('How did I sleep this week?', topics), 'How did I sleep this week?');
  assert.strictEqual(healthAskWords('  am I sleeping   enough? ', topics), 'am I sleeping enough?');
  assert.strictEqual(healthAskWords('Am I getting enough protein for my plan?', topics), 'Am I getting enough protein for my plan?');
  assert.strictEqual(healthAskWords('Am I working out more than last week?', topics), 'Am I working out more than last week?');
  assert.strictEqual(healthAskWords('how is it going', topics), 'how is it going (my health)?');
  assert.strictEqual(healthAskWords('what changed this month?', topics), 'what changed this month (my health)?');
  assert.strictEqual(healthAskWords('how are the steps going', topics), 'how are the steps going (my health)?'); // no "my" or "I"
  assert.strictEqual(healthAskWords('', topics), '');
});

test('the Food plan against the synced row: the newer wins, and a device that never had one erases nothing', () => {
  const { macroPlanNewer } = health;
  const plan = (at) => ({ protein: 160, at }), none = { plan: null, clearedAt: 0 };
  const row = { plan: plan(100), clearedAt: 0 };
  assert.strictEqual(macroPlanNewer(none, row), row); // a weigh-in or an answer from a device with no plan
  const stopped = { plan: null, clearedAt: 200 }, mine = { plan: plan(300), clearedAt: 0 };
  assert.strictEqual(macroPlanNewer(stopped, row), stopped); // stopped here since: it stays stopped
  assert.strictEqual(macroPlanNewer(row, stopped), stopped); // stopped on another device
  assert.strictEqual(macroPlanNewer(mine, stopped), mine); // saved again after that
  assert.strictEqual(macroPlanNewer(row, none), row);
});

test('the questions offered are the ones his numbers can answer', () => {
  const days = { '2026-12-08': { sleepMin: 420, steps: 8000 }, '2026-12-07': { restHr: 58 } };
  assert.deepStrictEqual(healthAskIdeas(days, '2026-12-09', null),
    ['How did I sleep this week?', 'How many steps did I average this week?', 'How is my resting heart rate trending?']);
  assert.deepStrictEqual(healthAskIdeas({}, '2026-12-09', null), ['How did I sleep this week?', 'How active was I this week?']);
  assert.ok(healthAskIdeas(days, '2026-12-09', { protein: 160 }).includes('Am I getting enough protein for my plan?'));
  assert.strictEqual(healthAskIdeas({ '2026-12-08': { sleepMin: 1, steps: 1, exerciseMin: 1, restHr: 1, weightKg: 70 } }, '2026-12-09', { protein: 1 }).length, 4);
});

test('where the numbers come from: the apps behind the last two weeks, busiest first', () => {
  const days = {
    '2026-12-09': { from: { steps: ['Garmin Connect'], sleep: ['Oura'] }, workouts: [{ type: 'run', min: 30, from: 'Strava' }] },
    '2026-12-08': { from: { steps: ['Garmin Connect'], exercise: ['Garmin Connect'] } },
    '2026-11-01': { from: { steps: ['Old App'] } },
  };
  assert.deepStrictEqual(healthSources(days, '2026-12-09', 14), ['Garmin Connect', 'Oura', 'Strava']);
  assert.deepStrictEqual(healthSources({}, '2026-12-09', 14), []);
});
