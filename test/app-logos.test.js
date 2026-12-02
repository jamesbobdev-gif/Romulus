// The logos on the Apps page (renderer/js/app-logos.js): every catalog app has one, each is well formed,
// and a mark colour in the entry wins over the worked-out one.
const test = require('node:test');
const assert = require('node:assert');
const { APP_LOGOS, appLogoLook } = require('../renderer/js/app-logos.js');
const { APPS } = require('../agent/apps-catalog.js');

test('every app in the catalog has a logo', () => {
  const missing = APPS.filter((a) => !APP_LOGOS[a.id]).map((a) => a.id);
  assert.deepStrictEqual(missing, []);
});

test('each logo is a colour, a path and maybe a mark colour', () => {
  for (const [id, e] of Object.entries(APP_LOGOS)) {
    assert.match(e[0], /^[0-9A-F]{6}$/, id);
    assert.match(e[1], /^[Mm][-0-9.,\sA-Za-z]+$/, id);
    if (e.length > 2) assert.match(e[2], /^[0-9A-F]{6}$/, id);
    assert.ok(e.length <= 3, id);
  }
});

test('the look: white mark on a brand colour, dark on pale, inverted on near-black, or the given mark', () => {
  assert.deepStrictEqual(appLogoLook('1463FF'), { bg: '#1463FF', fg: '#FFFFFF' });
  assert.deepStrictEqual(appLogoLook('FFD02F'), { bg: '#FFD02F', fg: '#1A1A1A' });
  assert.deepStrictEqual(appLogoLook('000000'), { bg: '#FFFFFF', fg: '#000000' });
  assert.deepStrictEqual(appLogoLook('B2C248', '1E1E1E'), { bg: '#B2C248', fg: '#1E1E1E' });
  assert.strictEqual(appLogoLook('nope'), null);
});
