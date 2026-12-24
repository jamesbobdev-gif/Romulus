/* Finance on the phone: the same Finance tab as the desktop, backed by the FinanceVault plugin
   (FinanceVaultPlugin.java) instead of the desktop's main process. prepare-www.js puts this in
   www/index.html ahead of the app, as window.phoneFinance with the desktop bridge's finance* calls.

   Pairing: the computer's Finance tab shows a QR code (main/finance.js finance:pairCode) with the SimpleFIN
   link and his fixed/variable corrections; this phone scans it, then downloads from SimpleFIN and Yahoo
   Finance itself (the shared code in renderer/js/finance-core.js, through the plugin's http call).
   Or, with no code: the SimpleFIN link a computer keeps in the :finance sync row, opened with his Finance
   passphrase (renderer/js/finance-share.js). A phone paired with a code can make that row's copy itself under a
   passphrase he picks, so his computers connect without a new setup token.
   The same on every device: the accounts and their history, his marks, the EBT settings and the purchases his
   computer read from email are merged with his other devices through that row (renderer/js/finance-sync.js),
   sealed under the shared link's key, which this vault keeps once he has typed the passphrase here.
   Locking: everything is kept encrypted (AES-GCM) under a random key that the plugin hands out only after
   his fingerprint. The key lives in memory while Finance is open and is dropped when he leaves the app,
   after 30 minutes without use, or when he taps lock. Purchase emails are read on the computer only. */
(function () {
  var cap = window.Capacitor;
  if (!cap || typeof cap.nativePromise !== 'function' || !cap.isPluginAvailable || !cap.isPluginAvailable('FinanceVault')) return;
  var call = function (method, opts) { return cap.nativePromise('FinanceVault', method, opts || {}); };
  var core = function () { return window.FinCore; };

  var IDLE_LOCK_MS = 30 * 60 * 1000;
  var MIN_REFRESH_MS = 15 * 60 * 1000; // SimpleFIN allows a couple dozen refreshes a day (shared with the computer)
  var STALE_MS = 6 * 60 * 60 * 1000;
  var QUOTE_MS = 55 * 1000, DAILY_MS = 3 * 60 * 60 * 1000;
  var PREFIX = 'tasks-finance:1:';
  var AAD = new TextEncoder().encode('tasks-finance-phone-v1');

  var key = null, vault = null, idleTimer = null, native = false;
  var lastQuotes = null, lastDaily = null, sectorsKnown = {};
  var lockedCbs = [], updatedCbs = [];

  var b64 = function (bytes) { var s = ''; bytes = new Uint8Array(bytes); for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); };
  var unb64 = function (s) { var bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)); var out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

  // fetch's shape over the plugin (SimpleFIN and Yahoo only; the page itself can't reach them)
  async function doFetch(url, opts) {
    var r = await call('http', { url: url, headers: (opts && opts.headers) || {} });
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async function () { return JSON.parse(r.body); }, text: async function () { return r.body; } };
  }
  async function useKey(raw) { return crypto.subtle.importKey('raw', unb64(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }
  async function save() {
    if (!key || !vault) return;
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: AAD }, key, new TextEncoder().encode(JSON.stringify(vault)));
    await call('write', { data: JSON.stringify({ v: 1, iv: b64(iv), data: b64(data) }) });
  }
  async function open(k) {
    var r = await call('read');
    if (!r.data) throw new Error('Finance’s data is missing on this phone. Forget it and pair again.');
    var box = JSON.parse(r.data);
    var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: AAD }, k, unb64(box.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function lock(why) {
    var was = !!key;
    key = null; vault = null; lastQuotes = null; lastDaily = null; sectorsKnown = {};
    clearTimeout(idleTimer); idleTimer = null;
    if (was) lockedCbs.forEach(function (cb) { try { cb(why || 'asked'); } catch (e) {} });
  }
  // EBT settings saved while locked (finance-ebt.js ebtPending) go into the vault once it's open
  async function takePendingEbt() {
    var e = typeof ebtPending === 'function' ? ebtPending() : null;
    if (!e || !key || !vault) return;
    vault.ebt = e; vault.ebtAt = Date.now();
    await save();
    ebtFinishPending(e);
  }
  function stillHere() { clearTimeout(idleTimer); idleTimer = setTimeout(function () { lock('idle'); }, IDLE_LOCK_MS); }
  // leaving the app locks it (but not the fingerprint prompt or the scanner, which hide the page for a moment)
  document.addEventListener('visibilitychange', function () { if (document.hidden && !native) lock('away'); });
  async function withNative(p) { native = true; try { return await p; } finally { setTimeout(function () { native = false; if (document.hidden) lock('away'); }, 1500); } } // he may have left in that moment

  async function refresh(force) {
    var last = (vault.cache && vault.cache.fetchedAt) || 0;
    if (Date.now() - last < MIN_REFRESH_MS) {
      if (force) return { ok: false, error: 'Updated ' + Math.round((Date.now() - last) / 60000) + ' min ago. SimpleFIN allows a refresh every 15 minutes.' };
      return { ok: true, skipped: true };
    }
    var k = key;
    var got = await core().downloadAccounts(vault.accessUrl, doFetch);
    if (key !== k) return { ok: false, error: 'locked' };
    vault.cache = { fetchedAt: Date.now(), accounts: core().mergeAccounts(vault.cache && vault.cache.accounts, got.accounts, Date.now()), errors: got.errors };
    await save();
    return { ok: true };
  }
  // what the computer's QR code holds: the SimpleFIN link and his corrections
  function readPairing(text) {
    var t = String(text || '').trim();
    if (t.indexOf(PREFIX) !== 0) return null;
    var o; try { o = JSON.parse(new TextDecoder().decode(unb64(t.slice(PREFIX.length)))); } catch (e) { return null; }
    var x = o && core().checkSimplefinUrl(o.u);
    if (!x || !x.username || !x.password) return null;
    var kinds = {};
    Object.keys((o.k && typeof o.k === 'object') ? o.k : {}).slice(0, 2000).forEach(function (p) { if (['fixed', 'variable', 'skip', 'income'].indexOf(o.k[p]) !== -1) kinds[String(p).slice(0, 80)] = o.k[p]; });
    return { accessUrl: o.u, kinds: kinds };
  }
  // the same text, from this phone, for another phone or computer (main/finance.js pairPayload)
  function makePairing() {
    var enc = function (o) { return PREFIX + b64(new TextEncoder().encode(JSON.stringify(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    var withKinds = enc({ u: vault.accessUrl, k: vault.kinds || {} });
    return withKinds.length <= 1600 ? withKinds : enc({ u: vault.accessUrl, k: {} });
  }
  var why = function (e) { return (e && (e.message || e.errorMessage)) || String(e); };
  // a pairing text in hand (scanned, or opened from a typed code): his fingerprint, then the first download
  async function join(text) {
    var p = readPairing(text);
    if (!p) return { ok: false, error: 'That isn’t a Finance code. On your other device, open Finance → add another device → Show a code.' };
    var a = await call('available');
    if (!a.ok) return { ok: false, error: a.reason };
    var raw;
    try { raw = (await withNative(call('create'))).key; }
    catch (e) { return e && e.code === 'CANCELLED' ? { ok: false, cancelled: true } : { ok: false, error: why(e) }; }
    key = await useKey(raw);
    vault = { accessUrl: p.accessUrl, kinds: p.kinds, cache: { fetchedAt: 0, accounts: [], errors: [] } };
    await save();
    await takePendingEbt(); // a balance he saved before pairing
    stillHere();
    try { await refresh(false); } catch (e) { return { ok: true, warning: why(e) }; }
    return { ok: true };
  }
  /* the link his computer keeps in the :finance sync row (renderer/js/finance-share.js opens it with his Finance
     passphrase); the box itself is kept in the vault, so this phone can put it back if the row goes empty */
  var wrong = 0, waitUntil = 0;
  async function joinShared(box, passphrase) {
    var S = window.FinShare;
    if (!S || !S.ok(box)) return { ok: false, error: 'The connection your computer shared can’t be read. Use a code from your computer instead.' };
    if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + Math.ceil((waitUntil - Date.now()) / 1000) + ' seconds.' };
    var a = await call('available');
    if (!a.ok) return { ok: false, error: a.reason };
    var got, u;
    try { got = await S.unlock(box, passphrase); } catch (e) { return { ok: false, error: why(e) }; }
    u = got && got.u;
    if (!u) {
      wrong++; if (wrong >= 3) waitUntil = Date.now() + Math.min(300, Math.pow(2, wrong - 3) * 5) * 1000;
      return { ok: false, error: 'Wrong passphrase. Use the Finance passphrase from your computer.' };
    }
    var x = core().checkSimplefinUrl(u);
    if (!x || !x.username || !x.password) return { ok: false, error: 'The shared connection isn’t a SimpleFIN link. Use a code from your computer instead.' };
    wrong = 0; waitUntil = 0;
    var raw;
    try { raw = (await withNative(call('create'))).key; }
    catch (e) { return e && e.code === 'CANCELLED' ? { ok: false, cancelled: true } : { ok: false, error: why(e) }; }
    key = await useKey(raw);
    vault = { accessUrl: u, kinds: {}, shared: box, shareKey: got.key, cache: { fetchedAt: 0, accounts: [], errors: [] } };
    await save();
    await takePendingEbt();
    stillHere();
    try { await refresh(false); } catch (e) { return { ok: true, warning: why(e) }; }
    return { ok: true };
  }

  window.phoneFinance = {
    phone: true,
    financeStatus: async function () {
      var s = await call('isSetUp');
      return { setUp: !!s.setUp, unlocked: !!key, fetchedAt: vault && vault.cache ? vault.cache.fetchedAt || 0 : 0, waitSeconds: 0, minPassphrase: 0, phone: true };
    },
    // scan the computer's code, take his fingerprint, then the first download
    financePair: async function () {
      var a = await call('available');
      if (!a.ok) return { ok: false, error: a.reason };
      var text;
      try { text = (await withNative(call('scan'))).text; }
      catch (e) { return e && e.code === 'CANCELLED' ? { ok: false, cancelled: true } : { ok: false, error: why(e) }; }
      if (!readPairing(text)) return { ok: false, error: 'That isn’t the Finance pairing code. On the computer, open Finance → pair your phone → Show the code.' };
      return join(text);
    },
    // the scanner alone: the page decides what the code is (a pairing code goes through renderer/js/pair.js first)
    financeScan: async function () {
      try { return { ok: true, text: String((await withNative(call('scan'))).text || '').trim() }; }
      catch (e) { return e && e.code === 'CANCELLED' ? { ok: false, cancelled: true } : { ok: false, error: why(e) }; }
    },
    financeJoin: function (text) { return join(text); },
    financeSharePayload: async function () {
      if (!key) return { ok: false, error: 'locked' };
      stillHere();
      return { ok: true, text: makePairing() };
    },
    // the :finance sync row (renderer/js/finance.js finShareUp): this phone's copy, or none if it was paired with a code
    financeShareBox: async function () {
      if (!key) return { ok: false, error: 'locked' };
      return vault.shared ? { ok: true, box: vault.shared } : { ok: false, none: true };
    },
    financeSetupShared: function (box, passphrase) { return joinShared(box, passphrase); },
    // a phone paired with a code has no passphrase: he picks one here so his computers can connect by themselves
    financeMakeShareBox: async function (passphrase) {
      if (!key || !window.FinShare) return { ok: false, error: 'locked' };
      stillHere();
      var k = key, made;
      try { made = await window.FinShare.makeKeyed(vault.accessUrl, passphrase); } catch (e) { return { ok: false, error: why(e) }; }
      if (key !== k) return { ok: false, error: 'locked' };
      vault.shared = made.box; vault.shareKey = made.key;
      await save();
      return { ok: true, box: made.box };
    },
    /* Finance the same on every device (renderer/js/finance-sync.js, as main/finance.js finance:sync): what the row
       holds is merged into this vault, and a new sealed copy comes back when the row is missing something this
       phone has. needKey: he hasn't typed the row's passphrase on this phone (financeAdoptShare). */
    financeSync: async function (rowBox, remote) {
      if (!key) return { ok: false, error: 'locked' };
      var Y = window.FinSync;
      if (!Y || !window.FinShare || !window.FinShare.ok(rowBox) || !vault.shareKey || !Y.sameBox(rowBox, vault.shared)) return { ok: false, needKey: true };
      var k = key, sk = unb64(vault.shareKey);
      try {
        var theirs = remote ? await Y.read(sk, remote) : null;
        if (key !== k) return { ok: false, error: 'locked' };
        var r = Y.step(vault, theirs, Date.now());
        if (r.changed) await save();
        return { ok: true, changed: r.changed, box: r.push ? await Y.seal(sk, r.state) : null };
      } catch (e) { return { ok: false, error: why(e) }; }
    },
    // the passphrase the row's box is locked with, typed here once: its key is kept in this vault
    financeAdoptShare: async function (box, passphrase) {
      if (!key) return { ok: false, error: 'locked' };
      var S = window.FinShare;
      if (!S || !S.ok(box)) return { ok: false, error: 'The shared Finance copy can’t be read.' };
      if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + Math.ceil((waitUntil - Date.now()) / 1000) + ' seconds.' };
      stillHere();
      var k = key, got;
      try { got = await S.unlock(box, passphrase); } catch (e) { return { ok: false, error: why(e) }; }
      if (!got) {
        wrong++; if (wrong >= 3) waitUntil = Date.now() + Math.min(300, Math.pow(2, wrong - 3) * 5) * 1000;
        return { ok: false, error: 'Wrong passphrase. Use the Finance passphrase from your computer.' };
      }
      wrong = 0; waitUntil = 0;
      if (key !== k) return { ok: false, error: 'locked' };
      vault.shared = box; vault.shareKey = got.key;
      await save();
      return { ok: true };
    },
    financeUnlock: async function () {
      if (key) { stillHere(); return { ok: true }; }
      var raw;
      try { raw = (await withNative(call('unlock'))).key; }
      catch (e) {
        if (e && e.code === 'CANCELLED') return { ok: false, cancelled: true };
        if (e && e.code === 'NOT_VISIBLE') return { ok: false, notVisible: true }; // asked while the app was in the background
        return { ok: false, error: why(e), invalidated: !!(e && e.code === 'INVALIDATED') };
      }
      var k = await useKey(raw);
      try { vault = await open(k); } catch (e) { return { ok: false, error: 'Couldn’t open Finance’s data on this phone. Forget it and pair again.' }; }
      key = k; stillHere();
      await takePendingEbt();
      var warning;
      if (Date.now() - ((vault.cache && vault.cache.fetchedAt) || 0) > STALE_MS) { try { await refresh(false); } catch (e) { warning = why(e); } }
      return { ok: true, warning: warning };
    },
    financeLock: async function () { lock('asked'); return true; },
    financeScreen: async function (on) { try { await call('secure', { on: !!on }); } catch (e) {} return true; },
    financeData: async function () {
      if (!key) return { locked: true };
      stillHere();
      var c = vault.cache || {};
      return { locked: false, fetchedAt: c.fetchedAt || 0, accounts: c.accounts || [], errors: c.errors || [], kinds: vault.kinds || {}, ebt: vault.ebt || {},
        receipts: vault.receipts || [], mail: { phone: true } };
    },
    financeRefresh: async function () {
      if (!key) return { ok: false, error: 'locked' };
      stillHere();
      try { return await refresh(true); } catch (e) { return { ok: false, error: why(e) }; }
    },
    financeSetKind: async function (payee, kind) {
      if (!key) return { ok: false, error: 'locked' };
      stillHere();
      var k = String(payee || '').slice(0, 80).trim();
      if (!k || (kind != null && !window.FinSync.kindOk(k, kind))) return { ok: false, error: 'bad kind' };
      var kinds = Object.assign({}, vault.kinds);
      if (kind == null) delete kinds[k]; else kinds[k] = kind;
      vault.kinds = kinds;
      var at = Object.assign({}, vault.kindsAt); at[k] = Date.now(); vault.kindsAt = at; // so his other devices take the later change
      await save();
      return { ok: true, kinds: kinds };
    },
    // the EBT wallet (renderer/js/finance-ebt.js, a page script here): kept in this phone's vault
    // locked (Settings → EBT): the plain copy, marked, until the next unlock (finance-ebt.js ebtKeepPending)
    financeSetEbt: async function (ebt) {
      if (!key) return ebtKeepPending(ebt) ? { ok: true, ebt: ebtClean(ebt), locked: true } : { ok: false, error: 'Couldn’t save that.' };
      stillHere();
      vault.ebt = ebtClean(ebt); vault.ebtAt = Date.now();
      await save();
      return { ok: true, ebt: vault.ebt };
    },
    // the tab asks every minute while it's open: that doesn't count as using it
    financeStocks: async function (force) {
      if (!key) return { locked: true };
      if (force) stillHere();
      var C = core(), k = key;
      var held = C.holdingsOf((vault.cache && vault.cache.accounts) || []);
      if (!held.length) return { held: 0, rows: [] };
      var symbols = held.map(function (h) { return h.symbol; }).filter(Boolean), error = null;
      if (force || !lastQuotes || Date.now() - lastQuotes.at >= QUOTE_MS) {
        try { var got = await C.fetchQuotes(symbols, doFetch, '1d', lastQuotes && lastQuotes.quotes); if (key !== k) return { locked: true }; lastQuotes = { at: Date.now(), quotes: got.quotes, warning: got.warning }; }
        catch (e) { if (key !== k) return { locked: true }; error = why(e); }
      }
      if (!lastDaily || Date.now() - lastDaily.at >= DAILY_MS) {
        try { var d = await C.fetchQuotes(symbols, doFetch, '1y', lastDaily && lastDaily.quotes); if (key !== k) return { locked: true }; lastDaily = { at: Date.now(), quotes: d.quotes }; }
        catch (e) { if (key !== k) return { locked: true }; }
      }
      // sectors hardly change: asked once per ticker while unlocked (the Portfolio mix charts)
      var missing = symbols.filter(function (s) { return !(s in sectorsKnown); });
      if (missing.length) {
        var sec = await C.fetchSectors(missing, doFetch).catch(function () { return {}; });
        if (key !== k) return { locked: true };
        missing.forEach(function (s) { sectorsKnown[s] = sec[s] || null; });
      }
      return C.stocksView(held, lastQuotes && lastQuotes.quotes, lastDaily && lastDaily.quotes, error, lastQuotes && lastQuotes.warning, sectorsKnown);
    },
    // this phone only: the computer and SimpleFIN keep working
    financeForget: async function () { lock('forgotten'); await call('forget'); try { localStorage.removeItem('finance.ebtCopy'); } catch (e) {} return { ok: true }; },
    onFinanceLocked: function (cb) { lockedCbs.push(cb); },
    onFinanceUpdated: function (cb) { updatedCbs.push(cb); },
    _readPairing: readPairing,
  };
})();
