// Patch notes: made from the commits (scripts/release-notes.js), shown once after an update (renderer/js/whats-new.js)
const test = require('node:test');
const assert = require('node:assert');
const { notesFromLog, youVoice } = require('../scripts/release-notes');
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
