/* `npm run shots`: open the real app, visit every tab, save a picture of each. For proving a change to the page
   with something a reviewer can look at, and as a smoke check: it exits 1 when a tab does not draw, the page
   reports an error there, or the one thing the feature map says must be showing is missing.

   How: Electron starts scripts/shots/electron-main.js, which shuts the app in (a throwaway data folder, the
   network off, no keychain) and then loads main.js unchanged, with preload.js and renderer/index.html as they
   are. This file then drives the page over the Chrome DevTools Protocol (scripts/shots/cdp.js): it clicks the
   tab buttons, runs any steps asked for, and takes the pictures. On Linux with no screen it runs under xvfb.

   The tabs come from the page's own tab bar; scripts/shots/feature-map.json says what must be showing on each,
   and lists the screens that are not tabs (Settings, an open task). scripts/shots/README.md has the options. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const lib = require('./shots/lib');
const seed = require('./shots/seed');
const cdp = require('./shots/cdp');

const ROOT = path.join(__dirname, '..');
const PAGE = path.join(ROOT, 'renderer', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readMap() {
  const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'shots', 'feature-map.json'), 'utf8'));
  const bad = lib.checkMap(map, lib.tabsOfPage(fs.readFileSync(PAGE, 'utf8')));
  if (bad.length) throw new Error('scripts/shots/feature-map.json:\n  ' + bad.join('\n  '));
  return map;
}

/* ── the app ── */
function startApp(dir, opts) {
  const electron = require('electron'); // from Node this is the path to the Electron program
  const args = [path.join(__dirname, 'shots', 'electron-main.js')];
  // Chromium's own sandbox refuses to start as root (a container) and on CI runners that forbid its user namespaces:
  // the page still runs with contextIsolation and no Node, and it loads nothing but the app's own files
  if (process.platform === 'linux' && ((process.getuid && process.getuid() === 0) || process.env.CI)) args.unshift('--no-sandbox');
  let cmd = electron, cmdArgs = args;
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    if (spawnSync('xvfb-run', ['--help'], { stdio: 'ignore' }).error) throw new Error('no screen here and no xvfb-run: install xvfb (apt-get install -y xvfb), or run where there is a screen');
    cmd = 'xvfb-run'; cmdArgs = ['-a', '-s', '-screen 0 1600x1200x24', electron].concat(args);
  }
  const child = spawn(cmd, cmdArgs, { cwd: ROOT, env: lib.childEnv(process.env, dir), stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  const app = { child, blocked: [], notStarted: [], mainErrors: [], port: null, exited: false, out: '' };
  app.portReady = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the app did not open its DevTools port in 40 seconds. What it said:\n' + app.out.slice(-2000))), 40000);
    const read = (chunk) => {
      const text = String(chunk); app.out += text;
      for (const line of text.split(/\r?\n/)) {
        const b = /^\[shots\] blocked (.+)$/.exec(line.trim());
        if (b && app.blocked.indexOf(b[1]) === -1) app.blocked.push(b[1]);
        const n = /^\[shots\] not started (.+)$/.exec(line.trim());
        if (n && app.notStarted.indexOf(n[1]) === -1) app.notStarted.push(n[1]);
        const p = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(line);
        if (p) { app.port = +p[1]; clearTimeout(timer); resolve(app.port); }
        // an error the main process did not catch (Electron prints it, and on a desktop shows a box)
        if (/Uncaught Exception|UnhandledPromiseRejection|A JavaScript error occurred in the main process/.test(line)) app.mainErrors.push(line.trim());
      }
      if (opts.verbose) process.stderr.write(text);
    };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('error', (e) => { clearTimeout(timer); reject(new Error('could not start Electron: ' + e.message + ' (run npm install first)')); });
    child.on('exit', (code) => { app.exited = true; clearTimeout(timer); reject(new Error('the app stopped before its page opened (exit ' + code + '). What it said:\n' + app.out.slice(-2000))); });
  });
  app.portReady.catch(() => {});
  return app;
}
async function stopApp(app, dir) {
  if (app.exited) return;
  const gone = new Promise((r) => app.child.on('exit', r));
  try { fs.writeFileSync(path.join(dir, 'quit'), ''); } catch (e) {} // electron-main.js watches for this file
  if (await Promise.race([gone.then(() => true), sleep(5000).then(() => false)])) return;
  try { if (process.platform === 'win32') app.child.kill(); else process.kill(-app.child.pid, 'SIGKILL'); } catch (e) {}
  await Promise.race([gone, sleep(3000)]);
}

/* ── the page, over DevTools ── */
function pageDriver(page) {
  const d = {
    async js(expression) {
      const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    },
    // where the first match is on the screen and whether it shows → {found, shown, x, y}
    look(selector) {
      return d.js('(function(){ var e=document.querySelector(' + JSON.stringify(selector) + '); if(!e)return {found:false,shown:false};' +
        'var r=e.getBoundingClientRect(), s=getComputedStyle(e);' +
        'return {found:true, shown:r.width>0&&r.height>0&&s.visibility!=="hidden"&&e.getClientRects().length>0, x:r.left+r.width/2, y:r.top+r.height/2}; })()');
    },
    async waitShown(selector, ms) {
      const until = Date.now() + ms;
      for (;;) {
        const at = await d.look(selector);
        if (at.shown) return at;
        if (Date.now() > until) return at;
        await sleep(100);
      }
    },
    // two drawn frames and a pause for the page's short transitions
    async settle(ms) {
      await d.js('new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(true); }); }); })');
      await sleep(ms == null ? 350 : ms);
    },
    async click(selector) {
      const at = await d.waitShown(selector, 5000);
      if (!at.found) throw new Error('click: nothing on the page matches ' + selector);
      if (!at.shown) throw new Error('click: ' + selector + ' is on the page but not showing');
      await d.js('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"center",inline:"center"})');
      const p = await d.look(selector);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    },
    async key(spec) {
      const k = lib.keyEvent(spec);
      await page.send('Input.dispatchKeyEvent', Object.assign({ type: k.text ? 'keyDown' : 'rawKeyDown' }, k));
      await page.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, k, { text: undefined }));
    },
    async step(s, ctx) {
      if (s.kind === 'click') await d.click(s.selector);
      else if (s.kind === 'type') { await d.click(s.selector); await page.send('Input.insertText', { text: s.text }); }
      else if (s.kind === 'key') await d.key(s.key);
      else if (s.kind === 'wait' && s.selector) { const at = await d.waitShown(s.selector, 10000); if (!at.shown) throw new Error('wait: ' + s.selector + (at.found ? ' never showed' : ' never appeared')); }
      else if (s.kind === 'wait') await sleep(s.ms);
      else if (s.kind === 'js') await d.js(s.code);
      else if (s.kind === 'shot') await ctx.shot(s.name);
      await d.settle(150);
    },
    async shot(file, full) {
      const o = { format: 'png' };
      if (full) {
        const m = await page.send('Page.getLayoutMetrics');
        const c = m.cssContentSize || m.contentSize;
        o.captureBeyondViewport = true; o.clip = { x: 0, y: 0, width: Math.ceil(c.width), height: Math.min(Math.ceil(c.height), 12000), scale: 1 };
      }
      const r = await page.send('Page.captureScreenshot', o);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
  };
  return d;
}

/* ── one run ── */
async function run(o) {
  const map = readMap();
  if (o.list) {
    for (const f of map.features) console.log(f.id.padEnd(12) + (f.kind === 'tab' ? 'tab     #' + f.button : 'screen  ' + f.open.join(' ; ')).padEnd(46) + ' must show ' + f.see);
    return 0;
  }
  for (const file of o.stepFiles) {
    const lines = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(lines)) throw new Error(file + ' should hold a JSON list of step lines');
    o.steps.push(...lines.map(lib.parseStep));
  }
  const features = lib.pickFeatures(map, o.tabs);
  const outDir = path.resolve(o.out);
  fs.mkdirSync(outDir, { recursive: true });

  // the throwaway folder everything the app reads and writes lives in
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-shots-'));
  const userData = path.join(dir, 'userData');
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(path.join(dir, 'home'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'temp'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify(seed.config(), null, 2));
  if (!o.empty) fs.writeFileSync(path.join(userData, 'tasks.json'), JSON.stringify(seed.tasksDoc()));

  const report = { ok: true, size: o.size.name, data: o.empty ? 'a new install' : 'example data', features: [], startUp: [], blocked: [], notStarted: [], mainErrors: [] };
  const started = Date.now();
  let app = null, page = null;
  try {
    app = startApp(dir, o);
    const port = await app.portReady;
    const pageUrl = require('url').pathToFileURL(PAGE).href.toLowerCase();
    page = await cdp.connect(await cdp.findPage(port, (u) => String(u).toLowerCase().split(/[?#]/)[0] === pageUrl));
    const d = pageDriver(page);

    // every error the page reports, filed under what was showing when it came
    let bucket = report.startUp;
    const note = (err) => { if (!lib.isOurOwnDoing(err, map.ignore)) bucket.push(err.text + (err.url ? ' (' + err.url + ')' : '')); };
    page.on('Runtime.exceptionThrown', (p) => { const x = p.exceptionDetails; note({ source: 'exception', text: (x.exception && x.exception.description) || x.text, url: x.url }); });
    page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') note({ source: 'console', text: p.args.map((a) => a.value !== undefined ? String(a.value) : a.description || a.type).join(' ') }); });
    page.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') note({ source: p.entry.source, text: p.entry.text, url: p.entry.url }); });
    await page.send('Runtime.enable'); await page.send('Log.enable'); await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: o.size.width, height: o.size.height, deviceScaleFactor: o.scale, mobile: o.size.mobile });
    if (o.size.mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    // still pictures: the page is asked for no animations (its own "reduce motion" path), so a picture is never taken mid-fade
    if (!o.motion) await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    // init.js has run when the tasks are in (or, on a new install, when its first draw is done)
    const pageUp = async (fresh) => {
      const up = Date.now() + 25000;
      const ready = (fresh ? 'typeof __shotsBefore==="undefined" && ' : '') + 'document.readyState==="complete" && typeof state!=="undefined" && typeof swipeReady!=="undefined" && (!!state.loadFailed || state.tasks.length>0 || ' + (o.empty ? 'true' : 'false') + ')';
      while (!(await d.js(ready).catch(() => false))) {
        if (Date.now() > up) throw new Error('the page never finished starting (init.js did not get its tasks)');
        await sleep(150);
      }
    };
    /* The app has already loaded its page once by now. Wait for that load to finish (cutting it short makes
       main/window.js load the page a third time, mid-run), put the page's own settings where the map's "setup"
       wants them, then load it once more: at the size asked for, with every start-up error heard. */
    await pageUp(false);
    report.startUp.length = 0;
    for (const line of map.setup || []) await d.step(lib.parseStep(line.do), {});
    await d.js('window.__shotsBefore=true'); // gone once the reload has happened
    await page.send('Page.reload', { ignoreCache: true });
    await pageUp(true);
    if (await d.js('state.loadFailed||""')) throw new Error('the page could not read the example tasks file: ' + await d.js('state.loadFailed'));
    await d.settle(600);
    const where = await d.js('JSON.stringify({ua:navigator.userAgent, bridge:Object.keys(window.desktop||{}).length, buttons:[].map.call(document.querySelectorAll(".tabs button.tab"),function(b){return b.id;})})').then(JSON.parse);
    report.app = (/Electron\/[\d.]+/.exec(where.ua) || ['?'])[0] + ', ' + where.bridge + ' calls on the preload bridge';
    for (const b of where.buttons) if (!map.features.some((f) => f.button === b)) report.startUp.push('the page has a tab button #' + b + ' the feature map does not list');

    for (const f of features) {
      const res = { id: f.id, name: f.name, ok: true, problems: [], files: [] };
      bucket = res.problems;
      report.features.push(res);
      const shot = async (extra) => { const file = lib.shotFile(f.id, o.size, extra); await d.shot(path.join(outDir, file), o.full); res.files.push(file); };
      try {
        await d.js('window.scrollTo(0,0)');
        if (f.kind === 'tab') {
          const hidden = await d.js('(function(){ var b=document.getElementById(' + JSON.stringify(f.button) + '); if(!b)return "missing"; if(b.hidden)return "hidden"; b.click(); return ""; })()');
          if (hidden === 'missing') throw new Error('the tab button #' + f.button + ' is not on the page');
          // a tab switched off in this state (Settings > Tabs, or one that waits for something to be set up): opened the way the page itself would
          if (hidden === 'hidden') { res.note = 'its tab button is hidden in this state: opened with switchTab("' + f.tab + '")'; await d.js('switchTab(' + JSON.stringify(f.tab) + ')'); }
          // the page changes the tab a moment after the click (tab-slide.js fades the old page out first)
          const until = Date.now() + 5000;
          let now = '';
          while ((now = await d.js('state.activeTab+(document.documentElement.classList.contains("tab-sliding")?" (still changing)":"")')) !== f.tab && Date.now() < until) await sleep(60);
          if (now !== f.tab) throw new Error('clicking #' + f.button + ' opened "' + now + '", not "' + f.tab + '"');
        } else for (const line of (o.empty && f.openEmpty) || f.open) await d.step(lib.parseStep(line), { shot });
        for (const line of f.before || []) await d.step(lib.parseStep(line), { shot });
        await d.settle();
        // checked before the steps asked for on the command line: those may well cover it (a popup, Settings)
        const see = (o.empty && f.seeEmpty) || f.see;
        const at = await d.waitShown(see, 6000);
        if (!at.shown) res.problems.push('must be showing but ' + (at.found ? 'is hidden' : 'is not on the page') + ': ' + see);
        for (const s of o.steps) await d.step(s, { shot });
        await d.settle(o.steps.length ? 350 : 200);
        await shot('');
      } catch (e) {
        res.problems.push(String(e && e.message || e));
        try { await shot('failed'); } catch (e2) {}
      }
      // put away what this one opened, so the next starts from a plain page
      for (const line of f.close || []) { try { await d.step(lib.parseStep(line), { shot }); } catch (e) { res.problems.push('closing it: ' + String(e && e.message || e)); } }
      await sleep(120); // an error thrown just after the picture still belongs to this feature
      res.ok = res.problems.length === 0;
      console.log((res.ok ? 'ok    ' : 'FAIL  ') + f.id.padEnd(12) + res.files.join(', ') + (res.note ? '  (' + res.note + ')' : ''));
      for (const p of res.problems) console.log('        ' + p.split('\n').join('\n        '));
    }
    bucket = report.startUp;
    if (o.keep) {
      console.log('\nThe app is still open. DevTools port: ' + port + ' (http://127.0.0.1:' + port + '/json/list). Its data folder: ' + dir + '\nCtrl+C closes it.');
      await new Promise((r) => { process.on('SIGINT', r); app.child.on('exit', r); });
    }
  } catch (e) {
    report.startUp.push(String(e && e.message || e));
  } finally {
    if (page) page.close();
    if (app) { await stopApp(app, dir); report.blocked = app.blocked; report.notStarted = app.notStarted; report.mainErrors = app.mainErrors; }
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch (e) {}
  }
  report.seconds = Math.round((Date.now() - started) / 100) / 10;
  report.ok = report.features.length > 0 && report.features.every((f) => f.ok) && !report.startUp.length && !report.mainErrors.length;
  fs.writeFileSync(path.join(outDir, 'report' + (o.size.name === 'computer' ? '' : '-' + o.size.name) + '.json'), JSON.stringify(report, null, 2) + '\n');
  if (report.startUp.length) console.log('\nAt start-up:\n  ' + report.startUp.join('\n  '));
  if (report.mainErrors.length) console.log('\nIn the main process:\n  ' + report.mainErrors.join('\n  '));
  if (report.blocked.length) console.log('\nThe network was off. The app tried to reach: ' + report.blocked.join(', '));
  if (report.notStarted.length) console.log('No other program was started. The app asked for: ' + report.notStarted.join(', '));
  const failed = report.features.filter((f) => !f.ok).length;
  console.log('\n' + (report.ok ? 'All ' + report.features.length + ' drew' : (failed ? failed + ' of ' + report.features.length + ' failed' : 'Failed')) +
    ' (' + (report.app || 'the app did not start') + ', ' + o.size.width + 'x' + o.size.height + ', ' + report.data + ', ' + report.seconds + 's). Pictures in ' + path.relative(process.cwd(), outDir) + path.sep);
  return report.ok ? 0 : 1;
}

if (require.main === module) {
  let o;
  try { o = lib.parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (o.help) { console.log(lib.USAGE); process.exit(0); }
  o.verbose = !!process.env.SHOTS_VERBOSE;
  run(o).then((code) => process.exit(code), (e) => { console.error(e.message || e); process.exit(2); });
}
