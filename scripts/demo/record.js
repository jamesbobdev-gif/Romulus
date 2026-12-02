/* Records the demo walkthrough: opens the demo page (scripts/demo/build, from build.js) in an Electron window the
   size of the app's, plays the story (a to-do sent from Home, then the 2-week grocery order Romulus opens on its own:
   its cart on Home with pictures, an idea added and a size switched, his yes, the Agent tab placing the order, the
   To do list, then the Finance tab) and films it:
   every repaint of the window at up to 30 a second goes into scripts/demo/frames/, with how long it stayed up.
   ffmpeg joins them into demo.mp4 (30 fps) and demo.gif (25 fps) in docs/images/ and site/img/.
   `npm run demo` (needs `ffmpeg` on the PATH). `npm run demo:phone` films it at a phone's size instead (390 by 780,
   drawn at three times that for sharp text) as demo-phone.mp4, the one the website shows on a phone. The window is drawn off screen, so nothing shows while it records.
   The page's data is all made up: scripts/demo/demo-bridge.js; the food pictures load from Wikimedia Commons. */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
// a fresh profile every run: the page keeps a copy of its lists in the profile, and last run's tasks would be back
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-demo-')));
app.setPath('sessionData', app.getPath('userData'));
const BUILD = path.join(__dirname, 'build');
const FRAMES = path.join(__dirname, 'frames');
const OUTS = [path.join(ROOT, 'docs', 'images'), path.join(ROOT, 'site', 'img')];
const PHONE = process.argv.includes('--phone');
// the film's size. The page is 680 by 860 (390 by 780 on a phone), drawn at two or three times the pixels (SCALE) so text is
// sharp on today's screens: a window that size zoomed instead would be cut to the screen's height. The gif stays 680 wide
const SCALE = PHONE ? 3 : 2; // a phone draws at about 3 pixels to the point
const W = PHONE ? 1170 : 1360, H = PHONE ? 2340 : 1720, FPS = 30, GIF_FPS = 25, GIF_W = 680;
const MP4 = PHONE ? 'demo-phone.mp4' : 'demo.mp4';
const TODO = 'Remind me to renew my passport on Friday';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = []; // {file, at}: each repaint and when it came
let filming = false, pending = 0;

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES, { recursive: true });
  // off screen: works with no display, and behind other windows
  const win = new BrowserWindow({ width: W / SCALE, height: H / SCALE, useContentSize: true, resizable: false, show: false, backgroundColor: '#FBFBFA', title: 'Romulus demo', webPreferences: { contextIsolation: true, sandbox: true, offscreen: { deviceScaleFactor: SCALE }, backgroundThrottling: false } });
  win.webContents.setFrameRate(FPS);
  let painted = false;
  win.webContents.on('paint', (_e, _dirty, img) => {
    painted = true;
    if (!filming || img.isEmpty()) return;
    const s = img.getSize();
    const png = (s.width === W && s.height === H ? img : img.resize({ width: W, height: H, quality: 'best' })).toPNG();
    const file = path.join(FRAMES, String(frames.length).padStart(5, '0') + '.png');
    frames.push({ file, at: Date.now() });
    pending++;
    fs.writeFile(file, png, () => { pending--; });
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
  await hold(1400);
  const thread = (expr, at) => js('(function(){ var e=' + expr + '; if(e) e.scrollIntoView({behavior:"smooth", block:"' + (at || 'center') + '"}); return true; })()');
  // Romulus's line over the card, then the cart under it
  await thread('[].slice.call(document.querySelectorAll("#homeThread .home-from")).filter(function(e){ return /2 weeks since/.test(e.textContent); }).pop()', 'start');
  await hold(2400);
  await thread('document.querySelector("#homeThread .home-cart")');
  await caption('Your usual items, with pictures and prices. Ideas come last.', true);
  await hold(2600);

  // 3. he makes it his: an idea added, a size switched
  const card = (name) => 'document.querySelector("#homeThread .home-cart .cart-card[data-name^=\\"' + name + '\\"]")';
  await thread(card('Hass Avocados'));
  await caption('Tap an idea to add it, or a card to leave it out.', true);
  await hold(1200);
  await js(card('Hass Avocados') + '.click()');
  await hold(1600);
  await thread(card('Large Grade A Eggs'));
  await caption('Switch sizes and brands from the card.', true);
  await hold(1000);
  await js('(function(){ var s=' + card('Large Grade A Eggs') + '.querySelector("select"); s.value=s.options[1].value; s.dispatchEvent(new Event("change",{bubbles:true})); return true; })()');
  await hold(2000);

  // 4. the yes is his, on Home, and the Agent tab placing the order
  await thread('document.querySelector("#homeThread .home-cart .agent-yes")');
  await caption('Nothing is bought until you say yes.', true);
  await hold(1800);
  await js('document.querySelector("#homeThread .home-cart .agent-yes").click()');
  await hold(700);
  await js('switchTab("agent")');
  await hold(150);
  await js('window.scrollTo(0, 0)');
  await caption('The Agent tab follows along as it places the order.');
  await waitFor(task() + '.status==="done"', 8000);
  await hold(2400);
  await js('switchTab("home")');
  await hold(150);
  await caption('Done. The answer comes back where you asked.', true);
  await hold(2800);

  // 5. the lists
  await js('switchTab("personal")');
  await hold(100);
  await js('window.scrollTo(0, 0)');
  await caption('Your own list too: dates, tags, repeats and streaks.');
  await hold(2400);

  // 6. Finance
  await caption('');
  await js('switchTab("finance")');
  await hold(1000);
  await js('window.scrollTo(0, 0)');
  await caption('Finance: every account in one place. No subscription.');
  await hold(2400);
  // Finance's own pages (finance-pages.js): a card is found by its title, the page by its tab
  const finCard = (title) => '(function(){ var h=[].slice.call(document.querySelectorAll("#financeView .fin-fold-title, #financeView h3")).find(function(e){ return /^' + title + '/.test(e.textContent); }); return (h.closest(".fin-card")||h).getBoundingClientRect().top + scrollY - 20; })()';
  const finPage = async (p) => { await js('document.querySelector("#financeView .fp-tab[data-page=\\"' + p + '\\"]").click()'); await hold(700); await js('window.scrollTo(0, 0)'); };
  await caption('');
  await finPage('more');
  await scrollTo(finCard('Assets and debts'), 800);
  await caption('Net worth over time, debts and what they cost.');
  await hold(2400);
  await scrollTo('document.querySelector(".fin-stocks").getBoundingClientRect().top + scrollY - 20', 900);
  await caption('Live stock prices. The data never leaves your computer.');
  await hold(2600);
  await caption('');
  await finPage('recurring');
  await scrollTo(finCard('Subscriptions'), 900);
  await caption('Subscriptions found on their own. Price rises flagged.');
  await hold(2600);

  // 7. the end
  await js('switchTab("home")');
  await hold(100);
  await js('window.scrollTo(0, 0)');
  await caption('Romulus. Free, open source, bring your own AI.', true);
  await hold(3200);
  const end = Date.now();
  filming = false;
  for (let i = 0; i < 100 && pending; i++) await sleep(50);

  win.close();
  assemble(end);
}

function assemble(end) {
  if (!frames.length) throw new Error('no frames');
  // run inside the frames folder with bare file names: a long folder path per frame overflows the Windows command line.
  // each repaint stays up until the next one; fps= then makes the steady 30 a second the players want
  const list = frames.map((f, i) => "file '" + path.basename(f.file) + "'\nduration " + (((i + 1 < frames.length ? frames[i + 1].at : end) - f.at) / 1000).toFixed(3))
    .concat(["file '" + path.basename(frames[frames.length - 1].file) + "'"]).join('\n') + '\n';
  fs.writeFileSync(path.join(FRAMES, 'frames.txt'), list);
  const opts = { cwd: FRAMES, stdio: 'inherit' };
  const ff = (args, what) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'frames.txt'].concat(args), opts); if (r.status !== 0) throw new Error('ffmpeg could not write ' + what + ' (is it on the PATH?)'); };
  ff(['-vf', 'fps=' + FPS + ',scale=' + W + ':-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', MP4], MP4);
  if (!PHONE) ff(['-vf', 'fps=' + GIF_FPS + ',scale=' + GIF_W + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle', '-loop', '0', 'demo.gif'], 'demo.gif');
  for (const dir of PHONE ? OUTS.slice(1) : OUTS) { // the phone film is for the website only
    fs.mkdirSync(dir, { recursive: true });
    for (const f of PHONE ? [MP4] : ['demo.gif', 'demo.mp4']) fs.copyFileSync(path.join(FRAMES, f), path.join(dir, f));
  }
  const kb = (f) => Math.round(fs.statSync(path.join(FRAMES, f)).size / 1024) + ' KB';
  console.log(frames.length + ' repaints, ' + Math.round((end - frames[0].at) / 1000) + ' s');
  console.log(MP4 + ' (' + FPS + ' fps): ' + kb(MP4) + (PHONE ? '' : ', demo.gif (' + GIF_FPS + ' fps): ' + kb('demo.gif')) + ' → ' + (PHONE ? OUTS.slice(1) : OUTS).join(', '));
}

app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); app.exit(1); });
