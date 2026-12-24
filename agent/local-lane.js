/* Local lane: the user's own model on the mini PC.
   Agent tasks assigned to the mini PC (lane 'local', or #local in the title) are worked by his own
   model through Ollama (config.json localModel: {url, model}). This computer coordinates; the model
   runs on the mini PC. It gets web_search, read_page, search_my_data (what the Tasks app already knows;
   it never asks Claude), and Qwen's browser when the mini PC's is reachable, plus his preferences and
   his LOCKED profile (which never leaves his machines). What it is doing streams to the task live
   ('agent:live'). Final clicks in its browser are refused until his yes, so the HARD RULE holds in code.
   Its tools are agent/local-tools.js, its browser agent/qwen-browser.js.

   This file is the run loop and the one door in (everything the rest of the app uses is exported here):
   which queued tasks are this computer's, claiming them, starting a run, what happens when the model
   can't be reached or a task fails, the worker's heartbeat, tidying how-tos and the daily sign-in check.
   The rest is in local-lane-*.js: -base (the context and state they all share), -model (talking to
   Ollama), -helpers (helper AIs in the cloud), -prompts (rules and tools the model is given), -task
   (one task: prompt and tool loop), -coach (coach briefs and study plans), -legion (#legion research). */
const signinWatch = require('./signin-watch');
const legion = require('./legion');
const os = require('os');
const studyPlan = require('./study-plan');
const routing = require('./routing');
const { laneOf, routeTask, privateMatch } = routing;
const { cloudOrder } = require('./ai-connections');
const { AGENT_GRACE_MS } = require('./runner');
const { howtos, claimAgentTasks, howtoFile } = require('./task-context');
const { ensureQwenBrowser, miniPcScreenshot, QWEN_BROWSER_LOCAL_PORT } = require('./qwen-browser');
const { readActions } = require('./agent-browser');
const runLog = require('./run-log');
const worker = require('./worker');
const base = require('./local-lane-base');
const { dayKey } = require('./util');
const { init, handlers, handle, readConfig, readTasks, agentLog, sendToRenderer, localCfg, isMoneyTask, runLogFile, syncFiles, doing } = base;
const { OLLAMA_DEFAULT, plainHttpRisk, mergeLocalModel, localStatus, LOCAL_DOWN_MS, UNREACHABLE, localAsk, localThink } = require('./local-lane-model');
const { runHelperOn } = require('./local-lane-helpers');
const { guideFor } = require('./local-lane-coach');
const { cloudLeadable, cloudLegionFailed, runLegionTask } = require('./local-lane-legion');
const { runLocalTask, staleMarked, forModel, localApproved, cleanStuck } = require('./local-lane-task');
const APP_VERSION = (() => { try { return require('../package.json').version; } catch (e) { return null; } })();

let localBusy = false, localTimer = null;
const isLocalLane = (t) => laneOf(t) === 'local';
function queuedLocalTasks(raw) {
  let data;
  try { data = raw != null ? require('./util').parseDoc(raw) : JSON.parse(readTasks()); } catch (e) { return []; }
  const queued = (Array.isArray(data.tasks) ? data.tasks : []).filter((t) => t.ws === 'agent' && !t.done && (t.status || 'queued') === 'queued' && isLocalLane(t))
    .map((t) => structuredClone(t)); // its own copies: the parsed save is shared with the other readers (agent/util.js parseDoc)
  // the local model's own computer takes these for every device (agent/worker.js): this one starts only its share
  const here = worker.isWorker(readConfig());
  return worker.share(queued, { worker: here, workerUp: !here && !!worker.lastSeen(), isMoney: (t) => !!t.financeSeen || routing.moneyQuestion(t) });
}
// the worker's heartbeat row (agent/worker.js), every couple of minutes while the app runs there
function workerBeat() {
  if (!worker.isWorker(readConfig())) return Promise.resolve(false);
  const c = localCfg(), l = readConfig().localModel || {}, a = require('./supabase').channel(readConfig());
  syncFiles(); // what its browser downloaded, for his other computers
  return worker.beat(a, { name: l.name, model: c && c.model, asks: !!c, busy: isBusy(), doing: nowDoing(), version: APP_VERSION, stats: runLog.summary(runLog.load(runLogFile())),
    actions: readActions(worker.ACTIONS_MAX) }); // what its browser let through, for his other computers' log
}
function scheduleLocalRun(raw) {
  if (localBusy) return;
  const queued = queuedLocalTasks(raw);
  if (!(localCfg() ? queued.length : queued.some(cloudLeadable))) return;
  clearTimeout(localTimer);
  localTimer = setTimeout(() => { localTimer = null; startLocalRun().catch((e) => { localBusy = false; agentLog('local run crashed: ' + (e && e.stack || e)); }); }, AGENT_GRACE_MS);
}
let localDownAt = 0;
/* a computer the mini PC doesn't answer leaves its tasks to one it does: it claims a task only after it has
   seen it queued for LOCAL_HOLD_MS with no taker, then passes it on as before (the mini PC may really be off) */
const LOCAL_HOLD_MS = 2 * 60 * 1000;
/* the local model's own computer (agent/worker.js) has said it's there before: a quiet spell is most likely it
   restarting, and the address here may be one it no longer has (it was a Tailscale one). Its tasks wait for it
   that long before going on, and a private one or a legion never goes on: it waits for the worker */
const WORKER_HOLD_MS = worker.GRACE_MS;
const heldSince = new Map(); // task id → when this computer first held it back
function claimableWhileDown(queued, held, now = Date.now(), { holdMs = LOCAL_HOLD_MS, waitsForWorker = () => false } = {}) {
  const ids = new Set(queued.map((t) => t.id));
  for (const id of held.keys()) if (!ids.has(id)) held.delete(id);
  return queued.filter((t) => { if (!held.has(t.id)) held.set(t.id, now); return !waitsForWorker(t) && now - held.get(t.id) >= holdMs; });
}
// "This computer runs the local model for all my devices" (agent/worker.js): on, it says so in Supabase right away
handle('local:worker', async (_e, on) => {
  const c = readConfig();
  if (on && !localCfg()) return { ok: false, error: 'Pick a model first.' };
  if (on && !worker.localAddress((c.localModel || {}).url)) return { ok: false, error: 'Only the computer the local model runs on can do this. Its address here is another computer, so this one would fail every local task. Set the address to http://localhost:11434 on that computer and switch it on there.' };
  if (on && !require('./supabase').channel(c)) return { ok: false, error: 'Turn on sync first (Settings → Sync), so your other devices can reach it.' };
  c.localModel = Object.assign({}, c.localModel); if (on) c.localModel.worker = true; else delete c.localModel.worker;
  base.ctx.writeConfig(c);
  if (on) { await workerBeat(); base.ctx.scheduleLocalRun && base.ctx.scheduleLocalRun(); }
  return { ok: true };
});
/* overlapping how-tos merged into one (agent/howtos.js compact). Done by the mini PC's model only, so
   notes from private tasks never leave his machines; on its own it waits until the mini PC is free. */
let howtoCompacting = false;
async function compactHowtos(asked) {
  const c = localCfg();
  if (!c) return { ok: false, error: 'Compacting uses the local model, and it isn’t set up.' };
  if (howtoCompacting || (!asked && localBusy)) return { ok: false, error: 'Busy, try again in a minute.' };
  howtoCompacting = true;
  try {
    const before = howtos.load(howtoFile());
    const r = await howtos.compact(before, { ask: (m, s) => localAsk(c, m, s), today: dayKey(new Date()) });
    if (r.merged) {
      // a how-to learned or deleted while the model was writing isn't lost or brought back
      const had = new Set(before.map((h) => h.id)), now = howtos.load(howtoFile()), still = new Set(now.map((h) => h.id));
      howtos.save(howtoFile(), r.list.filter((h) => !had.has(h.id) || still.has(h.id)).concat(now.filter((h) => !had.has(h.id))));
      agentLog('compacted how-tos: ' + r.merged + ' group' + (r.merged > 1 ? 's' : '') + ' merged');
    }
    return { ok: true, merged: r.merged };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { howtoCompacting = false; }
}
handle('howtos:compact', () => compactHowtos(true));
// no local model set up here: its legions are led by a cloud AI; anything else on the local lane waits as before
async function startCloudLegions() {
  const mine = queuedLocalTasks().filter(cloudLeadable);
  if (!mine.length) return;
  localBusy = true;
  const awake = base.ctx.powerSaveBlocker.start('prevent-app-suspension');
  try {
    const tasks = await claimAgentTasks(mine, 'local');
    if (!tasks.length) return;
    sendToRenderer('agent:working', { ids: tasks.map((t) => t.id), lane: 'local' });
    for (const t of tasks) await runLegionTask(null, t).catch((e) => cloudLegionFailed(t, e));
  } finally {
    localBusy = false; doing(null);
    base.ctx.powerSaveBlocker.stop(awake);
    scheduleLocalRun();
  }
}
async function startLocalRun() {
  const c = localCfg();
  if (localBusy) return;
  // the app's files were swapped while it ran: its instructions may read back as another file's bytes, so the tasks wait
  // for the restart that is coming, as in agent/runner.js (main/app-files.js)
  if (base.ctx.appFilesStale && base.ctx.appFilesStale()) return;
  if (!c) return startCloudLegions();
  // the worker's heartbeat as of now, not as of the last time the status line asked: with the window in the
  // tray that copy goes stale, and this computer took Lupa's tasks while Lupa was answering
  if (!worker.isWorker(readConfig())) await worker.present(require('./supabase').channel(readConfig())).catch(() => null);
  const queued = queuedLocalTasks();
  if (!queued.length) return;
  localBusy = true; doing({ what: 'starting a run' }); // claiming, and checking it can reach its model
  // a long run on the mini PC (10–30 min) must not be cut off by this computer idling to sleep. Closing
  // the lid still sleeps it (Windows' lid setting), so a sleep during the run is noticed and the task starts over on waking
  const awake = base.ctx.powerSaveBlocker.start('prevent-app-suspension');
  let slept = false; const onSuspend = () => { slept = true; agentLog('local: this computer went to sleep mid-task'); };
  base.ctx.powerMonitor.on('suspend', onSuspend);
  try {
    // the mini PC is off or off the network: one quick look (or one that failed just now) instead of
    // waiting out a timeout on every task in turn; looked at before claiming, so a computer that can reach it gets them
    let down = Date.now() - localDownAt < LOCAL_DOWN_MS;
    if (!down && !(await localStatus({ direct: true })).online) { down = true; localDownAt = Date.now(); }
    let mine = queued;
    if (down) {
      const before = heldSince.size;
      // the local model's own computer has been heard from: its tasks wait for it to come back
      const known = !worker.isWorker(readConfig()) && worker.workerState(worker.lastDoc()) !== 'none';
      mine = claimableWhileDown(queued, heldSince, Date.now(), known ? { holdMs: WORKER_HOLD_MS, waitsForWorker: (t) => !!privateMatch(t) || (legion.isLegion(t) && !cloudLeadable(t)) } : undefined);
      if (heldSince.size > before) agentLog('local: the mini PC isn’t reachable from here: leaving ' + (heldSince.size - before) + ' task(s) for '
        + (known ? 'it to come back (up to ' + Math.round(WORKER_HOLD_MS / 60000) + ' min; private ones wait for it)' : 'a computer that can reach it'));
      if (!mine.length) return;
    } else heldSince.clear();
    const tasks = await claimAgentTasks(mine, 'local');
    if (!tasks.length) { agentLog('local: every queued task was taken'); return; }
    tasks.forEach((t) => heldSince.delete(t.id));
    sendToRenderer('agent:working', { ids: tasks.map((t) => t.id), lane: 'local', reasons: Object.fromEntries(tasks.filter((t) => !t.lane).map((t) => [t.id, routeTask(t).reason])),
    // a study plan or coach task a cloud AI had: his pill moves to the local model with it (routing.js laneOf, while Lupa answers)
    moved: tasks.filter((t) => t.lane === 'claude' && guideFor(t)).map((t) => t.id) });
    // nobody took them in time: they all go to the cloud AIs at once
    if (down) agentLog('local: the mini PC isn’t reachable: passing ' + tasks.length + ' task(s) on');
    for (const t of tasks) {
      // this computer slept (mid-task or before this one): not a failure, it starts over now it's awake
      if (slept) { sendToRenderer('agent:waiting', { ids: [t.id], until: Date.now(), slept: true }); continue; }
      // the worker has no Finance: a money question no computer with Finance took is answered with where it can run
      if (worker.isWorker(readConfig()) && (t.financeSeen || routing.moneyQuestion(t))) {
        sendToRenderer('agent:results', [{ id: t.id, lane: 'local', status: 'needs-you', options: undefined, pref: null,
          note: 'This one is about your money, and your Finance tab lives on your computer, not here. Open the app on your computer (with Finance set up there), then reply “try again”.' }]);
        continue;
      }
      // a legion whose local model stayed out of reach past the hold: a cloud AI leads it instead
      if (down && cloudLeadable(t)) { await runLegionTask(null, t).catch((e) => cloudLegionFailed(t, e)); continue; }
      if (down) { await localFailed(c, t, 'fetch failed (not reachable)'); continue; }
      await (legion.isLegion(t) ? runLegionTask(c, t) : runLocalTask(c, t)).then(() => { localDownAt = 0; }).catch(async (e) => {
        const msg = String(e && e.message || e);
        if (slept) {
          agentLog('local task cut off: ' + msg + ' (this computer slept): queued again');
          sendToRenderer('agent:waiting', { ids: [t.id], until: Date.now(), slept: true });
          return;
        }
        if (UNREACHABLE.test(msg)) { down = true; localDownAt = Date.now(); }
        await localFailed(c, t, msg);
      });
    }
  } finally {
    localBusy = false; doing(null);
    base.ctx.powerSaveBlocker.stop(awake);
    base.ctx.powerMonitor.removeListener('suspend', onSuspend);
    scheduleLocalRun(); // anything queued meanwhile
  }
}
// a local task that couldn't finish: the cloud AIs take over, unless it's private or about his money (then it waits for him)
async function localFailed(c, t, msg) {
  agentLog('local task failed: ' + msg);
  const where = c.url.replace(/^https?:\/\//, '');
  const unreachable = UNREACHABLE.test(msg) || /abort/i.test(msg);
  const money = isMoneyTask(t); // only the local model reads Finance, so a cloud AI could only guess
  const stuck = unreachable
    ? { reason: 'The local model isn’t reachable at ' + where + '.' + (money ? ' This one is about your money, so it waits for the local model.' : ''), fix: 'Check it’s switched on and on Wi-Fi, then reply “try again”.' }
    : /timed? ?out/i.test(msg)
    ? { reason: 'The local model’s model stopped answering (' + msg.slice(0, 120) + ').', fix: 'Reply “try again”. If it keeps happening, restart Ollama on the local model, or switch this to Claude.' }
    : { reason: 'Something went wrong: ' + msg.slice(0, 150), fix: 'Reply “try again”, or switch it to Claude.' };
  if (cloudOrder().length && !money && !privateMatch(t) && !legion.isLegion(t) && (!guideFor(t) || (guideFor(t) === studyPlan && unreachable))) { // a legion or a coach task never goes to the cloud whole; a study plan does once Lupa can't be reached (agent/skills/study-plan.md)
    sendToRenderer('agent:results', [{ id: t.id, lane: 'local', handoff: stuck.reason }]);
    return;
  }
  const shot = unreachable ? null : await miniPcScreenshot().catch(() => null); // no screenshot from a mini PC that isn't there
  sendToRenderer('agent:results', [{ id: t.id, lane: 'local', status: 'needs-you', options: undefined, pref: null, stuck, shot,
    note: 'The local model couldn’t finish this one. ' + stuck.reason }]);
}

/* Once a day (agent/signin-watch.js): is he still signed in to his school sites on the mini PC? Run when
   The local model is idle, holding it busy meanwhile so a task doesn't start in the same browser halfway through.
   force: run now even if it already ran today. */
async function checkSignins(force) {
  if (!localCfg() || localBusy || howtoCompacting) return { ok: false, error: 'Busy, try again in a minute.' };
  if (!force && !signinWatch.due(base.ctx.userData())) return { ok: true, skipped: true };
  localBusy = true; doing({ what: 'daily sign-in check' });
  try {
    if (!(await ensureQwenBrowser())) return { ok: false, error: 'The local model’s browser isn’t reachable.' };
    const r = routing.getRouting().sites;
    const sites = (Array.isArray(r) ? r : String(r || '').split(/[\n,]+/)).map((x) => String(x).trim()).filter(Boolean);
    const out = await signinWatch.dailyCheck({ port: QWEN_BROWSER_LOCAL_PORT, sites, send: sendToRenderer, userData: base.ctx.userData(), log: agentLog });
    return { ok: true, sites: out };
  } finally {
    localBusy = false; doing(null);
    scheduleLocalRun(); // a task that came in meanwhile
  }
}

const isBusy = () => localBusy || howtoCompacting;
const nowDoing = () => base.activity ? Object.assign({}, base.activity) : howtoCompacting ? { what: 'tidying how-to notes' } : null;
module.exports = { init, handlers, runHelperOn, localThink, localStatus, workerBeat, mergeLocalModel, plainHttpRisk, OLLAMA_DEFAULT, scheduleLocalRun, startLocalRun, compactHowtos, staleMarked, forModel, localApproved, cleanStuck, isBusy, checkSignins, claimableWhileDown, LOCAL_HOLD_MS, WORKER_HOLD_MS };
