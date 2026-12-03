/* Records the demo walkthrough: opens the demo page (scripts/demo/build, from build.js) in a wide Electron window
   (1280 by 800, a laptop's), plays the story (a to-do sent from Home, instant answers from the calendar and the
   pantry, then the 2-week grocery order Romulus opens on its own: its cart on Home with pictures, an idea added, his
   yes and the order placed; then the Calendar tab's week, the Kitchen's pantry and the Finance tab) and films it:
   30 times a second the window's latest repaint is piped, raw, into ffmpeg, stamped with the time it was sent
   (scripts/demo/frames/master.mp4); a PNG per frame was too slow at this size and made the film stutter.
   ffmpeg joins them into demo.mp4 (2560 by 1600, 30 fps) and demo.gif (960 wide, 15 fps) in docs/images/ and site/img/.
   `npm run demo` (needs `ffmpeg` on the PATH). `npm run demo:phone` films it at a phone's size instead (390 by 780,
   drawn at three times that for sharp text) as demo-phone.mp4, the one the website shows on a phone. The window is drawn off screen, so nothing shows while it records.
   The page's data is all made up: scripts/demo/demo-bridge.js; the food pictures load from Wikimedia Commons. */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
// a fresh profile every run: the page keeps a copy of its lists in the profile, and last run's tasks would be back
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-demo-')));
app.setPath('sessionData', app.getPath('userData'));
const BUILD = path.join(__dirname, 'build');
const FRAMES = path.join(__dirname, 'frames');
const OUTS = [path.join(ROOT, 'docs', 'images'), path.join(ROOT, 'site', 'img')];
const PHONE = process.argv.includes('--phone');
// the film's size. The page is 1280 by 800 (390 by 780 on a phone), drawn at twice the pixels (three times on a phone: SCALE) so text is
// sharp on today's screens: a window that size zoomed instead would be cut to the screen's height
const SCALE = PHONE ? 3 : 2; // a phone draws at about 3 pixels to the point
const W = PHONE ? 1170 : 2560, H = PHONE ? 2340 : 1600, FPS = 30, GIF_FPS = 15, GIF_W = 960;
const MP4 = PHONE ? 'demo-phone.mp4' : 'demo.mp4';
const TODO = 'Remind me to renew my passport on Friday';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let filming = false, latest = null, sent = 0, recorder = null;
// the master film: raw frames in, each stamped with the clock when ffmpeg reads it, evened out to FPS
function startRecorder() {
  recorder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-use_wallclock_as_timestamps', '1', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', W + 'x' + H, '-i', '-',
    '-vf', 'fps=' + FPS, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv420p', 'master.mp4'], { cwd: FRAMES, stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((r) => recorder.on('close', r));
  let ready = true;
  const tick = setInterval(() => {
    if (!filming || !ready || !latest) return;
    const img = latest, sz = img.getSize();
    const buf = (sz.width === W && sz.height === H ? img : img.resize({ width: W, height: H, quality: 'best' })).toBitmap();
    sent++;
    ready = recorder.stdin.write(buf);
    if (!ready) recorder.stdin.once('drain', () => { ready = true; });
  }, 1000 / FPS);
  return async () => { clearInterval(tick); recorder.stdin.end(); const code = await done; if (code !== 0) throw new Error('ffmpeg could not record (is it on the PATH?)'); };
}

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES, { recursive: true });
  // off screen: works with no display, and behind other windows
  const win = new BrowserWindow({ width: W / SCALE, height: H / SCALE, useContentSize: true, resizable: false, show: false, backgroundColor: '#FBFBFA', title: 'Romulus demo', webPreferences: { contextIsolation: true, sandbox: true, offscreen: { deviceScaleFactor: SCALE }, backgroundThrottling: false } });
  win.webContents.setFrameRate(FPS);
  let painted = false;
  win.webContents.on('paint', (_e, _dirty, img) => {
    painted = true;
    if (!img.isEmpty()) latest = img;
  });
  await win.loadFile(path.join(BUILD, 'index.html'));
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 2) console.error('[page] ' + msg + ' (' + path.basename(src || '') + ':' + line + ')'); });
  const js = (code) => win.webContents.executeJavaScript(code, true).catch((e) => { throw new Error('in the page: ' + code.slice(0, 120) + ' → ' + e.message); });
  const hold = sleep; // the film runs in real time: a pause is a hold
  const caption = (t, top) => js('demoCaption(' + JSON.stringify(t || '') + ', ' + !!top + ')');
  // a smooth scroll, eased, in the page's own frames
  const scrollTo = async (expr, ms) => {
    ms = ms || 700;
    await js('(function(){ var to=Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, ' + expr + ')), from=scrollY, t0=performance.now();' +
      'return new Promise(function(r){ (function step(now){ var k=Math.min(1,(now-t0)/' + ms + '), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2; scrollTo(0, Math.round(from+(to-from)*e)); if(k<1)requestAnimationFrame(step); else r(true); })(t0); }); })()');
  };
  const waitFor = async (expr, ms) => {
    const until = Date.now() + ms;
    while (Date.now() < until) { if (await js(expr)) return true; await sleep(50); }
    throw new Error('timed out waiting for ' + expr);
  };
  // a message typed into Home's box a letter at a time, then sent
  const say = async (text, held) => {
    await js('(function(){ var box=document.getElementById("homeInput"), s=' + JSON.stringify(text) + ', i=0; box.focus(); box.value="";' +
      'return new Promise(function(r){ (function next(){ i++; box.value=s.slice(0,i); box.dispatchEvent(new Event("input",{bubbles:true})); if(i<s.length)setTimeout(next, 28+Math.random()*30); else r(true); })(); }); })()');
    await hold(held);
    await js('document.getElementById("homeSendBtn").click()');
    await hold(350);
  };
  let taskId = null; // the grocery order sent below, once it exists
  const task = () => 'state.tasks.find(function(t){ return t.id===' + JSON.stringify(taskId) + '; })';
  const picsIn = 'Array.prototype.every.call(document.querySelectorAll(".cart-box img"), function(i){ return i.complete; })';

  for (let i = 0; i < 100 && !painted; i++) await sleep(100);
  if (!painted) throw new Error('the window never painted');
  await js('document.fonts.ready.then(function(){ return true; })');
  await waitFor('state.tasks.length > 0', 15000); // init.js applies the lists after its start-up checks; typing before that is lost
  await sleep(1200);
  const stopRecorder = startRecorder();
  const start = Date.now();
  filming = true;
  win.webContents.invalidate(); // a first frame even when nothing moves

  // 1. Home, and a to-do sent as a message
  await caption('Message Romulus the way you’d text a person.', true);
  await hold(1800);
  await say(TODO, 500);
  await caption('A to-do goes on your list, date and all.', true);
  await hold(2200);

  // 2. the 2-week grocery order: Romulus opens it on its own (grocery-list.js runGroceryTimer; the demo's last
  // order was 15 days ago) and brings the cart to Home
  await caption('Every 2 weeks, Romulus builds your grocery order on its own.', true);
  await js('runGroceryTimer()');
  taskId = await js('state.tasks.filter(function(t){ return t.ws==="agent"&&!t.done&&/grocer/i.test(t.title); }).sort(function(a,b){ return b.created-a.created; })[0].id');
  await waitFor(task() + '.status==="needs-you"', 10000);
  await waitFor('!!document.querySelector("#homeThread .home-cart")', 5000);
  await waitFor(picsIn, 15000).catch(() => console.error('some cart pictures did not load (offline?): their letters show'));
  await hold(1000);
  const thread = (expr, at) => js('(function(){ var e=' + expr + '; if(e) e.scrollIntoView({behavior:"smooth", block:"' + (at || 'center') + '"}); return true; })()');
  await thread('document.querySelector("#homeThread .home-cart")', 'start');
  await caption('Your usual items, with pictures and prices. Ideas come last.', true);
  await hold(2800);

  // 3. he makes it his: an idea added; the yes is his
  const card = (name) => 'document.querySelector("#homeThread .home-cart .cart-card[data-name^=\\"' + name + '\\"]")';
  await thread(card('Hass Avocados'));
  await caption('Tap an idea to add it, or a card to leave it out.', true);
  await hold(1200);
  await js(card('Hass Avocados') + '.click()');
  await hold(1600);
  await thread('document.querySelector("#homeThread .home-cart .agent-yes")');
  await caption('Nothing is bought until you say yes.', true);
  await hold(1800);
  await js('document.querySelector("#homeThread .home-cart .agent-yes").click()');
  await hold(600);
  await js('switchTab("agent")');
  await hold(150);
  await js('window.scrollTo(0, 0)');
  await caption('The Agent tab follows along as it places the order.');
  await waitFor(task() + '.status==="done"', 8000);
  await hold(1800);
  await js('switchTab("home")');
  await hold(150);
  await caption('Done. The answer comes back where you asked.', true);
  await hold(2600);

  // 4. instant answers, no AI to wait on: the calendar (cal-answer.js) and the pantry (home-pantry.js)
  await caption('Ask about your day. Answered at once from your calendar.', true);
  await say('What’s on my calendar tomorrow?', 400);
  await hold(2800);
  await caption('Or your kitchen, with a picture of each thing.', true);
  await say('What’s in my fridge?', 400);
  await waitFor('!!document.querySelector("#homeThread img")', 5000).catch(() => {});
  await hold(3000);

  // 5. the Calendar tab: the week, scrolled to the morning, then the month
  await caption('');
  await js('switchTab("calendar")');
  await hold(400);
  await js('(function(){ var s=document.querySelector(".cv-scroll"); if(!s) return true; var from=s.scrollTop, to=s.scrollHeight*7.5/24, t0=performance.now();' +
    'return new Promise(function(r){ (function step(now){ var k=Math.min(1,(now-t0)/900), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2; s.scrollTop=from+(to-from)*e; if(k<1)requestAnimationFrame(step); else r(true); })(t0); }); })()');
  await caption('Every calendar you connect, beside your to-dos.');
  await hold(3200);

  // 6. the Kitchen's pantry
  await caption('');
  await js('localStorage.setItem("tasks.kitchenConnect.v1", "1")'); // past the first-visit card
  await js('switchTab("kitchen")');
  await hold(200);
  await js('(function(){ var b=document.querySelector("#kitchenView .kit-tab[data-v=pantry]"); if(b) b.click(); window.scrollTo(0,0); return true; })()');
  await caption('The pantry fills itself from your orders.');
  await hold(3000);

  // 7. Finance
  await caption('');
  await js('switchTab("finance")');
  await hold(800);
  await js('window.scrollTo(0, 0)');
  await caption('Finance: every account in one place. It never leaves your computer.');
  await hold(2800);
  const finCard = (title) => '(function(){ var h=[].slice.call(document.querySelectorAll("#financeView .fin-fold-title, #financeView h3")).find(function(e){ return /^' + title + '/.test(e.textContent); }); return (h.closest(".fin-card")||h).getBoundingClientRect().top + scrollY - 20; })()';
  const finPage = async (p) => { await js('document.querySelector("#financeView .fp-tab[data-page=\\"' + p + '\\"]").click()'); await hold(700); await js('window.scrollTo(0, 0)'); };
  await caption('');
  await finPage('more');
  await scrollTo(finCard('Assets and debts'), 800);
  await caption('Net worth over time, and live stock prices.');
  await hold(2800);

  // 8. the end
  await js('switchTab("home")');
  await hold(100);
  await js('window.scrollTo(0, 0)');
  await js('homeToEnd()');
  await caption('Romulus. Free, open source, bring your own AI.', true);
  await hold(3200);
  const end = Date.now();
  filming = false;
  await stopRecorder();
  console.log(sent + ' frames, ' + Math.round((end - start) / 1000) + ' s');

  win.close();
  assemble();
}

function assemble() {
  const opts = { cwd: FRAMES, stdio: 'inherit' };
  const ff = (args, what) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'master.mp4'].concat(args), opts); if (r.status !== 0) throw new Error('ffmpeg could not write ' + what); };
  ff(['-vf', 'scale=' + W + ':-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', MP4], MP4);
  if (!PHONE) ff(['-vf', 'fps=' + GIF_FPS + ',scale=' + GIF_W + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle', '-loop', '0', 'demo.gif'], 'demo.gif');
  for (const dir of PHONE ? OUTS.slice(1) : OUTS) { // the phone film is for the website only
    fs.mkdirSync(dir, { recursive: true });
    for (const f of PHONE ? [MP4] : ['demo.gif', 'demo.mp4']) fs.copyFileSync(path.join(FRAMES, f), path.join(dir, f));
  }
  const kb = (f) => Math.round(fs.statSync(path.join(FRAMES, f)).size / 1024) + ' KB';
  console.log(MP4 + ' (' + FPS + ' fps): ' + kb(MP4) + (PHONE ? '' : ', demo.gif (' + GIF_FPS + ' fps): ' + kb('demo.gif')) + ' → ' + (PHONE ? OUTS.slice(1) : OUTS).join(', '));
}

app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); app.exit(1); });
