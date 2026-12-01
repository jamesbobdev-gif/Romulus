const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { posterId, posterUrl, posterList } = require('../scripts/poster-qr');

// the names the server's counter takes after "poster:" (supabase/migrations/20261202_site_posters.sql)
const SERVER_NAME = /^[a-z0-9-]{1,24}$/;

test('a poster name becomes letters, digits and dashes the counter takes', () => {
  assert.strictEqual(posterId('Dorm Hall #2'), 'dorm-hall-2');
  assert.strictEqual(posterId('  coffee_shop  '), 'coffee-shop');
  assert.strictEqual(posterId('---'), '');
  assert.strictEqual(posterId(null), '');
  const long = posterId('the very long name of a poster by the north stairs');
  assert.ok(SERVER_NAME.test(long), long);
  assert.ok(!long.endsWith('-'));
});

test('each poster gets its own address on the download page', () => {
  assert.strictEqual(posterUrl('library'), 'https://getromulus.app/?p=library');
  assert.deepStrictEqual(posterList(['Library', 'dorm hall']).map((p) => p.url),
    ['https://getromulus.app/?p=library', 'https://getromulus.app/?p=dorm-hall']);
});

test('two posters can not share a code, and a name needs something to go by', () => {
  assert.throws(() => posterList(['Dorm Hall', 'dorm-hall']), /share one code/);
  assert.throws(() => posterList(['!!!']), /no letters or numbers/);
});

test('the page and the server take the same names the script makes', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'site', 'index.html'), 'utf8');
  assert.ok(page.includes('[?&]p=([a-z0-9-]{1,24})'), 'site/index.html reads ?p= with the same pattern');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261202_site_posters.sql'), 'utf8');
  assert.ok(sql.includes('(poster|posterdl):[a-z0-9-]{1,24}'), 'the migration takes poster: and posterdl: with the same pattern');
});
