/* Option cards: a picture for each link Claude or the mini PC suggests, and Amazon links checked
   against the real product page (price, rating, photo) so a made-up link never reaches the user. */
const path = require('path');
const fs = require('fs');
const { AGENT_BROWSER_PORT, agentBrowserDir, findNode, ensureAgentBrowser } = require('./agent-browser');
const { QWEN_BROWSER_LOCAL_PORT, ensureQwenBrowser } = require('./qwen-browser');
const { isPublicUrl, fetchPublic } = require('./helpers');
const { hostOf } = require('./util');

let ctx = null; // { readConfig, agentLog, newHiddenWindow }
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const agentLog = (m) => ctx.agentLog(m);

// The preview picture a page publishes for link previews (og:image / twitter:image) — works for
// most sites (3D-print sites, stores, booking pages…). Plain fetch first; sites behind a bot
// check (Printables, Makerworld) get loaded in a hidden browser window, which passes it.
// a Shopify store's page: its files come from Shopify's CDN and it names its shop (Shop Pay checks out there)
const SHOPIFY_PAGE = /cdn\.shopify\.com\/|\bShopify\.shop\s*=|myshopify\.com/i;
const PREVIEW_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
// a store's stand-in for a product with no photo (Instacart's "missing-item" picture): no picture at all
const NO_PICTURE = /\/missing-item[-.]/i;
function absHttps(img, pageUrl) {
  try { const u = new URL(String(img).replace(/&amp;/g, '&'), pageUrl).href; return /^https:\/\//i.test(u) ? u : null; } catch (e) { return null; }
}
// info (optional): filled in with what the page says about itself (info.shopify: a Shopify store, so Shop Pay)
async function pagePreviewImage(url, lane, info) {
  if (!isPublicUrl(url)) return null; // never this computer, the mini PC or the LAN, whatever link an answer carries
  try {
    // each redirect is checked too: a public link may not lead the app to an address on this computer or network
    const r = await fetchPublic(url, { headers: { 'User-Agent': PREVIEW_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
    if (r.ok) {
      const h = (await r.text()).slice(0, 600000);
      if (info && SHOPIFY_PAGE.test(h)) info.shopify = true;
      const meta = (p) => (h.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)["']`, 'i'))
        || h.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, 'i')) || [])[1];
      const img = meta('og:image') || meta('og:image:url') || meta('twitter:image') || meta('twitter:image:src');
      if (img && !NO_PICTURE.test(img)) return absHttps(img, url);
      // Instacart publishes no og:image, but its product photo is in the page (the first one is the item's)
      const ic = /instacart\.com\//i.test(url) && h.match(/https:\/\/[a-z0-9.]+\/(?:assets\/domains\/)?product-image\/file\/large_[^"'\\\s]+/i); // cloudfront, or instacart.com/assets/domains/…
      if (ic) return ic[0];
    }
  } catch (e) {}
  // blocked (bot check, e.g. MakerWorld): Claude's browser is a real Chrome and gets through; the app's
  // own hidden window is the last resort
  // (for the mini PC's answers, through its own browser there: nothing opens on this computer)
  return (await agentBrowserPreview(url, lane)) || (lane === 'local' ? null : hiddenWindowPreview(url));
}
/* A page loaded only to read its preview picture gets nothing a page can ask for: no microphone, camera, location,
   notifications or any other permission (Electron grants them all when nobody says no), no download, and nowhere to
   go but public https pages, so it can't hand the computer a tel:, ms-settings: or search-ms: link, or walk to an
   address on this network. wc: the hidden window's webContents (anything with .session and .on, for tests). */
function guardPreview(wc) {
  const s = wc.session;
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  if (s.setDevicePermissionHandler) s.setDevicePermissionHandler(() => false);
  s.on('will-download', (e) => e.preventDefault());
  const stay = (e, url) => { if (!/^https:\/\//i.test(String(url)) || !isPublicUrl(String(url))) e.preventDefault(); };
  wc.on('will-navigate', stay);
  wc.on('will-redirect', stay);
  wc.on('will-frame-navigate', (e) => stay(e, e.url));
}
let previewWindows = 0;
async function hiddenWindowPreview(url) {
  while (previewWindows >= 3) await new Promise((r) => setTimeout(r, 300)); // at most 3 hidden pages at once
  previewWindows++;
  // its own throwaway session: no cookies or storage shared with the app's window or with other previews
  const w = ctx.newHiddenWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, contextIsolation: true, partition: 'preview-' + Date.now() + '-' + previewWindows } });
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  guardPreview(w.webContents);
  try {
    await Promise.race([w.loadURL(url, { userAgent: PREVIEW_UA }).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
    for (let i = 0; i < 16; i++) { // a bot check takes a few seconds to wave the page through
      const img = await w.webContents.executeJavaScript(
        `(()=>{const m=s=>{const e=document.querySelector(s);return e&&e.content};return m('meta[property="og:image"]')||m('meta[name="og:image"]')||m('meta[name="twitter:image"]')||m('meta[property="twitter:image"]')||''})()`).catch(() => '');
      if (img) return absHttps(img, url);
      await new Promise((r) => setTimeout(r, 750));
    }
    return null;
  } finally { if (!w.isDestroyed()) w.destroy(); previewWindows--; }
}
// Check an Amazon link is a real product page and pull its photo/price/rating.
// Links that don't check out are dropped, so Claude can't hand the user a made-up one.
async function enrichOption(o, lane) {
  if (!o || typeof o !== 'object') return null; // an AI's list with an empty place in it: that one is left out
  const url = String(o.url || '');
  const base = { label: String(o.label || '').slice(0, 80), desc: String(o.desc || '').slice(0, 200) };
  const m = url.match(/^https:\/\/(?:www\.)?amazon\.com\/(?:.*\/)?dp\/([A-Z0-9]{10})/i);
  if (!m) {
    if (!/^https:\/\//i.test(url) || !isPublicUrl(url)) return null;
    const info = {};
    const image = await pagePreviewImage(url, lane, info).catch(() => null);
    // a Shopify store: the Agent can order it through Shop Pay after his yes (the shopping skill)
    const shopify = info.shopify || /(^|\.)myshopify\.com$/i.test(hostOf(url));
    return Object.assign(base, { url }, image ? { image } : {}, shopify ? { shop: 'shopify' } : {});
  }
  const clean = 'https://www.amazon.com/dp/' + m[1];
  try {
    const r = await fetch(clean, { headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, signal: AbortSignal.timeout(15000) });
    const h = await r.text();
    if (/validateCaptcha/.test(h)) return amazonViaBrowser(base, clean, lane); // bot check: Claude's browser gets through
    if (!r.ok || !/id="productTitle"/.test(h)) return null;                    // not a real product page
    // Amazon keeps the main photo in different spots depending on the page layout; .gif is a blank placeholder
    const img = [/data-old-hires="(https:[^"]+)"/, /"hiRes":"(https:[^"]+)"/, /data-a-dynamic-image="\{&quot;(https:[^&]+)&quot;/,
      /"large":"(https:[^"]+)"/, /property="og:image" content="(https:[^"]+)"/]
      .map((re) => (h.match(re) || [])[1]).find((u) => u && !/\.gif$/i.test(u));
    if (!img) return null; // no real product photo: usually a sketchy listing, and the user wants to see what he's buying
    const price = (h.match(/<span class="a-offscreen">(\$[0-9.,]+)<\/span>/) || [])[1];
    const rating = (h.match(/([0-9.]+) out of 5 stars/) || [])[1];
    return Object.assign(base, { url: clean,
      image: img.replace(/\._[^/]*_\.(jpg|png)$/i, '._AC_SL500_.$1'),
      price: price || null, rating: rating ? rating + '/5' : null });
  } catch (e) { return amazonViaBrowser(base, clean, lane); }
}
// Amazon's picture for a product number, from its image server (no product page, so no bot check).
// A product it has no picture for comes back as a 1-pixel gif: null then.
async function amazonAsinPicture(url) {
  const m = String(url).match(/\/dp\/([A-Z0-9]{10})/i);
  if (!m) return null;
  const img = 'https://m.media-amazon.com/images/P/' + m[1].toUpperCase() + '.01._SCLZZZZZZZ_.jpg';
  try {
    const r = await fetch(img, { headers: { 'User-Agent': PREVIEW_UA }, signal: AbortSignal.timeout(8000) });
    const ok = r.ok && /^image\/(jpeg|png|webp)/i.test(r.headers.get('content-type') || '') && (await r.arrayBuffer()).byteLength > 1000;
    return ok ? img : null;
  } catch (e) { return null; }
}
// Amazon showed the app its bot check (or didn't answer): keep the link, and get the photo from Amazon's
// image server, or failing that through Claude's browser, so the card isn't blank. (The browser's
// cookie-free tab now usually gets the same "Continue shopping" check, so it is the last resort.)
async function amazonViaBrowser(base, url, lane) {
  const asinImg = await amazonAsinPicture(url);
  if (asinImg) return Object.assign(base, { url, image: asinImg });
  const img = await agentBrowserPreview(url, lane).catch(() => null);
  return Object.assign(base, { url }, img && !/\.gif$/i.test(img) ? { image: img.replace(/\._[^/]*_\.(jpg|png)$/i, '._AC_SL500_.$1') } : {});
}

// Preview pictures for option cards through Claude's browser, for sites whose bot check stops the plain
// fetch and the hidden window. Pages open in background tabs that are closed again; if the browser isn't
// running it's started minimized. Calls made within a moment of each other share one helper process.
const previewBatches = {};
function agentBrowserPreview(url, lane) {
  const k = lane === 'local' ? 'local' : 'claude';
  if (!previewBatches[k]) {
    const batch = previewBatches[k] = { urls: [] };
    batch.done = new Promise((resolve) => setTimeout(() => { delete previewBatches[k]; runBrowserPreview(batch.urls, k).then(resolve, () => resolve({})); }, 150));
  }
  previewBatches[k].urls.push(url);
  return previewBatches[k].done.then((found) => browserPicture(found[url], url));
}
/* What the browser helper read off a page → the picture. Most pages give their preview picture. An Instacart
   page gives its product pictures ("imgs:<img …>…", browser-preview.js): on a search (…/s?k=ground turkey)
   the result closest to what was searched, on a product page the first, which is the item's. */
function browserPicture(v, url) {
  if (typeof v !== 'string' || !v) return null;
  if (!v.startsWith('imgs:')) return v;
  let k = ''; try { k = new URL(url).searchParams.get('k') || ''; } catch (e) {}
  if (k) return instacartPick(v, k);
  const m = v.match(/product-image\/file\/(large_[A-Za-z0-9._-]+)/);
  return m ? ICART_IMG + m[1] : null;
}
async function runBrowserPreview(urls, lane) {
  if ((readConfig().agentRunner || {}).browser === false) return {};
  const node = findNode();
  const local = lane === 'local'; // the mini PC's answers: its own browser (via the SSH tunnel), never one here
  if (!node || !(local ? await ensureQwenBrowser() : await ensureAgentBrowser())) return {};
  const script = path.join(agentBrowserDir(), 'browser-preview.js');
  const src = fs.readFileSync(path.join(__dirname, 'browser-preview.js'), 'utf8');
  try { if (fs.readFileSync(script, 'utf8') !== src) fs.writeFileSync(script, src); } catch (e) { fs.writeFileSync(script, src); }
  return new Promise((resolve) => {
    let out = '';
    const p = require('child_process').spawn(node, [script, String(local ? QWEN_BROWSER_LOCAL_PORT : AGENT_BROWSER_PORT), ...urls], { windowsHide: true });
    const killer = setTimeout(() => { try { p.kill(); } catch (e) {} }, 90 * 1000);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(killer); resolve({}); });
    p.on('close', () => {
      clearTimeout(killer);
      let found = {}; try { found = JSON.parse(out); } catch (e) {}
      agentLog('pictures via ' + (local ? 'the mini PC\'s' : 'Claude\'s') + ' browser: ' + Object.values(found).filter(Boolean).length + ' of ' + urls.length);
      resolve(found);
    });
  });
}

// the Kitchen tab: the picture on a product page, for a pantry item from an order (renderer/js/pantry-pictures.js)
async function kitchenPicture(_e, url) {
  if (!/^https:\/\//i.test(String(url || ''))) return null;
  return pagePreviewImage(String(url).slice(0, 500)).catch(() => null);
}
/* A pantry item with no picture and no product page (an order read from his Instacart account can come with
   neither): Instacart's search for its name, signed out, and the picture of the result whose name is closest.
   html: the search page; each result is an <img> of the product with its name in alt. → image url or null */
const ICART_IMG = 'https://www.instacart.com/image-server/394x394/filters:fill(FFFFFF,true):format(jpg)/d2lnr5mha7bycj.cloudfront.net/product-image/file/';
const ICART_WORDS =(s) => String(s || '').toLowerCase().replace(/&#x27;|&#39;|['’]/g, '').replace(/&amp;/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean)
  .map((w) => (w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1'))); // potatoes = potato, berries = berry
function instacartPick(html, name) {
  const want = ICART_WORDS(name);
  if (!want.length) return null;
  let best = null;
  const re = /<img\b[^>]*?product-image\/file\/(large_[A-Za-z0-9._-]+)[^>]*>/g;
  for (let m, i = 0; (m = re.exec(String(html || ''))) && i < 40; i++) {
    const alt = ICART_WORDS((m[0].match(/\balt="([^"]*)"/) || [])[1]);
    const hit = want.filter((w) => alt.includes(w)).length;
    if (!hit) continue;
    // most of his words, the food itself (the last word) above the brand, then the plainest name; the page's order breaks a tie
    const score = hit * 10 + (alt.includes(want[want.length - 1]) ? 5 : 0) - alt.filter((w) => !want.includes(w)).length;
    if (!best || score > best.score) best = { score, file: m[1] };
  }
  return best ? ICART_IMG + best.file : null;
}
const kitchenPictureFor = (_e, name) => namePicture(name);
// also for an order card that came with no picture and no product page (runner.js, task-context.js picturesByName)
// viaBrowser (the Agent's runs): when Instacart turns the app's own request away, the same search in Claude's
// browser. The Kitchen's half-hourly pass leaves it off, so it never opens a browser on its own.
async function namePicture(name, viaBrowser) {
  const q = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) return null;
  const url = 'https://www.instacart.com/store/s?k=' + encodeURIComponent(q);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': PREVIEW_UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, signal: AbortSignal.timeout(15000) });
    if (r.ok) return instacartPick((await r.text()).slice(0, 3000000), q);
  } catch (e) {}
  return viaBrowser ? agentBrowserPreview(url).catch(() => null) : null;
}
const handlers = { 'kitchen:picture': kitchenPicture, 'kitchen:pictureFor': kitchenPictureFor };

module.exports = { guardPreview, init, handlers, PREVIEW_UA, absHttps, pagePreviewImage, enrichOption, instacartPick, browserPicture, namePicture, amazonAsinPicture };
