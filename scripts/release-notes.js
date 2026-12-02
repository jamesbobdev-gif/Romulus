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

// short notes: at most MAX_NOTES a version, at most MAX_WORDS a note. A note that had to be cut mid-sentence
// ("warns when health") is used only when the version has nothing whole to say.
const MAX_NOTES = 2;
const MAX_WORDS = 8;
const DANGLING = /^(a|an|the|and|or|but|so|to|of|in|on|at|for|with|by|from|as|its|your|their|not|no|is|are|that|which|when|then|than|it)$/i;
// keep the first clause ("Home: X, Y; Z" -> "Home: X"), then the first eight words, without a dangling "and" or "the"
function shortNote(s) {
  let t = String(s).replace(/\s*\(.*$/, '').split(/;\s|,\s|\s[-–—]\s/)[0].trim();
  let words = t.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
  while (words.length > 2 && DANGLING.test(words[words.length - 1].replace(/[^A-Za-z]/g, ''))) words.pop();
  return words.join(' ').replace(/[,.;:]+$/, '');
}

function newer(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// whole notes first, newest first; a cut one only when there is no whole one
function pickNotes(e) {
  const whole = e.all.filter((c) => c.whole).map((c) => c.line);
  return { version: e.version, notes: (whole.length ? whole : e.all.map((c) => c.line)).slice(0, whole.length ? MAX_NOTES : 1) };
}

/* subjects: commit subjects newest first. version: the one being released (commits newer than the newest
   version commit are its notes). -> [{ version, notes: [..] }] newest first, versions with no notes left out. */
function notesFromLog(subjects, version) {
  const out = [];
  let cur = null;
  const top = subjects.find((s) => VERSION_RE.test(String(s).trim()));
  const topV = top && String(top).trim().match(VERSION_RE)[1];
  if (version && (!topV || newer(version, topV))) cur = { version, all: [] };
  for (const raw of subjects) {
    const s = String(raw || '').trim();
    const v = s.match(VERSION_RE);
    if (v) { if (cur) out.push(cur); cur = { version: v[1], all: [] }; continue; }
    if (!cur || !s || SKIP_RE.test(s)) continue;
    const full = youVoice(s);
    const line = shortNote(full);
    if (line && !cur.all.some((c) => c.line === line)) cur.all.push({ line, whole: line === full.replace(/\s*\([^)]*\)\s*$/, '').split(/;\s|\s[-–—]\s/)[0].trim().replace(/[,.;:]+$/, '') });
  }
  if (cur) out.push(cur);
  return out.map(pickNotes).filter((e) => e.notes.length).slice(0, KEEP_VERSIONS);
}

/* The commit subjects, newest first, each under the first version commit that contains it. Plain date order
   (git log) gets this wrong across a merge: a commit made on another computer before a version commit there,
   and merged after it, sorts under that version though the version was built without it (v1.3.156 and the
   Spotify commit). So each version's commits are the ones it can reach and the version before it cannot.
   git(args) runs git and returns its output. */
function logInVersionOrder(git, keep = KEEP_VERSIONS) {
  const lines = (out) => out.split('\n').map((l) => l.trim()).filter(Boolean);
  const versions = [];
  for (const l of lines(git(['log', '--no-merges', '--format=%H %s', '-1500']))) {
    const sp = l.indexOf(' ');
    const m = l.slice(sp + 1).trim().match(VERSION_RE);
    if (m && !versions.some((v) => v.version === m[1])) versions.push({ hash: l.slice(0, sp), version: m[1] });
    if (versions.length > keep) break;
  }
  const subjects = (tip, not) => lines(git(['log', '--no-merges', '--format=%s', tip].concat(not ? ['^' + not] : ['-300'])))
    .filter((s) => !VERSION_RE.test(s));
  const out = subjects('HEAD', versions[0] && versions[0].hash);
  versions.slice(0, keep).forEach((v, i) => {
    out.push('v' + v.version);
    out.push(...subjects(v.hash, versions[i + 1] && versions[i + 1].hash));
  });
  return out;
}

function fileText(entries) {
  return '/* Patch notes for "What\'s new" (whats-new.js). Made by scripts/release-notes.js from the commits; don\'t edit by hand. */\n' +
    'window.ROMULUS_NOTES=' + JSON.stringify(entries, null, 1) + ';\n';
}

function write(version) {
  const root = path.join(__dirname, '..');
  const v = version || require('../package.json').version;
  const git = (args) => require('child_process').execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const entries = notesFromLog(logInVersionOrder(git), v);
  fs.writeFileSync(path.join(root, 'renderer', 'js', 'release-notes-data.js'), fileText(entries));
  console.log('patch notes written: ' + (entries[0] ? entries[0].version + ', ' + entries[0].notes.length + ' notes' : 'none'));
  return entries;
}

if (require.main === module) write(process.argv[2]);
module.exports = { notesFromLog, logInVersionOrder, shortNote, youVoice, fileText, write };
