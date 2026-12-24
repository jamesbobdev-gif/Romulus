// His health data reaches a cloud AI only on his yes (renderer/js/health-consent.js): the answer itself, how it
// travels in the ':macros' row, and the check each computer-side route makes (agent/grocery.js healthMaySend).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { healthAiClean, healthAiNewer, healthAiYes, HEALTH_AI_ASK } = require('../renderer/js/health-consent');
const { macroRowText, macroPlanClean, weightClean } = require('../renderer/js/health');
const { healthMaySend } = require('../agent/grocery');

const yes = { ok: true, at: 200 }, no = { ok: false, at: 300 };

test('only a real yes counts: no answer, a no and a broken one all mean nothing is sent', () => {
  [null, undefined, '', 'yes', true, {}, { ok: 'true', at: 5 }, { ok: true }, { ok: 1, at: 5 }, no].forEach((x) => assert.strictEqual(healthAiYes(x), false, JSON.stringify(x)));
  assert.strictEqual(healthAiYes(yes), true);
  assert.deepStrictEqual(healthAiClean({ ok: true, at: '200', more: 1 }), yes);
});

test('the newest answer wins on every device, and a tie is a no', () => {
  assert.deepStrictEqual(healthAiNewer(yes, no), no);
  assert.deepStrictEqual(healthAiNewer(no, yes), no);
  assert.deepStrictEqual(healthAiNewer(null, yes), yes);
  assert.strictEqual(healthAiNewer(null, { ok: 'x' }), null);
  assert.deepStrictEqual(healthAiNewer({ ok: true, at: 300 }, no), no);
  assert.deepStrictEqual(healthAiNewer(no, { ok: true, at: 300 }), no);
});

test('the answer rides beside the weight without changing the plan or the weight', () => {
  const plan = { protein: 180, span: 'week', at: 100 }, weight = { lb: 182, at: 150, from: 'typed in' };
  const row = JSON.parse(macroRowText(plan, weight, yes));
  assert.deepStrictEqual(row.ai, yes);
  assert.strictEqual(weightClean(row.weight).lb, 182);
  assert.strictEqual(macroPlanClean(row).protein, 180);
  assert.strictEqual(macroRowText(null, null, null), '');
  assert.deepStrictEqual(JSON.parse(macroRowText(null, null, no)), { ai: no }); // a no is kept even with nothing beside it
});

test('the computer sends weight and Food plan only with a yes in the row, or a newer one from its own page', () => {
  const row = (ai) => macroRowText({ protein: 180, span: 'week' }, { lb: 182, at: 150 }, ai);
  assert.strictEqual(healthMaySend(row(yes)), true);
  assert.strictEqual(healthMaySend(row(no)), false);
  assert.strictEqual(healthMaySend(row(null)), false); // written before the question existed
  assert.strictEqual(healthMaySend(''), false);
  assert.strictEqual(healthMaySend('not json'), false);
  assert.strictEqual(healthMaySend('', yes), true); // sync off: this computer's own answer
  assert.strictEqual(healthMaySend(row(no), yes), false); // taken back on the phone since
  assert.strictEqual(healthMaySend(row(yes), no), false);
});

test('the question names what goes, to whom, and both answers', () => {
  const said = HEALTH_AI_ASK.lines.join(' ');
  ['weight', 'Food plan', 'steps', 'sleep', 'heart rate', 'Claude', 'ChatGPT', 'Gemini', 'OpenRouter', 'change this'].forEach((w) => assert.ok(said.includes(w), w));
  assert.ok(HEALTH_AI_ASK.yes && HEALTH_AI_ASK.no);
});

test('the page and the computer agree on every pair of answers', () => {
  const all = [null, undefined, {}, { ok: 'true', at: 9 }, { ok: true }, yes, no, { ok: true, at: 300 }, { ok: false, at: 200 }, { ok: true, at: '400' }];
  all.forEach((a) => all.forEach((b) => assert.strictEqual(healthMaySend(JSON.stringify({ ai: b }), a), healthAiYes(healthAiNewer(a, b)), JSON.stringify([a, b]))));
});

/* the computer's routes, run for real with the synced row and the AI stood in for: what would each one send? */
const context = require('../agent/task-context');
let row = '';
context.agentRow = async (suffix) => (suffix === ':macros' ? row : '');
context.calendarForAgent = async () => null;
const homeAsk = require('../main/home-ask'), kitchen = require('../main/kitchen-ai');
const sent = [];
const ctx = { readTasks: () => '{"tasks":[]}', agentLog() {}, readPicture: async (text, _p, _n, _ok, opts) => { sent.push({ text, local: !!(opts && opts.lane === 'local') }); return { text: 'ok', via: 'test' }; } };
homeAsk.init(ctx); kitchen.init(ctx);
const rowWith = (ai) => macroRowText({ protein: 187, span: 'week', at: 100 }, { lb: 182, at: 150 }, ai);

test('Home on "Everything": health numbers go to a cloud AI only with his yes, else his own model answers', async () => {
  const ask = async (ai, healthAi) => {
    row = rowWith(ai); sent.length = 0;
    await homeAsk.handlers['home:ask'](null, { question: 'how did I sleep this week', mode: 'cloud', healthAi, sections: [], history: [],
      homeSections: [{ topic: 'health', title: 'His health numbers', text: '- Today: slept 6 h 41 min' }] });
    assert.strictEqual(sent.length, 1);
    return sent[0];
  };
  const none = await ask(null, null), said = await ask(yes, yes), back = await ask(no, yes);
  assert.ok(none.local && back.local);
  assert.strictEqual(said.local, false);
  assert.match(said.text, /6 h 41/);
});

test('Kitchen ideas carry the Food plan only with his yes', async () => {
  const ask = async (ai, healthAi, plan) => {
    row = rowWith(ai); sent.length = 0;
    await kitchen.handlers['kitchen:ideas'](null, { pantry: [{ name: 'Rice' }], recipes: [], healthAi, plan });
    return sent.map((s) => s.text).join('\n');
  };
  assert.match(await ask(yes), /187/);
  assert.doesNotMatch(await ask(null), /187/);
  assert.doesNotMatch(await ask(no, yes, { protein: 187, span: 'week' }), /187/);
  assert.match(await ask(null, yes, { protein: 187, span: 'week' }), /187/);
});

test('an Agent run reads the weight and Food plan behind the same check', () => { // agent/runner.js needs a whole run to try, so its one line is read
  const lines = fs.readFileSync(path.join(__dirname, '..', 'agent', 'runner.js'), 'utf8').split('\n').filter((l) => /= weightBrief\(|= macroBrief\(/.test(l));
  assert.strictEqual(lines.length, 1);
  assert.match(lines[0], /if \(healthMaySend\(row\)\) \{ macros = macroBrief\(row\); weight = weightBrief\(row\); \}/);
});
