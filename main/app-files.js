/* The app's own files replaced while it runs. The installed app reads its code and prompts out of one packed file
   (resources/app.asar) through a table of where each file sits in it, read once at start. When that file is swapped
   for another while the app is open (a fix copied in by hand, not through an update, which only installs once the app
   has quit), the table no longer matches: every read after that gets the right number of bytes from the wrong place.
   On 2026-12-16 the Agent's instructions came out as 28 KB of another file's code and its browser launcher came out
   broken, so Claude was sent nonsense and had no browser for a grocery order.
   So: what the file was at start is noted, and looked at again every minute. Once it has changed, Agent runs wait
   (agent/runner.js asks stale()), and the app restarts itself as soon as no agent work is running and nobody has
   touched the computer for a minute; the new copy reads the new file properly and picks the waiting tasks up.
   The runner can also report instructions that came out garbled (damaged()), which restarts it the same way, for a
   swap this check misses or a build packed wrong. Logic up top, without Electron, so test/app-files.test.js loads it. */

const path = require('path');
const crypto = require('crypto');
// Electron reads a path ending in .asar as a folder; the file itself only through original-fs
const ofs = (() => { try { return require('original-fs'); } catch (e) { return require('fs'); } })();

const LOOK_EVERY_MS = 60 * 1000;
const IDLE_ENOUGH_SEC = 60;
const HEAD_BYTES = 64 * 1024; // the table of files sits at the start, and any repack rewrites it

// what the file is now: size, time and the start of it (a copy can keep the old file's time) → object, or null
function stampOf(file, fsImpl = ofs) {
  let fd = null;
  try {
    const st = fsImpl.statSync(file);
    fd = fsImpl.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(HEAD_BYTES, st.size));
    const n = fsImpl.readSync(fd, buf, 0, buf.length, 0);
    return { size: st.size, mtimeMs: Math.round(st.mtimeMs), head: crypto.createHash('sha1').update(buf.subarray(0, n)).digest('hex') };
  } catch (e) {
    return null;
  } finally {
    if (fd != null) try { fsImpl.closeSync(fd); } catch (e) {}
  }
}

// replaced since start: both looked at, and anything differs (a file missing for a moment, mid-copy, isn't yet)
function replaced(before, now) {
  if (!before || !now) return false;
  return before.size !== now.size || before.mtimeMs !== now.mtimeMs || before.head !== now.head;
}

// restart now: something is wrong with the files, no agent work is running, and he hasn't touched the computer for a minute
function shouldRestart({ stale, busy, idleSec }) {
  return !!stale && !busy && idleSec >= IDLE_ENOUGH_SEC;
}

let ctx = null; // { isPackaged, agentLog, powerMonitor, busy }
let file = null, atStart = null, why = '', restarting = false, timer = null;
function init(c) { ctx = c; }

// a packed app only: a run from source (npm start) reads the repo's files, which can change freely
function start() {
  if (!ctx || !ctx.isPackaged || !process.resourcesPath) return;
  file = path.join(process.resourcesPath, 'app.asar');
  atStart = stampOf(file);
  if (!atStart) return; // not packed into an asar (a Linux AppImage still is; its file is mounted and never changes)
  timer = setInterval(look, LOOK_EVERY_MS);
}

function look() {
  if (!why && replaced(atStart, stampOf(file))) {
    why = 'the app’s files were replaced while it was running (by hand, not by an update)';
    ctx.agentLog(why + ': Agent runs wait, and it restarts once nothing is running');
  }
  if (shouldRestart({ stale: !!why, busy: ctx.busy(), idleSec: ctx.powerMonitor.getSystemIdleTime() })) restart();
}

// the runner found its instructions garbled: the same as a replaced file
function damaged(what) {
  if (why) return;
  if (!ctx.isPackaged) { ctx.agentLog((what || 'the app’s files read back garbled') + ' (a run from source: fix the file)'); return; }
  why = what || 'the app’s files read back garbled';
  ctx.agentLog(why + ': Agent runs wait, and it restarts once nothing is running');
  if (!timer) timer = setInterval(look, LOOK_EVERY_MS);
}

function stale() { return !!why; }

function restart() {
  if (restarting) return;
  restarting = true;
  clearInterval(timer);
  const { app } = require('electron');
  // run as a service (the mini PC), the service starts it again; opening a copy here too would make two (main/updater.js)
  if (require('./updater').runByService(process.env)) ctx.agentLog('restarting: closing; the service starts it again');
  else { ctx.agentLog('restarting to read its files again'); app.relaunch(); }
  app.quit();
}

module.exports = { init, start, damaged, stale, stampOf, replaced, shouldRestart, IDLE_ENOUGH_SEC };
