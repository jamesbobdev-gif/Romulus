/* Makes a QR code for each poster, so the website can tell the posters apart.
   `npm run posters -- library "dorm hall" coffee-shop` writes posters/<name>.png (for printing) and
   posters/<name>.svg (for a design tool) for every name given. Each code opens the download page as
   https://getromulus.app/?p=<name>; the page counts that scan, and a download later in the same visit, under
   the name (site/index.html, supabase/migrations/20261202_site_posters.sql). Read the counts with
   supabase/site-counts.sql. A name is the poster's kind or place, never a person. */
'use strict';
const fs = require('fs');
const path = require('path');

const SITE = 'https://getromulus.app/';

// "Dorm Hall #2" → "dorm-hall-2": the letters, digits and dashes the counter takes, 24 at most. '' when nothing is left.
function posterId(name) {
  return String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 24).replace(/-+$/, '');
}
// the address a poster's code opens
function posterUrl(id) { return SITE + '?p=' + id; }

// → [{ name, id, url }] for the names given, or throws with what is wrong (an empty name, the same poster twice)
function posterList(names) {
  const seen = new Map();
  return names.map((name) => {
    const id = posterId(name);
    if (!id) throw new Error('"' + name + '" has no letters or numbers to name a poster by.');
    if (seen.has(id)) throw new Error('"' + name + '" and "' + seen.get(id) + '" would share one code (' + id + '). Give them different names.');
    seen.set(id, name);
    return { name, id, url: posterUrl(id) };
  });
}

async function main(names) {
  if (!names.length) {
    console.log('Name each poster, for example:\n  npm run posters -- library "dorm hall" coffee-shop');
    return 1;
  }
  let list;
  try { list = posterList(names); } catch (e) { console.error(e.message); return 1; }
  const QRCode = require('qrcode');
  const dir = path.join(__dirname, '..', 'posters');
  fs.mkdirSync(dir, { recursive: true });
  // Q keeps the code readable with a quarter of it scuffed or covered, which a poster on a wall needs
  const opts = { errorCorrectionLevel: 'Q', margin: 4 };
  for (const p of list) {
    await QRCode.toFile(path.join(dir, p.id + '.png'), p.url, { ...opts, width: 1200 });
    fs.writeFileSync(path.join(dir, p.id + '.svg'), await QRCode.toString(p.url, { ...opts, type: 'svg' }));
    console.log(p.id + '  ' + p.url + '  →  posters/' + p.id + '.png, .svg');
  }
  return 0;
}

module.exports = { posterId, posterUrl, posterList };
if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
