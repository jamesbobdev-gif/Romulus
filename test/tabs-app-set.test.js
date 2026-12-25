// A new install's starting tabs are the app's, not his: they never travel to his other devices as a choice, also
// not after the app itself switched Group on because he joined or started a group there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const s = require('../renderer/js/shared-settings');

const KEYS = ['tabsOff', 'tabsTouched'], NOW = 1_800_000_000_000;
const SRC = fs.readFileSync(path.join(__dirname, '../renderer/js/tab-picker.js'), 'utf8');

function newPhone() {
  const kept = {};
  const c = {
    localStorage: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } },
    $: (id) => (id === 'tabPicker' ? null : { classList: { toggle() {} }, hidden: false, parentNode: { appendChild() {} } }),
    state: { activeTab: 'home' }, window: {},
  };
  vm.createContext(c);
  vm.runInContext(SRC, c);
  delete kept.tabsOff;
  c.tabsOffDefault();
  c.sync = (stamps, doc, now) => {
    const values = {};
    KEYS.forEach((k) => { values[k] = c.localStorage.getItem(k); });
    return s.sharedMerge(s.sharedNote(stamps, values, KEYS, now, c.tabsOffIsDefault() ? ['tabsOff'] : []), doc, KEYS);
  };
  return c;
}

test('joining a group on a new phone, before or after its first sync, sends no tab choice', () => {
  const after = newPhone(), first = after.sync({}, null, NOW);
  assert.strictEqual(first.doc.s.tabsOff, undefined);
  after.tabSwitchOn('family');
  assert.ok(!after.tabsOffLoad().includes('family'));
  assert.strictEqual(after.sync(first.stamps, first.doc, NOW + 1).doc.s.tabsOff, undefined);

  const before = newPhone();
  before.tabSwitchOn('family');
  assert.strictEqual(before.sync({}, null, NOW).doc.s.tabsOff, undefined);
});

test('a tab he switches himself is still sent', () => {
  const c = newPhone();
  c.tabSwitchOn('family');
  const r = c.sync({}, null, NOW);
  c.tabsOffStore(c.tabsOffLoad().filter((t) => t !== 'school'));
  c.tabsTouch('school');
  const up = c.sync(r.stamps, r.doc, NOW + 1).doc.s;
  assert.strictEqual(up.tabsOff.at, NOW + 1);
  assert.ok(!JSON.parse(up.tabsOff.v).includes('school'));
});
