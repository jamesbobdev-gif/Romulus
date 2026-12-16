/* What a synced row, a hand-off or text from outside may change on this device: a hand-off never moves the lists to
   another server (devices.js), a theme never fetches (util.js themeSafeCss), a link or picture address is a web one
   or nothing (util.js webUrl, webPicture), and which AI reads his messages is never a synced setting. */
const test = require('node:test');
const assert = require('node:assert');
const { devicesHandoffStays } = require('../renderer/js/devices');
const { webUrl, webPicture, themeSafeCss } = require('../renderer/js/util');
const { SHARED_KEYS } = require('../renderer/js/shared-settings');

test('a hand-off is followed only onto a server this device already syncs with', () => {
  const cur = { personal: { url: 'https://abc.supabase.co', key: 'anon1', syncKey: 'old' }, family: { url: 'https://fam.supabase.co/', key: 'anon2', syncKey: 'f' } };
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://abc.supabase.co/', key: 'anon1', syncKey: 'new' } }, cur), true);
  assert.strictEqual(devicesHandoffStays({ url: 'https://ABC.supabase.co', key: 'anon1', syncKey: 'new' }, cur), true); // the old one-list shape
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://evil.example', key: 'anon1', syncKey: 'new' } }, cur), false);
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://abc.supabase.co', key: 'other', syncKey: 'new' } }, cur), false);
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://abc.supabase.co', key: 'anon1', syncKey: 'n' }, agent: { url: 'https://evil.example', key: 'k', syncKey: 's' } }, cur), false);
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://abc.supabase.co', key: 'anon2', syncKey: 'n' } }, cur), false); // another list's key
  assert.strictEqual(devicesHandoffStays({}, cur), false); assert.strictEqual(devicesHandoffStays(null, cur), false);
  assert.strictEqual(devicesHandoffStays({ personal: { url: 'https://abc.supabase.co', key: 'anon1' } }, null), false);
});

test('a theme can\'t fetch anything, however the address is spelled', () => {
  const bad = ['input[value^="a"]{background:url(https://evil.example/a)}', '@import "https://evil.example/x.css";body{color:red}',
    'a{background:u\\72l(https://evil.example)}', 'a{background:URL  ("https://evil.example")}', 'a{background:image-set("https://evil.example/a" 1x)}',
    '@font-face{font-family:x;src:url(https://evil.example/f)}', 'a{background:\\75\\72\\6c(https://evil.example)}',
    '@im@import x;port "https://evil.example/a.css";', '@@import x;import "https://evil.example/a.css";'];
  for (const css of bad) { const out = themeSafeCss(css); assert.ok(!/url\s*\(|image-set\s*\(|@import|\\/i.test(out), css + ' -> ' + out); }
  const plain = ':root{--bg:#101010;--accent:rgb(1,2,3)} .row{border-radius:8px}';
  assert.strictEqual(themeSafeCss(plain), plain);
  assert.strictEqual(themeSafeCss(null), '');
});

test('an address from outside is a web one or nothing', () => {
  assert.strictEqual(webUrl(' https://shop.example/a?b=1 '), 'https://shop.example/a?b=1');
  for (const u of ['javascript:alert(1)', ' JavaScript:alert(1)', 'file:///C:/Windows/win.ini', '\\\\evil.example\\share\\a.png', 'data:text/html,<script>1</script>', 'ms-settings:x', 'https://', '//evil.example/x', '', null])
    assert.strictEqual(webUrl(u), '', String(u));
  assert.ok(webPicture('https://img.example/a.png')); assert.ok(webPicture('data:image/png;base64,AAAA')); assert.ok(webPicture('blob:file:///1234'));
  for (const u of ['http://img.example/a.png', 'file://evil.example/share/a.png', '\\\\evil.example\\a.png', 'data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'javascript:1'])
    assert.strictEqual(webPicture(u), '', u);
});

test('which AI may read his messages is chosen on each device, never by a synced row', () => {
  assert.ok(!SHARED_KEYS.includes('tasks.cloudAgent') && !SHARED_KEYS.includes('home.askMode.v1'));
});
