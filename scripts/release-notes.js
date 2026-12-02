/* Patch notes baked into each build: writes renderer/js/release-notes-data.js (window.ROMULUS_NOTES) from the
   commit subjects between version commits ("v1.3.154"). renderer/js/whats-new.js shows them once after an update.
   scripts/release.js runs it right after bumping the version, so the commits since the last version commit become
   the new version's notes and the file goes into the "vX" commit. By hand: node scripts/release-notes.js [version]
   Commits about the website, releases, builds and tests are left out; "he" and "his" in a subject read "you". */
const fs = require('fs');
const path = require('path');

const KEEP_VERSIONS = 20;
const VERSION_RE = /^v?(\d+\.\d+\.\d+)$/;
const SKIP_RE = /^(Site|Release|Build|CI|Tests?|README|Docs?|npm run release|Merge|Revert|Bump)\b|code moved only|nothing changed\)/i;

function cap(word, like) { return like[0] === like[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word; }
const IRREGULAR = { has: 'have', is: 'are', was: 'were', does: 'do', goes: 'go', "doesn't": "don't", "isn't": "aren't", "wasn't": "weren't", "hasn't": "haven't" };
// "he asks" -> "you ask", "he watches" -> "you watch", "he tries" -> "you try"
function baseVerb(w) {
  const lw = w.toLowerCase();
  if (IRREGULAR[lw]) return IRREGULAR[lw];
  if (/ies$/.test(lw) && lw.length > 4) return w.slice(0, -3) + 'y';
  if (/(ch|sh|x|ss|zz|o)es$/.test(lw)) return w.slice(0, -2);
  if (/[^s]s$/.test(lw) && lw.length > 2) return w.slice(0, -1);
  return w;
}
// the commits talk about the user as "he"; the notes talk to him
function youVoice(s) {
  return String(s)
    .replace(/\b(he)'s\b/gi, (m, h) => cap("you're", h))
    .replace(/\b(he)\s+([A-Za-z']+)/gi, (m, h, w) => cap('you', h) + ' ' + baseVerb(w))
    .replace(/\b(he|him)\b/gi, (m) => cap('you', m))
    .replace(/\bhimself\b/gi, (m) => cap('yourself', m))
    .replace(/\bhis\b/gi, (m) => cap('your', m));
}

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/* subjects: commit subjects newest first. version: the one being released (commits newer than the newest
   version commit are its notes). -> [{ version, notes: [..] }] newest first, versions with no notes left out. */
function notesFromLog(subjects, version) {
  const out = [];
  let cur = null;
  const top = subjects.find((s) => VERSION_RE.test(String(s).trim()));
  const topV = top && String(top).trim().match(VERSION_RE)[1];
  if (version && (!topV || newer(version, topV))) cur = { version, notes: [] };
  for (const raw of subjects) {
    const s = String(raw || '').trim();
    const v = s.match(VERSION_RE);
    if (v) { if (cur) out.push(cur); cur = { version: v[1], notes: [] }; continue; }
    if (!cur || !s || SKIP_RE.test(s)) continue;
    const line = youVoice(s);
    if (!cur.notes.includes(line)) cur.notes.push(line);
  }
  if (cur) out.push(cur);
  return out.filter((e) => e.notes.length).slice(0, KEEP_VERSIONS);
}

function fileText(entries) {
  return '/* Patch notes for "What\'s new" (whats-new.js). Made by scripts/release-notes.js from the commits; don\'t edit by hand. */\n' +
    'window.ROMULUS_NOTES=' + JSON.stringify(entries, null, 1) + ';\n';
}

function write(version) {
  const root = path.join(__dirname, '..');
  const v = version || require('../package.json').version;
  const log = require('child_process').execFileSync('git', ['log', '--no-merges', '--format=%s', '-1500'], { cwd: root, encoding: 'utf8', windowsHide: true });
  const entries = notesFromLog(log.split('\n'), v);
  fs.writeFileSync(path.join(root, 'renderer', 'js', 'release-notes-data.js'), fileText(entries));
  console.log('patch notes written: ' + (entries[0] ? entries[0].version + ', ' + entries[0].notes.length + ' notes' : 'none'));
  return entries;
}

if (require.main === module) write(process.argv[2]);
module.exports = { notesFromLog, youVoice, fileText, write };
