/* Local lane, the shared part: what every other local-lane-*.js file stands on.
   The context main.js hands in (init), the config and log shortcuts made from it, the handlers
   table, whether a local model is set up, and what the lane is doing right now (for the heartbeat).
   The context and the activity live here only: the other files read them as base.ctx and
   base.activity, so there is one copy. Nothing here requires another local-lane file. */
const path = require('path');
const fs = require('fs');
const routing = require('./routing');
const workerFiles = require('./worker-files');

const runLogFile = () => path.join(ctx.userData(), 'local-runs.jsonl');
// which class each "chapter 9" turned out to be, so "chapter 10" next week starts from there (agent/find-out.js)
const classLogFile = () => path.join(ctx.userData(), 'class-log.json');
let ctx = null; // { userData, readConfig, dataFile, agentLog, sendToRenderer, powerSaveBlocker, powerMonitor }
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const dataFile = () => ctx.dataFile();
// the tasks file's text: it is encrypted on disk (main/tasks-file.js), so main.js hands the reader in
const readTasks = () => (ctx.readTasks ? ctx.readTasks() : fs.readFileSync(ctx.dataFile(), 'utf8'));
const agentLog = (m) => ctx.agentLog(m);
const sendToRenderer = (ch, p) => ctx.sendToRenderer(ch, p);
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };
const isMoneyTask = (t) => !!ctx.finance && (!!t.financeSeen || routing.moneyQuestion(t));
function localCfg() {
  const c = readConfig().localModel || {};
  return c.url && c.model && c.enabled !== false ? { url: String(c.url).replace(/\/+$/, ''), model: String(c.model) } : null;
}
// the worker's Downloads go on sync (agent/worker-files.js): on every heartbeat and after each browser task
const syncFiles = () => workerFiles.sync(require('./supabase').channel(readConfig()), { log: agentLog }).catch((e) => agentLog('files: sync failed: ' + (e && e.message || e)));
/* What it's doing right now, for the heartbeat (agent/worker.js), so "busy" can be told apart from stuck:
   {what, id, title, step, of, on (the tool it's in, or 'thinking'), since, stepAt}. Earlier it said busy for an
   hour with no task running, and nobody could see why */
let activity = null;
function doing(a) { activity = a ? Object.assign({ since: Date.now() }, a, a.title ? { title: String(a.title).slice(0, 80) } : {}) : null; }
module.exports = { init, handlers, handle, readConfig, dataFile, readTasks, agentLog, sendToRenderer, localCfg, isMoneyTask, runLogFile, classLogFile, syncFiles, doing,
  get ctx() { return ctx; }, get activity() { return activity; } };
