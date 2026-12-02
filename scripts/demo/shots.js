/* Takes the twelve still pictures on the website and in the README, from the same demo page as the walkthrough
   (scripts/demo/build, from build.js, with scripts/demo/demo-bridge.js's made-up data):
     home.png   the Home tab: a to-do sent as a message, and the 2-week grocery order with its cart
     human.png  the To do tab, the whole list
     agent.png  the Agent tab, one task opened to the Agent's question
     kitchen.png   the Kitchen tab's Pantry page (demo-bridge.js's pantry, with the order's pictures)
     finance.png   the Finance tab's first page: accounts and what's coming up
     health.png    the Health tab: today's numbers from the phone, the goals and the Food plan
     notes.png     the Notes tab: a board of cards in groups
     calendar.png  the Calendar tab: this week from two made-up calendars
     hours.png     the Hours tab: the week's total, a bar per day and the entries
     school.png    the School tab: assignments with their class and due date
     work.png      the Work tab: the second list
     group.png     the Group tab: shared lists and to-dos sent between three people
   Each is the full page at the app's width, saved to docs/images/ and site/img/.
   `node scripts/demo/build.js && npx electron scripts/demo/shots.js` (npm run demo:shots). The window is drawn off screen. */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// a fresh profile every run: the page keeps a copy of its lists in the profile, and last run's tasks would be back
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-demo-')));
app.setPath('sessionData', app.getPath('userData'));
const BUILD = path.join(__dirname, 'build');
const OUTS = [path.join(ROOT, 'docs', 'images'), path.join(ROOT, 'site', 'img')];
const W = 660, MAX_H = 1500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const win = new BrowserWindow({ width: W, height: 900, useContentSize: true, resizable: false, show: false, backgroundColor: '#FBFBFA', title: 'Romulus shots', webPreferences: { contextIsolation: true, sandbox: true, offscreen: true /* a capture works with no display */, backgroundThrottling: false } });
  await win.loadFile(path.join(BUILD, 'index.html'));
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 2) console.error('[page] ' + msg + ' (' + path.basename(src || '') + ':' + line + ')'); });
  const js = (code) => win.webContents.executeJavaScript(code, true).catch((e) => { throw new Error('in the page: ' + code.slice(0, 120) + ' → ' + e.message); });
  const waitFor = async (expr, ms) => {
    const until = Date.now() + ms;
    while (Date.now() < until) { if (await js(expr)) return true; await sleep(100); }
    throw new Error('timed out waiting for ' + expr);
  };
  // a capture before the window has painted is empty (and a 0-byte PNG breaks the GIF): wait and try again
  const capture = async () => {
    for (let i = 0; i < 20; i++) { const img = await win.webContents.capturePage(); if (!img.isEmpty()) return img; await sleep(150); }
    throw new Error('the window never painted');
  };
  // the window grows to the page, so one capture holds all of it
  const shot = async (name, fixedH, after) => { // fixedH: a page whose own box scrolls (Home's thread) is as tall as the window
    await js('window.scrollTo(0, 0)');
    win.setContentSize(W, 400); await sleep(250); // measured short, or a page shorter than the window reads as the window's height
    const h = fixedH || Math.min(MAX_H, await js('document.documentElement.scrollHeight'));
    win.setContentSize(W, h);
    await sleep(400);
    if (after) { await js(after); await sleep(300); } // a page that scrolls itself on resize (Home's thread) is set after it
    const img = await capture();
    for (const dir of OUTS) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), img.toPNG()); }
    console.log(name + ': ' + W + 'x' + h + ' → ' + OUTS.join(', '));
  };

  await js('document.fonts.ready.then(function(){ return true; })');
  await waitFor('state.tasks.length > 0', 15000); // init.js applies the lists after its start-up checks
  // Home, as the walkthrough opens it: a to-do sent as a message, then the grocery order Romulus brings with its cart
  await js('(function(){ var b=document.getElementById("homeInput"); b.value="Remind me to renew my passport on Friday"; b.dispatchEvent(new Event("input",{bubbles:true})); document.getElementById("homeSendBtn").click(); return true; })()');
  await sleep(1200);
  await js('runGroceryTimer()');
  await waitFor('!!document.querySelector("#homeThread .home-cart")', 10000);
  await waitFor('Array.prototype.every.call(document.querySelectorAll(".cart-box img"), function(i){ return i.complete; })', 15000).catch(() => console.error('some cart pictures did not load (offline?): their letters show'));
  await sleep(600);
  await shot('home.png', 1170, '(function(){ var t=document.getElementById("homeThread"); var m=t&&[].slice.call(t.querySelectorAll("*")).filter(function(e){ return /renew my passport/.test(e.textContent); }).pop(); if(m) t.scrollTop=m.getBoundingClientRect().top-t.getBoundingClientRect().top+t.scrollTop-12; return true; })()'); // the thread from the to-do message down

  await js('switchTab("personal")');
  await sleep(800);
  await shot('human.png');

  await js('switchTab("agent")');
  await sleep(300);
  await js('openTaskById(state.tasks.find(function(t){ return /Denver/.test(t.title); }).id)');
  await sleep(500);
  await shot('agent.png');

  // the yes on Home's grocery card, so the header no longer lists the order as waiting
  await js('switchTab("home")');
  await sleep(300);
  await js('document.querySelector("#homeThread .home-cart .agent-yes").click()');
  await waitFor('state.tasks.some(function(t){ return t.ws==="agent"&&/grocer/i.test(t.title)&&t.status==="done"; })', 15000);
  await sleep(600);
  await js('localStorage.setItem("tasks.kitchenConnect.v1", "1")'); // past the first-visit card
  await js('switchTab("kitchen")');
  await js('document.querySelector("#kitchenView .kit-tab[data-v=pantry]").click()'); // the Pantry page
  await sleep(1000);
  await waitFor('Array.prototype.every.call(document.querySelectorAll("#kitchenView img"), function(i){ return i.complete; })', 15000).catch(() => console.error('some pantry pictures did not load (offline?)'));
  await shot('kitchen.png');

  await js('switchTab("finance")');
  await sleep(1200);
  await shot('finance.png');

  await js('switchTab("health")');
  await sleep(1000);
  await shot('health.png');

  await js('switchTab("ideas")');
  await sleep(800);
  await shot('notes.png');

  await js('switchTab("calendar")');
  await sleep(1500); // its events come through calRange
  await shot('calendar.png', 1170, '(function(){ var g=document.querySelector(".cv-scroll"); if(g) g.scrollTop=7*g.scrollHeight/24; return true; })()'); // from 7 AM, the first events

  await js('switchTab("hours")');
  await sleep(800);
  await shot('hours.png');

  // the demo syncs nothing, so these lists would show how to connect them: they count as connected here, with no
  // sync set up (a real profile would reach a server)
  await js('window.schoolConfigured = window.workConfigured = function(){ return true; }; true');
  await js('switchTab("school")');
  await sleep(600);
  await shot('school.png');

  await js('switchTab("work")');
  await sleep(600);
  await shot('work.png');

  await js('switchTab("family")');
  await sleep(800);
  await shot('group.png');

  win.close();
}

app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); app.exit(1); });
