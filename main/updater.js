/* Updates for the installed app. New versions come from the public releases repo on GitHub
   (jamesbobdev-gif/romulus-releases, see "publish" in package.json; `npm run release` puts them there).
   By default the app asks first: when a new version is out, the window shows "Romulus 1.0.9 is out" with
   Update / Not now (renderer/js/update-desktop.js) and the tray menu offers it too. Update downloads it,
   then the window offers "Restart now". Not now skips that version until the next one comes out.
   The answer is shared through sync (renderer/js/update-sync.js): Update on one device updates the others
   without asking (they download it and install on quit or when idle), and Not now holds for all of them.
   Settings → Updates can switch to "Automatically": the old way, downloading quietly in the background.
   Either way, a downloaded version installs on the next quit, or once the computer has sat idle a while
   and no agent work is running (the app lives in the tray and is rarely quit), or right away from
   "Restart now" / the tray's "Restart to update".
   Runs on Windows, Linux (AppImage) and macOS alike. On a Mac the update only installs once the app is
   code-signed (the release workflow builds it unsigned until an Apple certificate is added); until then
   the check fails quietly and is logged. The phone updates itself through mobile/update-phone.js. */

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const IDLE_CHECK_MS = 10 * 60 * 1000;
const IDLE_ENOUGH_SEC = 15 * 60;

let ctx = null; // { isPackaged, agentLog, powerMonitor, busy, onUpdate, sendToWindow, readConfig, writeConfig }
function init(c) { ctx = c; }

let offered = null; // a version that's out and waiting for his yes
let downloading = null; // the version downloading now
let ready = null; // the version waiting to install

/* A sleeping laptop wakes for a few seconds now and then (a nudged mouse, the charger). To the app that moment
   looks like hours of idle, so the install used to start in it, and the installer was then frozen half-way when
   the computer went back to sleep. It finished only after he opened the lid, and closed the app each time he
   opened it until it was done (2026-12-14). So the computer must also have been awake a while: a clock looked at
   every half minute tells how long, since a gap between two looks is time it spent asleep. */
const AWAKE_LOOK_MS = 30 * 1000;
const AWAKE_ENOUGH_MS = 5 * 60 * 1000;
// how long the computer has been awake: { from: awake since, last: the last look, now } → ms
function awakeFor({ from, last, now }) {
  if (now - last > 3 * AWAKE_LOOK_MS) return 0; // it slept since the last look: awake only just now
  return Math.max(0, now - from);
}

// install only when nobody is using the computer, the agent isn't mid-task, and it isn't about to fall asleep again
function shouldInstallNow({ idleSec, busy, awakeMs }) {
  return idleSec >= IDLE_ENOUGH_SEC && !busy && (awakeMs == null || awakeMs >= AWAKE_ENOUGH_MS);
}

/* A computer that runs the local model for every device (localModel.worker, on Linux: the same test as
   main/store.js) has nobody at it to press Update, and the yes from another device only arrives through
   sync. When its sync is broken, the fix for that is in the very update it is waiting to be told about,
   so it stays on the old version for good. It updates by itself, whatever Settings says. */
function unattended(cfg, platform) {
  return (platform || process.platform) === 'linux' && !!((cfg && cfg.localModel) || {}).worker;
}

// 'ask' (the default) or 'auto'
function mode(cfg, platform) { return cfg && (cfg.updates === 'auto' || unattended(cfg, platform)) ? 'auto' : 'ask'; }

// 1.0.10 is newer than 1.0.9 (the same as renderer/js/update-sync.js)
function versionNewer(candidate, current) {
  const a = String(candidate || '').replace(/^v/i, '').split('.').map(Number);
  const b = String(current || '').replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (isNaN(x) || isNaN(y)) return false;
    if (x !== y) return x > y;
  }
  return false;
}

// what to do with a version that just turned up: download it (automatic, or he said Update to it here or on
// another device), offer it, or nothing (he said Not now to it)
function onAvailable(version, cfg) {
  if (mode(cfg) === 'auto') return 'download';
  if (cfg && cfg.updateYes && cfg.updateYes === version) return 'download'; // the version he said yes to, exactly: a "yes" row naming 999 approves nothing
  return cfg && cfg.updateSkip === version ? 'skip' : 'offer';
}

// what the window shows: { state: 'none' | 'offered' | 'downloading' | 'ready', version, percent? }
let percent = 0;
function state() {
  if (ready) return { state: 'ready', version: ready };
  if (downloading) return { state: 'downloading', version: downloading, percent };
  if (offered) return { state: 'offered', version: offered };
  return { state: 'none' };
}
function tell() {
  ctx.sendToWindow('update:state', state());
  ctx.onUpdate(ready ? { label: 'Restart to update (' + ready + ')', click: installNow }
    : offered && !downloading ? { label: 'Update to ' + offered + '…', click: accept }
    : null);
}

function updater() { return require('electron-updater').autoUpdater; }

/* Linux (AppImage). electron-updater installs by deleting the app's file and then moving the new one to where it
   was, and it does that as the app quits. A quit that is cut short between the two (systemd stopping the mini
   PC's service takes the screen away with it) leaves no app at all, and the service then fails to start for good
   (2026-11-28). So here the new file goes in as soon as it has downloaded: copied next to the old one, checked,
   then renamed over it, which is one step, so there is always an app at that path. The copy that is running
   carries on from the file it opened; "installing" is only a restart, and any restart at all brings up the new
   version. The file keeps its name, also when that name has the old version number in it.
   placeAppImage → { ok } or { ok: false, error } (the old file is untouched then). */
function ownsInstall() { return process.platform === 'linux' && !!process.env.APPIMAGE; }
function placeAppImage(src, dest, sha512) {
  const fs = require('fs'), tmp = dest + '.new';
  try {
    fs.copyFileSync(src, tmp);
    const sum = require('crypto').createHash('sha512').update(fs.readFileSync(tmp)).digest('base64');
    if (sha512 && sum !== sha512) throw new Error('the downloaded file does not match its checksum');
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, dest);
    return { ok: true };
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (e2) {}
    return { ok: false, error: (e && e.message) || String(e) };
  }
}
let placed = false; // the new version is already the app's file: a restart is all that's left

function start() {
  if (!ctx.isPackaged) return; // dev runs update by hand
  const autoUpdater = updater();
  autoUpdater.autoDownload = false; // downloads after his yes, or right away in automatic mode
  autoUpdater.autoInstallOnAppQuit = !ownsInstall(); // only matters once something has downloaded (an AppImage: placeAppImage, above)
  autoUpdater.logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} }; // errors arrive once, below
  autoUpdater.on('update-available', (info) => {
    if (ready || downloading) return;
    const what = onAvailable(info.version, ctx.readConfig());
    if (what === 'skip') return;
    if (what === 'download') { download(info.version); return; }
    if (offered === info.version) return;
    offered = info.version;
    ctx.agentLog('update: ' + info.version + ' is out; asking');
    tell();
  });
  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round((p && p.percent) || 0);
    if (pct === percent) return;
    percent = pct;
    ctx.sendToWindow('update:state', state());
  });
  autoUpdater.on('update-downloaded', (info) => {
    if (ready) return;
    if (ownsInstall()) {
      const f = (info.files || []).find((x) => /\.AppImage$/i.test(String(x.url || '')));
      const r = placeAppImage(info.downloadedFile, process.env.APPIMAGE, f && f.sha512);
      if (!r.ok) { // the old version stays as it was; the next check tries again
        ctx.agentLog('update: ' + info.version + ' downloaded but could not be put in place: ' + r.error);
        downloading = null; tell();
        return;
      }
      placed = true;
    }
    ready = info.version;
    downloading = null; offered = null;
    ctx.agentLog('update: ' + info.version + (placed ? ' in place; starts on the next restart, or when the computer is idle' : ' ready; installs on quit or when the computer is idle'));
    tell();
    let awakeFrom = Date.now(), lastLook = Date.now();
    setInterval(() => {
      const now = Date.now();
      if (!awakeFor({ from: awakeFrom, last: lastLook, now })) awakeFrom = now;
      lastLook = now;
    }, AWAKE_LOOK_MS);
    setInterval(() => {
      const awakeMs = awakeFor({ from: awakeFrom, last: lastLook, now: Date.now() });
      if (shouldInstallNow({ idleSec: ctx.powerMonitor.getSystemIdleTime(), busy: ctx.busy(), awakeMs })) installNow();
    }, IDLE_CHECK_MS);
  });
  autoUpdater.on('error', (e) => {
    ctx.agentLog('update: ' + (e && e.message || e));
    if (downloading) { offered = downloading; downloading = null; tell(); } // the download broke: offer it again
  });
  started = true;
  setTimeout(checkNow, 60 * 1000);
  setInterval(checkNow, CHECK_EVERY_MS);
}

let started = false;
// early access (a paid plan, Settings → Device sync): versions published as pre-releases are offered too
function earlyAccess(cfg) { return !!(cfg && cfg.earlyAccess); }
/* Pre-releases are looked at only by a released version. A version with a tag of its own (a build made on his
   computer, "1.3.32-local.1") makes the update library look for releases on a channel of that name ("local"),
   find none, and stop with "No published versions on GitHub", every time, for good. Such a build takes the
   newest full release instead. */
function wantsPrerelease(cfg, version) { return earlyAccess(cfg) && !/-/.test(String(version || '')); }
function checkNow() {
  if (!started) return;
  const u = updater();
  u.allowPrerelease = wantsPrerelease(ctx.readConfig(), u.currentVersion && u.currentVersion.version);
  u.checkForUpdates().catch(() => {}); // offline: try again next time
}

function download(version) {
  downloading = version; percent = 0;
  ctx.agentLog('update: downloading ' + version);
  tell();
  updater().downloadUpdate().catch(() => {}); // a failure arrives on 'error'
}

// he said Update
function accept() {
  if (!offered || downloading || ready) return state();
  const cfg = ctx.readConfig();
  if (!cfg.updateYes || versionNewer(offered, cfg.updateYes)) { cfg.updateYes = offered; ctx.writeConfig(cfg); }
  download(offered);
  return state();
}

// the answer he gave on any device, from sync ({ yes, no }: renderer/js/update-sync.js)
function shared(doc) {
  if (!doc) return state();
  const cfg = ctx.readConfig();
  let changed = false;
  if (doc.yes && (!cfg.updateYes || versionNewer(doc.yes, cfg.updateYes))) { cfg.updateYes = String(doc.yes); changed = true; }
  if (doc.no && doc.no !== cfg.updateSkip) { cfg.updateSkip = String(doc.no); changed = true; }
  if (changed) ctx.writeConfig(cfg);
  if (offered && !downloading && !ready) {
    const what = onAvailable(offered, cfg);
    if (what === 'download') { ctx.agentLog('update: ' + offered + ' approved on another device'); download(offered); }
    else if (what === 'skip') { offered = null; tell(); }
  } else if (!offered && !downloading && !ready && cfg.updateYes && versionNewer(cfg.updateYes, ctx.version)) {
    checkNow(); // a newer version he said yes to that this computer hasn't seen yet: look now, not in 4 hours
  }
  return state();
}

// he said Not now: that version isn't offered again; the next one is
function skip() {
  if (!offered) return state();
  const cfg = ctx.readConfig();
  cfg.updateSkip = offered;
  ctx.writeConfig(cfg);
  ctx.agentLog('update: skipping ' + offered);
  offered = null;
  tell();
  return state();
}

/* Run as a service (minipc/romulus.service sets ROMULUS_SERVICE=1), the service starts the app again by itself
   once it quits. Opening a copy here as well made two: the one opened here took the app's only place, outside the
   service and without its screen, and went quiet, while the service's copy found the place taken, quit, and was
   started again every 15 seconds for hours, so local tasks sat waiting (2026-12-16). A service's copy only quits. */
function runByService(env) { return !!(env && env.ROMULUS_SERVICE); }

function installNow() {
  if (!ready) return;
  ctx.agentLog('update: installing ' + ready);
  if (placed) {
    // the new file is the app already: open it and close this one, or as a service only close it
    const { app } = require('electron');
    if (runByService(process.env)) ctx.agentLog('update: closing; the service starts ' + ready);
    else {
      try {
        require('child_process').spawn(process.env.APPIMAGE, process.argv.slice(1), { detached: true, stdio: 'ignore',
          env: Object.assign({}, process.env, { APPIMAGE_SILENT_INSTALL: 'true' }) }).unref();
      } catch (e) { ctx.agentLog('update: could not reopen: ' + e.message); }
    }
    app.quit();
    return;
  }
  // silent install, then the new version opens on its own
  updater().quitAndInstall(true, true);
}

const handlers = {
  'update:state': () => state(),
  'update:accept': () => accept(),
  'update:skip': () => skip(),
  'update:shared': (_e, doc) => shared(doc && typeof doc === 'object' ? { yes: doc.yes, no: doc.no } : null),
  'update:install': () => { installNow(); return state(); },
  'update:get-mode': () => mode(ctx.readConfig()),
  'update:get-early': () => earlyAccess(ctx.readConfig()),
  'update:set-early': (_e, on) => {
    const cfg = ctx.readConfig();
    cfg.earlyAccess = !!on;
    ctx.writeConfig(cfg);
    checkNow(); // look now, so a pre-release that's out shows up without waiting 4 hours
    return cfg.earlyAccess;
  },
  'update:set-mode': (_e, m) => {
    const cfg = ctx.readConfig();
    cfg.updates = m === 'auto' ? 'auto' : 'ask';
    ctx.writeConfig(cfg);
    if (cfg.updates === 'auto' && offered && !downloading && !ready) download(offered); // the one he was asked about goes ahead
    return cfg.updates;
  },
};

module.exports = { init, start, wantsPrerelease, installNow, placeAppImage, runByService, shouldInstallNow, awakeFor, mode, unattended, onAvailable, versionNewer, shared, handlers };
