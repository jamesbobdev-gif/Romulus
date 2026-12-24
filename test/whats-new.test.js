// Patch notes: made from the commits (scripts/release-notes.js), shown once after an update (renderer/js/whats-new.js)
const test = require('node:test');
const assert = require('node:assert');
const { notesFromLog, logInVersionOrder, shortNote, youVoice, keepReleased, readEntries, fileText } = require('../scripts/release-notes');
const { whatsNewPick, whatsNewDecide } = require('../renderer/js/whats-new');

test('commits between version commits become that version\'s notes; new ones go to the version being released', () => {
  const log = ['Home: new thing', 'Site: poster survey', 'v1.0.2', 'Agent: better', 'Build: tar 8', 'Health: moves to x.js (code moved only, nothing changed)', 'v1.0.1', 'Old', ''];
  assert.deepStrictEqual(notesFromLog(log, '1.0.3'), [
    { version: '1.0.3', notes: ['Home: new thing'] },
    { version: '1.0.2', notes: ['Agent: better'] },
    { version: '1.0.1', notes: ['Old'] },
  ]);
  // already released (HEAD is its version commit): nothing is put on top
  assert.strictEqual(notesFromLog(['v1.0.2', 'A'], '1.0.2')[0].version, '1.0.2');
  // a version with only skipped commits is left out
  assert.deepStrictEqual(notesFromLog(['v1.0.2', 'Site: x', 'v1.0.1', 'B'], '1.0.2').map((e) => e.version), ['1.0.1']);
});

test('notes are short: two a version at most, eight words a note at most, whole ones first', () => {
  assert.strictEqual(shortNote('Demo: food photos on the cart, 30 fps video, the yes said on Home'), 'Demo: food photos on the cart');
  assert.strictEqual(shortNote('Home: stop jumping to the bottom; keep the place'), 'Home: stop jumping to the bottom');
  assert.strictEqual(shortNote('Sync: rows (code moved only)'), 'Sync: rows');
  // cut to eight words, without a dangling "the"
  assert.strictEqual(shortNote('Home: one two three four five six the seven eight'), 'Home: one two three four five six');
  const notes = notesFromLog(['A', 'B', 'C', 'D', 'v1.0.1'], '1.0.2')[0].notes;
  assert.deepStrictEqual(notes, ['A', 'B']);
  // a note cut mid-sentence gives way to a whole one; with no whole one, only the first cut one shows
  const v159 = ['Settings: Home answers warns when health, email and notes can go to a cloud AI', 'Home: Made view removed; a wide window hides the switch', 'v1.0.1'];
  assert.deepStrictEqual(notesFromLog(v159, '1.0.2')[0].notes, ['Home: Made view removed']);
  assert.deepStrictEqual(notesFromLog([v159[0], 'Home: one two three four five six seven eight nine', 'v1.0.1'], '1.0.2')[0].notes, ['Settings: Home answers warns when health']);
  // a comma that ends a clause leaves a whole note (v1.3.165 lost the Health tab this way)
  const v165 = ['Needs-you bar: one "N need you" pill instead of a chip per task', 'Health tab: ask about your health, the week in words, where the numbers come from', 'Settings: Tabs & look is one simple list', 'v1.0.1'];
  assert.deepStrictEqual(notesFromLog(v165, '1.0.2')[0].notes, ['Health tab: ask about your health', 'Settings: Tabs & look is one simple list']);
});

test('a commit merged in after a version commit goes to the next version, not that one', () => {
  // history: base <- X (Spotify, made elsewhere) and base <- v1 (released without X); merged; then v2
  const reach = { v2: ['v2', 'X', 'v1', 'base'], v1: ['v1', 'base'], HEAD: ['new', 'v2', 'X', 'v1', 'base'] };
  const subj = { v2: 'v1.0.2', v1: 'v1.0.1', X: 'Apps: Spotify', base: 'Old', new: 'Home: new thing' };
  const git = (args) => {
    if (args.includes('--format=%H %s')) return ['v2', 'X', 'v1', 'base'].map((h) => h + ' ' + subj[h]).join('\n'); // date order: X before v1
    const tip = args.find((a) => reach[a]); const not = args.find((a) => a[0] === '^');
    return reach[tip].filter((h) => !(not && reach[not.slice(1)].includes(h))).map((h) => subj[h]).join('\n');
  };
  assert.deepStrictEqual(notesFromLog(logInVersionOrder(git), '1.0.3'), [
    { version: '1.0.3', notes: ['Home: new thing'] },
    { version: '1.0.2', notes: ['Apps: Spotify'] },
    { version: '1.0.1', notes: ['Old'] },
  ]);
});

test('each note has its details: the whole subject and the body, without code or sign-offs', () => {
  const body = 'home-sense.js sorts a message. His pick is kept so it is not asked again.\n- The date is answered with no AI\n\nCo-Authored-By: X <x@example.com>';
  const e = notesFromLog(['Home: answer now; remembers the pick\x1f' + body, 'Home: plain\x1f', 'v1.0.1'], '1.0.2')[0];
  assert.deepStrictEqual(e.notes, ['Home: answer now', 'Home: plain']);
  assert.deepStrictEqual(e.details, ['Home: answer now. Remembers the pick. Your pick is kept so it is not asked again. The date is answered with no AI', '']);
  // nothing more to say: no details at all
  assert.strictEqual(notesFromLog(['Home: plain\x1f', 'v1.0.1'], '1.0.2')[0].details, undefined);
});

test('a private session link or any other line about the commit never reaches the notes', () => {
  const link = 'https://claude.ai/code/session_0abc';
  const body = 'It now asks first.\n\nSee ' + link + ' for more.\n\nCo-Authored-By: X <x@example.com>\nClaude-Session: ' + link + '\nGenerated with [Claude Code](https://claude.com/claude-code)';
  const e = notesFromLog(['Home: answer now; remembers\x1f' + body, 'v1.0.1'], '1.0.2')[0];
  assert.deepStrictEqual(e.details, ['Home: answer now. Remembers. It now asks first.']);
});

test('work on the code itself is left out', () => {
  const log = ['Take styles.css off the repo-checks baseline; settings.css in one line ending', 'Split styles.css into a stylesheet per feature',
    'Page scripts use hostOf and escapeRe instead of 15 hand-written copies', 'Lint: one more rule', 'Checks for the written rules: a ratchet',
    'Remove a bridge listener nothing sends to', 'Updates: macOS asks once', 'v1.0.1'];
  assert.deepStrictEqual(notesFromLog(log, '1.0.2')[0].notes, ['Updates: macOS asks once']);
});

test('a released version keeps its notes, reworded ones too; the one being released is made new', () => {
  const shipped = [{ version: '1.0.3', notes: ['stale'] }, { version: '1.0.2', notes: ['By hand'] }];
  const made = [{ version: '1.0.3', notes: ['New'] }, { version: '1.0.2', notes: ['Made'] }, { version: '1.0.1', notes: ['Old'] }];
  assert.deepStrictEqual(keepReleased(made, readEntries(fileText(shipped)), '1.0.3').map((e) => e.notes[0]), ['New', 'By hand', 'Old']);
  assert.deepStrictEqual(readEntries('not notes'), []);
});

test('the notes talk to him, not about him', () => {
  assert.strictEqual(youVoice('add events to his calendar when he asks'), 'add events to your calendar when you ask');
  assert.strictEqual(youVoice('where he has to sign in'), 'where you have to sign in');
  assert.strictEqual(youVoice('unless it needs him'), 'unless it needs you');
  assert.strictEqual(youVoice('He watches; he tries; then the theme'), 'You watch; you try; then the theme');
});

test('shown once after an update, never on a fresh install, skipped versions together', () => {
  const notes = [{ version: '1.0.4', notes: ['d'] }, { version: '1.0.3', notes: ['c'] }, { version: '1.0.2', notes: ['b'] }];
  assert.strictEqual(whatsNewDecide(notes, '1.0.4', null), 'remember');
  assert.strictEqual(whatsNewDecide(notes, '1.0.4', '1.0.4'), 'none');
  assert.strictEqual(whatsNewDecide(notes, '1.0.4', '1.0.2'), 'show');
  assert.deepStrictEqual(whatsNewPick(notes, '1.0.4', '1.0.2').map((e) => e.version), ['1.0.4', '1.0.3']);
  assert.deepStrictEqual(whatsNewPick(notes, '1.0.3', '1.0.1').map((e) => e.version), ['1.0.3', '1.0.2']);
  assert.strictEqual(whatsNewDecide([], '1.0.4', '1.0.2'), 'remember'); // nothing to say
  assert.strictEqual(whatsNewDecide(notes, '1.0.10', '1.0.9'), 'remember');
  assert.strictEqual(whatsNewDecide(notes, null, '1.0.2'), 'none');
});

test('a version commit named "Romulus v1.3.175" counts as one, so its notes stay its own', () => {
  const out = notesFromLog(['Groceries: a fix', 'Romulus v1.0.2', 'Tabs: a change', 'v1.0.1', 'Older'], '1.0.3');
  assert.deepStrictEqual(out.map((e) => e.version), ['1.0.3', '1.0.2', '1.0.1']);
  assert.deepStrictEqual(out[0].notes, ['Groceries: a fix']);
});
