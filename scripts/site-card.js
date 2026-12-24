/* Draws the website's share card (site/img/card.png, 1024x500: the picture shown when the link is posted)
   in the app's own colours and fonts: the icon, the name, one line of what it does.
   `npx electron scripts/site-card.js`. The window is drawn off screen. */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const SITE = path.join(__dirname, '..', 'site');
const W = 1024, H = 500;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-card-')));
app.setPath('sessionData', app.getPath('userData'));
const at = (p) => pathToFileURL(path.join(SITE, p)).href;

// the colours are renderer/styles.css's light ones (the site's too: site/styles.css)
const PAGE = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="${at('fonts/fonts.css')}">
<style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
body{background:#FBFBFA;color:#161616;font-family:'Schibsted Grotesk',system-ui,sans-serif;display:flex;align-items:center;gap:60px;padding:0 78px;box-sizing:border-box;-webkit-font-smoothing:antialiased}
/* the icon file has a pale margin round its dark tile: the frame cuts it off */
.icon{width:300px;height:300px;border-radius:62px;overflow:hidden;flex:none;background:#161616;box-shadow:0 2px 4px rgba(22,22,22,.10),0 28px 56px -22px rgba(22,22,22,.38)}
.icon img{width:100%;height:100%;display:block;transform:scale(1.12)}
h1{margin:0;font-size:112px;line-height:1;font-weight:800;letter-spacing:-.035em}
p{margin:20px 0 0;font-size:31px;line-height:1.32;color:#71716C;letter-spacing:-.005em}
p b{font-weight:600;color:#2742C8}
.mono{margin-top:30px;font-family:'Spline Sans Mono',ui-monospace,monospace;font-size:16px;letter-spacing:.14em;text-transform:uppercase;color:#9A9A94}
i{position:fixed;left:0;right:0;bottom:0;height:8px;background:#2742C8}
</style>
<div class="icon"><img src="${at('img/icon.png')}" alt=""></div>
<div><h1>Romulus</h1><p>Your tasks, and an agent that does<br>the errands. <b>With your yes.</b></p><div class="mono">Tasks · Calendar · AI agent</div></div><i></i>`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const page = path.join(app.getPath('userData'), 'card.html');
  fs.writeFileSync(page, PAGE);
  const win = new BrowserWindow({ width: W, height: H, useContentSize: true, show: false, backgroundColor: '#FBFBFA', webPreferences: { offscreen: true, sandbox: true } });
  await win.loadFile(page);
  await win.webContents.executeJavaScript('document.fonts.ready.then(function(){ return true; })');
  await sleep(400);
  let img = await win.webContents.capturePage();
  if (img.getSize().width !== W) img = img.resize({ width: W, height: H, quality: 'best' }); // a scaled display captures bigger
  fs.writeFileSync(path.join(SITE, 'img', 'card.png'), img.toPNG());
  console.log('site/img/card.png ' + W + 'x' + H);
}
app.whenReady().then(main).then(() => app.exit(0)).catch((e) => { console.error(e); app.exit(1); });
