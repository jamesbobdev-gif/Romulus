/* Records the demo walkthrough: opens the demo page (scripts/demo/build, from build.js) in an Electron window the
   size of the app's, plays the story (a to-do and then a grocery order sent from Home, the Agent's cart and its
   yes, the To do list, then the Finance tab), saves a frame at each beat into scripts/demo/frames/, and joins
   them into docs/images/demo.gif and site/img/demo.gif with ImageMagick (and demo.mp4 next to them when it has
   ffmpeg), or with ffmpeg alone when there is no ImageMagick.
   `npm run demo` (needs `magick` or `ffmpeg` on the PATH). The window is drawn off screen, so nothing shows while
   it records. The page's data is all made up: scripts/demo/demo-bridge.js. */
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
const W = 680, H = 860;
const TODO = 'Remind me to renew my passport on Friday';
const TASK = 'Order this week’s groceries from Walmart: milk, eggs, bananas, chicken thighs, rice, spinach and coffee';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = []; // {file, ms}: each picture and how long it stays up

async function main() {
  fs.rmSync(FRAMES, { recursive: true, force: true });
  fs.mkdirSync(FRAMES, { recursive: true });
  // off screen: a capture works with no display, and behind other windows
  const win = new BrowserWindow({ width: W, height: H, useContentSize: true, resizable: false, show: false, backgroundColor: '#FBFBFA', title: 'Romulus demo', webPreferences: { contextIsolation: true, sandbox: true, offscreen: true, backgroundThrottling: false } });
  await win.loadFile(path.join(BUILD, 'index.html'));
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 2) console.error('[page] ' + msg + ' (' + path.basename(src || '') + ':' + line + ')'); });
  const js = (code) => win.webContents.executeJavaScript(code, true).catch((e) => { throw new Error('in the page: ' + code.slice(0, 120) + ' → ' + e.message); });
  // a capture before the window has painted is empty (and a 0-byte PNG breaks the GIF): wait and try again
  const capture = async () => {
    for (let i = 0; i < 20; i++) { const img = await win.webContents.capturePage(); if (!img.isEmpty()) return img; await sleep(150); }
    throw new Error('the window never painted');
  };
  const shot = async (ms) => {
    const img = await capture();
    const file = path.join(FRAMES, String(frames.length).padStart(3, '0') + '.png');
    fs.writeFileSync(file, img.toPNG());
    frames.push({ file, ms });
  };
  const caption = async (t, top) => { await js('demoCaption(' + JSON.stringify(t || '') + ', ' + !!top + ')'); await sleep(120); }; // painted before the next capture
  // a scroll in a few frames, so it reads as movement rather than a jump
  const scrollTo = async (expr, steps) => {
    const from = await js('window.scrollY');
    const to = await js('Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, ' + expr + '))');
    for (let i = 1; i <= steps; i++) {
      const k = 1 - Math.pow(1 - i / steps, 2);
      await js('window.scrollTo(0, ' + Math.round(from + (to - from) * k) + ')');
      await sleep(40);
      await shot(i === steps ? 400 : 70);
    }
  };
  const waitFor = async (expr, ms) => {
    const until = Date.now() + ms;
    while (Date.now() < until) { if (await js(expr)) return true; await sleep(100); }
    throw new Error('timed out waiting for ' + expr);
  };
  // a message typed into Home's box a word at a time, then sent
  const say = async (text, held) => {
    await js('(function(){ var box=document.getElementById("homeInput"); box.focus(); box.value=""; })()');
    const words = text.split(' ');
    let typed = '';
    for (let i = 0; i < words.length; i++) {
      typed += (i ? ' ' : '') + words[i];
      await js('document.getElementById("homeInput").value=' + JSON.stringify(typed));
      await shot(i === words.length - 1 ? held : 110);
    }
    await js('document.getElementById("homeSendBtn").click()');
    await sleep(350);
  };
  let taskId = null; // the grocery order sent below, once it exists
  const task = () => 'state.tasks.find(function(t){ return t.id===' + JSON.stringify(taskId) + '; })';

  await js('document.fonts.ready.then(function(){ return true; })');
  await waitFor('state.tasks.length > 0', 15000); // init.js applies the lists after its start-up checks; typing before that is lost
  await sleep(1200);

  // 1. Home, and a to-do sent as a message
  await caption('Message Romulus the way you’d text a person.', true);
  await shot(2200);
  await say(TODO, 700);
  await caption('A to-do goes on your list, date and all.', true);
  await shot(2200);

  // 2. a job for the Agent, sent the same way
  await caption('');
  await say(TASK, 800);
  taskId = await js('state.tasks.filter(function(t){ return t.ws==="agent"&&/grocer/i.test(t.title); }).sort(function(a,b){ return b.created-a.created; })[0].id');
  await shot(800);
  await waitFor(task() + '.status==="working"', 5000);
  await sleep(200);
  await caption('A job goes to the Agent. It builds the cart itself.', true);
  await shot(2200);
  await waitFor(task() + '.status==="needs-you"', 8000);
  await sleep(300);
  await caption('');
  await shot(1600);

  // 3. the cart, held for a yes
  await js('openTaskById(' + task() + '.id)');
  await sleep(450);
  await js('window.scrollTo(0, 0)');
  await caption('It never buys until you say yes.');
  await shot(1500);
  await scrollTo('document.querySelector(".cart-box").getBoundingClientRect().top + scrollY - 150', 5);
  await shot(2400);
  await scrollTo('document.querySelector(".agent-yes").getBoundingClientRect().top + scrollY - innerHeight + 120', 4);
  await shot(1300);

  // 4. the yes, and the order placed
  await js('document.querySelector(".agent-yes").click()');
  await sleep(300);
  await caption('');
  await shot(800);
  await waitFor(task() + '.status==="working"', 5000);
  await waitFor(task() + '.status==="done"', 8000);
  await sleep(300);
  await js('switchTab("home")');
  await sleep(400);
  await caption('Done. The answer comes back where you asked.', true);
  await shot(2800);

  // 5. the lists
  await js('switchTab("personal")');
  await sleep(350);
  await js('window.scrollTo(0, 0)');
  await sleep(100);
  await caption('Your own list too: dates, tags, repeats and streaks.');
  await shot(2400);

  // 6. Finance
  await js('switchTab("finance")');
  await sleep(1200);
  await js('window.scrollTo(0, 0)');
  await sleep(100);
  await caption('Finance: every account in one place. No subscription.');
  await shot(2400);
  // Finance's own pages (finance-pages.js): a card is found by its title, the page by its tab
  const finCard = (title) => '(function(){ var h=[].slice.call(document.querySelectorAll("#financeView .fin-fold-title, #financeView h3")).find(function(e){ return /^' + title + '/.test(e.textContent); }); return (h.closest(".fin-card")||h).getBoundingClientRect().top + scrollY - 20; })()';
  const finPage = async (p) => { await js('document.querySelector("#financeView .fp-tab[data-page=\\"' + p + '\\"]").click()'); await sleep(900); await js('window.scrollTo(0, 0)'); await sleep(100); };
  await finPage('more');
  await scrollTo(finCard('Assets and debts'), 5);
  await caption('Net worth over time, debts and what they cost.');
  await shot(2400);
  await scrollTo('document.querySelector(".fin-stocks").getBoundingClientRect().top + scrollY - 20', 6);
  await caption('Live stock prices. The data never leaves your computer.');
  await shot(2600);
  await finPage('recurring');
  await scrollTo(finCard('Subscriptions'), 6);
  await caption('Subscriptions found on their own. Price rises flagged.');
  await shot(2600);

  // 7. the end
  await js('switchTab("home")');
  await sleep(400);
  await js('window.scrollTo(0, 0)');
  await sleep(100);
  await caption('Romulus. Free, open source, bring your own AI.', true);
  await shot(3200);

  win.close();
  assemble();
}

function assemble() {
  // run inside the frames folder with bare file names: 60 frames under a long folder path overflow the Windows command line
  const gif = path.join(FRAMES, 'demo.gif'), mp4 = path.join(FRAMES, 'demo.mp4');
  const opts = { cwd: FRAMES, stdio: 'inherit', shell: process.platform === 'win32' };
  let hasVideo = false;
  if (spawnSync('magick', ['-version'], Object.assign({}, opts, { stdio: 'ignore' })).status === 0) {
    const timing = frames.map((f) => ['-delay', String(Math.max(2, Math.round(f.ms / 10))), path.basename(f.file)]).flat();
    const r = spawnSync('magick', ['-loop', '0'].concat(timing, ['-resize', W + 'x', '-layers', 'optimize', 'demo.gif']), opts);
    if (r.status !== 0) throw new Error('magick could not write the GIF');
    const video = spawnSync('magick', timing.concat(['-resize', W + 'x', 'demo.mp4']), opts);
    hasVideo = video.status === 0 && fs.existsSync(mp4) && fs.statSync(mp4).size > 0;
  } else {
    // ffmpeg alone: a list of the frames with how long each stays up, and one palette for the whole clip
    const list = frames.map((f) => "file '" + path.basename(f.file) + "'\nduration " + (f.ms / 1000).toFixed(2)).concat(["file '" + path.basename(frames[frames.length - 1].file) + "'"]).join('\n') + '\n';
    fs.writeFileSync(path.join(FRAMES, 'frames.txt'), list);
    const look = 'scale=' + W + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'frames.txt', '-vf', look, '-fps_mode', 'vfr', '-loop', '0', 'demo.gif'], { cwd: FRAMES, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('no GIF: neither magick nor ffmpeg could write it (is one of them on the PATH?)');
  }
  for (const dir of OUTS) {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(gif, path.join(dir, 'demo.gif'));
    if (hasVideo) fs.copyFileSync(mp4, path.join(dir, 'demo.mp4'));
  }
  console.log(frames.length + ' frames, ' + Math.round(frames.reduce((s, f) => s + f.ms, 0) / 1000) + ' s');
  console.log('demo.gif: ' + Math.round(fs.statSync(gif).size / 1024) + ' KB → ' + OUTS.join(', '));
  if (hasVideo) console.log('demo.mp4: ' + Math.round(fs.statSync(mp4).size / 1024) + ' KB');
}

app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); app.exit(1); });
