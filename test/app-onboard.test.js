const test = require('node:test');
const assert = require('node:assert');
const { ONB_APPS, onbAvailable, onbActWords, onbActKey } = require('../renderer/js/app-onboard');
const { APPS } = require('../agent/apps-catalog');

const all = { cal: true, agent: true, chat: true, mac: true };

test('every app has a unique id and at least one step', () => {
  const ids = ONB_APPS.map((a) => a.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const a of ONB_APPS) assert.ok(a.acts.length > 0, a.id);
});

test('an Agent step names an app the catalog has', () => {
  const known = new Set(APPS.map((a) => a.id));
  for (const a of ONB_APPS) for (const s of a.acts) if (s.kind === 'agent') assert.ok(known.has(s.app), a.id + ' → ' + s.app);
});

test('an import step names a source the import card lists', () => {
  const src = require('fs').readFileSync(require.resolve('../renderer/js/task-import'), 'utf8');
  for (const a of ONB_APPS) for (const s of a.acts) if (s.kind === 'import') assert.ok(src.includes("['" + s.source + "'"), s.source);
});

test('a calendar step opens a choice the Calendars & email picker has', () => {
  const html = require('fs').readFileSync(require.resolve('../renderer/index.html'), 'utf8');
  for (const a of ONB_APPS) for (const s of a.acts) if (s.kind === 'cal') assert.ok(html.includes('data-pick="' + s.pick + '"'), s.pick);
});

test('on a computer with everything, every app shows with all its steps', () => {
  const r = onbAvailable(all);
  assert.strictEqual(r.length, ONB_APPS.length);
  assert.deepStrictEqual(r.find((a) => a.id === 'todoist').acts.map((s) => s.kind), ['import', 'agent']);
});

test('a phone gets calendars and importing only', () => {
  const r = onbAvailable({ cal: true });
  assert.ok(r.length > 0);
  for (const a of r) for (const s of a.acts) assert.ok(s.kind === 'cal' || s.kind === 'import', a.id + ' ' + s.kind);
  assert.ok(!r.some((a) => a.id === 'telegram' || a.id === 'dropbox'));
  assert.deepStrictEqual(r.find((a) => a.id === 'notion').acts.map((s) => s.kind), ['import']);
});

test('iMessage only on a Mac', () => {
  assert.ok(!onbAvailable({ chat: true }).some((a) => a.id === 'imessage'));
  assert.ok(onbAvailable({ chat: true, mac: true }).some((a) => a.id === 'imessage'));
});

test('a plain browser with nothing still offers bringing tasks over', () => {
  const r = onbAvailable({});
  assert.ok(r.some((a) => a.id === 'gtasks'));
  assert.ok(!r.some((a) => a.id === 'google'));
});

test('words: every step has a line and a button, no emoji', () => {
  for (const app of ONB_APPS) for (const a of app.acts) for (const z of [false, true]) {
    const w = onbActWords(app, a, z);
    assert.ok(w.line && w.btn, app.id);
    assert.ok(!/\p{Extended_Pictographic}/u.test(w.line + w.btn), app.id);
  }
});

test('words: a Zapier-only app says what to do with Zapier connected or not', () => {
  const app = ONB_APPS.find((a) => a.id === 'gdrive');
  assert.match(onbActWords(app, app.acts[0], false).btn, /Sign in to Zapier/);
  assert.match(onbActWords(app, app.acts[0], true).btn, /zapier\.com/);
});

test('a step key is the app and its kind', () => {
  const app = ONB_APPS.find((a) => a.id === 'todoist');
  assert.strictEqual(onbActKey(app, app.acts[0]), 'todoist:import');
});
