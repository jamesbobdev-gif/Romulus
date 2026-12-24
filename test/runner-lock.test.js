// One Agent run at a time (agent/runner.js). The runner needs the whole app to run, so this reads its
// source: the lock has to be held while a run gets ready, not only once an AI has been asked.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'agent', 'runner.js'), 'utf8');

test('a run that is getting ready turns a second one away', () => {
  const start = src.slice(src.indexOf('async function startAgentRun()'), src.indexOf('async function runQueuedTasks()'));
  assert.match(start, /if \(agentProc \|\| agentStarting \|\|/);
  assert.match(start, /agentStarting = true;\s*try \{ await runQueuedTasks\(\); \} finally \{ agentStarting = false; \}/);
});

test('the lock is not let go between getting ready and the run itself', () => {
  const from = src.indexOf('async function runQueuedTasks()'), to = src.indexOf("agentProc = 'running'");
  assert.ok(from > 0 && to > from);
  // agentStarting is handed over to agentProc on the same line, never dropped before it
  assert.doesNotMatch(src.slice(from, to), /agentStarting = false/);
  assert.match(src.slice(to, to + 80), /agentProc = 'running'; agentStarting = false;/);
});

test('the app counts a run that is getting ready as busy', () => {
  assert.match(src, /const isBusy = \(\) => !!\(agentProc \|\| agentStarting \|\| agentTimer\);/);
});
