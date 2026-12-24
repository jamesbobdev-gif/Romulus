/* Screen time on a computer (the Screen time tab, renderer/js/screen-time-view.js): four times a minute, while he
   is at the keyboard, the name of the program and window in front is turned into a kind and a short name
   (renderer/js/screen-time.js sctClassify) and the seconds are added up by the minute. The page collects them
   ('screen:take') and keeps them with the rest of his data; nothing is written to disk here, and a window's title
   never leaves this file except to his own model.
   When the name alone doesn't say what he is doing (a web page nobody has a rule for), his own model is asked
   about the title (never a cloud AI), and only if he switched that on, about a small picture of that one window, which
   is held in memory for the one question and dropped. Password managers, banks, sign-in pages, private browser
   windows and the Finance tab are never asked about and never pictured.
   Off until he turns it on in the tab; the tray menu can pause it. Windows reads the window through one
   PowerShell process kept open (no native module to build); a Mac reads the program's name only; not on Linux. */
const { spawn, execFile } = require('child_process');
const core = require('../renderer/js/screen-time');

const SAMPLE_MS = 15000;         // how often the front window is read
const IDLE_SEC = 180;            // no key or mouse for this long: he's away
const IDLE_WATCH_SEC = 30 * 60;  // ...unless a film or a call is in front
const ASK_GAP_MS = 20000, ASKS_AN_HOUR = 40, SHOT_W = 960;

let ctx = null; // { readPicture, powerMonitor, sendToRenderer, agentLog, refreshTrayMenu }
let on = false, shots = false, paused = false, timer = null, reader = null;
let buf = new Map();       // minute|label|kind → seconds, until the page takes them
const guesses = new Map(); // a window his own model was asked about → {cat, label} or null (it couldn't tell)
let asking = false, lastAsk = 0, askTimes = [], noModelUntil = 0, lastCat = null;
function init(c) { ctx = c; }

const can = () => process.platform === 'win32' || process.platform === 'darwin';

/* ── the window in front ── */
const CS = String.raw`
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class RomulusFront {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static string Title(out uint pid, out long hwnd) {
    pid = 0; hwnd = 0;
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return "";
    hwnd = h.ToInt64();
    GetWindowThreadProcessId(h, out pid);
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    return sb.ToString();
  }
}`;
// one line in ("q"), one line out: the program's file name, how it names itself, the window's title and its handle, as base64 of UTF-8 JSON
const PS = 'Add-Type -TypeDefinition @\'\n' + CS + '\n\'@\n' +
  '[Console]::Out.WriteLine("ready"); [Console]::Out.Flush()\n' +
  'while ($null -ne ($line = [Console]::In.ReadLine())) {\n' +
  '  $o = @{ app = ""; name = ""; title = ""; hwnd = "" }\n' +
  '  try {\n' +
  '    $procId = [uint32]0; $hw = [int64]0\n' +
  '    $o.title = [RomulusFront]::Title([ref]$procId, [ref]$hw); $o.hwnd = [string]$hw\n' +
  '    if ($procId -gt 0) {\n' +
  '      $p = Get-Process -Id $procId -ErrorAction Stop\n' +
  '      $o.app = $p.ProcessName\n' +
  '      try { $o.name = $p.MainModule.FileVersionInfo.FileDescription } catch {}\n' +
  '    }\n' +
  '  } catch {}\n' +
  '  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($o | ConvertTo-Json -Compress))))\n' +
  '  [Console]::Out.Flush()\n' +
  '}\n';

function startReader() {
  if (reader || process.platform !== 'win32') return;
  let p;
  try {
    p = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  } catch (e) { ctx.agentLog('screen time: PowerShell would not start: ' + (e && e.message || e)); return; }
  const r = { p, ready: false, waiting: null, text: '' };
  reader = r;
  p.stdout.on('data', (d) => {
    r.text += d.toString('utf8');
    let i;
    while ((i = r.text.indexOf('\n')) !== -1) {
      const line = r.text.slice(0, i).trim(); r.text = r.text.slice(i + 1);
      if (!r.ready) { if (line === 'ready') r.ready = true; continue; }
      const w = r.waiting; r.waiting = null;
      if (!w) continue;
      try { w(JSON.parse(Buffer.from(line, 'base64').toString('utf8'))); } catch (e) { w(null); }
    }
  });
  const gone = () => { if (reader === r) reader = null; if (r.waiting) { r.waiting(null); r.waiting = null; } };
  p.on('error', gone); p.on('exit', gone);
  p.stdin.on('error', () => {});
}
function stopReader() {
  const r = reader; reader = null;
  if (r) { try { r.p.stdin.end(); } catch (e) {} setTimeout(() => { try { r.p.kill(); } catch (e) {} }, 500); }
}
// → {app, name, title} or null
function front() {
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      execFile('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'], { timeout: 5000 },
        (err, out) => { const n = String(out || '').trim(); resolve(err || !n ? null : { app: n, name: n, title: '' }); });
    });
  }
  return new Promise((resolve) => {
    startReader();
    const r = reader;
    if (!r || !r.ready || r.waiting) return resolve(null); // still starting, or the last question isn't answered yet
    const t = setTimeout(() => { if (r.waiting === done) { r.waiting = null; resolve(null); } }, 5000);
    const done = (o) => { clearTimeout(t); resolve(o && (o.app || o.name) ? o : null); };
    r.waiting = done;
    try { r.p.stdin.write('q\n'); } catch (e) { r.waiting = null; clearTimeout(t); resolve(null); }
  });
}

/* ── asking his own model about a window the rules don't know ── */
function financeShowing() { try { return require('./window').financeShowing(); } catch (e) { return false; } }
// a picture of one window only (hwnd: its handle, as front() gave it), never the whole screen: what is open beside
// it stays out. Windows names a window's capture source by its handle ('window:<handle>:0'); no match, no picture
async function picture(hwnd) {
  try {
    hwnd = String(hwnd || '');
    if (!/^[1-9][0-9]*$/.test(hwnd)) return null;
    const { desktopCapturer } = require('electron');
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: SHOT_W, height: SHOT_W } });
    const src = sources.find((s) => String(s.id).split(':')[1] === hwnd);
    if (!src || src.thumbnail.isEmpty()) return null;
    return { mime: 'image/jpeg', b64: src.thumbnail.toJPEG(60).toString('base64') };
  } catch (e) { return null; }
}
async function askOnce(w, image) {
  const r = await ctx.readPicture(core.sctAskWords(w, !!image), image, 40, null, { lane: 'local', plain: true, stepMs: 45000 });
  if (!r || r.why || !r.text) return { none: true }; // no model of his own here, or it didn't answer
  return { guess: core.sctParseGuess(r.text) };
}
function mayAsk(now) {
  if (asking || now < noModelUntil || now - lastAsk < ASK_GAP_MS || !ctx.readPicture) return false;
  askTimes = askTimes.filter((t) => now - t < 3600000);
  return askTimes.length < ASKS_AN_HOUR;
}
async function ask(w, key) {
  const now = Date.now();
  asking = true; lastAsk = now; askTimes.push(now);
  try {
    let r = await askOnce(w, null);
    if (r.none) { noModelUntil = Date.now() + 10 * 60000; return; }
    if (!r.guess && shots && on && !paused && !financeShowing()) {
      // a picture only of the window that was asked about: if something else came to the front meanwhile, none is taken
      const again = await front(), c = again && core.sctClassify(again);
      if (c && !c.private && core.sctAskKey(again) === key) {
        const image = await picture(again.hwnd);
        if (image) r = await askOnce(w, image); // the picture is this one variable: it goes out of reach as this returns
      }
    }
    if (r.none) { noModelUntil = Date.now() + 10 * 60000; return; }
    if (guesses.size > 600) guesses.delete(guesses.keys().next().value);
    guesses.set(key, r.guess || null);
  } catch (e) {
    noModelUntil = Date.now() + 10 * 60000;
  } finally { asking = false; }
}

/* ── the samples ── */
function add(at, label, cat, sec) {
  label = String(label).split('|').join(' ');
  const k = Math.floor(at / 60000) * 60000 + '|' + label + '|' + cat;
  buf.set(k, (buf.get(k) || 0) + sec);
  if (buf.size > 6000) buf.delete(buf.keys().next().value); // the page hasn't collected for a day: the oldest minutes go
}
async function sample() {
  if (!on || paused) return;
  const pm = ctx.powerMonitor;
  try { if (pm.getSystemIdleState(1) === 'locked') return; } catch (e) {}
  let idle = 0; try { idle = pm.getSystemIdleTime(); } catch (e) {}
  if (idle > (lastCat === 'watch' || lastCat === 'talk' ? IDLE_WATCH_SEC : IDLE_SEC)) return;
  const w = await front();
  if (!w || !on || paused) return;
  const now = Date.now(), c = core.sctClassify(w);
  if (!c) return;
  if (c.private) { lastCat = 'other'; return add(now, core.SCT_PRIVATE, 'other', SAMPLE_MS / 1000); }
  let cat = c.cat, label = c.label;
  if (!c.sure && w.title) {
    const key = core.sctAskKey(w);
    if (guesses.has(key)) { const g = guesses.get(key); if (g) { cat = g.cat; if (g.label) label = g.label; } }
    else if (mayAsk(now)) ask(w, key); // answered for the next sample; this one counts as the rules have it
  }
  lastCat = cat;
  add(now, label, cat, SAMPLE_MS / 1000);
}
function run() {
  const want = on && !paused && can();
  if (want && !timer) { timer = setInterval(() => { sample().catch(() => {}); }, SAMPLE_MS); startReader(); }
  if (!want && timer) { clearInterval(timer); timer = null; stopReader(); }
  if (ctx.refreshTrayMenu) ctx.refreshTrayMenu();
}
function status() {
  const c = ctx.readConfig ? (ctx.readConfig().localModel || {}) : {};
  return { can: can(), on, shots, paused, titles: process.platform === 'win32', model: !!(c.url && c.model && c.enabled !== false) };
}
// the tray's "Pause screen time"
function setPaused(v) {
  paused = !!v; run();
  if (ctx.sendToRenderer) ctx.sendToRenderer('screen:changed', status());
}
function stop() { on = false; run(); }

const handlers = {
  // the page says what he chose on this computer (it keeps the choice): {on, shots} → status
  'screen:set': (_e, o) => {
    on = !!(o && o.on) && can(); shots = !!(o && o.shots);
    if (!on) { buf = new Map(); paused = false; }
    run();
    return status();
  },
  'screen:pause': (_e, v) => { setPaused(v); return status(); },
  // the minutes since the page last asked: [{at, label, cat, sec}], and they are forgotten here
  'screen:take': () => {
    const out = [];
    for (const [k, sec] of buf) { const p = k.split('|'); out.push({ at: +p[0], label: p[1], cat: p[2], sec }); }
    buf = new Map();
    return Object.assign(status(), { samples: out });
  },
};

module.exports = { init, handlers, stop, setPaused, isOn: () => on, isPaused: () => paused };
