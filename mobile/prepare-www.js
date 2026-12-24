// Copies the desktop renderer (index.html, styles.css, js/) into www/ and bakes in the device-sync config
// so the phone app syncs out of the box. Re-run before every APK build.
// Without a sync-config.json (the public build made by .github/workflows/release.yml) nothing is baked in:
// the person pastes their sync code into Settings -> Device sync on the phone instead.
const fs = require('fs');
const path = require('path');

const rendererDir = path.join(__dirname, '..', 'renderer');
const src = path.join(rendererDir, 'index.html');
const outDir = path.join(__dirname, 'www');
const syncFile = path.join(__dirname, 'sync-config.json');
const syncCfg = fs.existsSync(syncFile) ? JSON.parse(fs.readFileSync(syncFile, 'utf8')) : null;
// the app's version and where releases live, for the phone's update check (update-phone.js)
const rootPkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const releases = rootPkg.build.publish.owner + '/' + rootPkg.build.publish.repo;

// optional third channel for Claude's Agent tab; added to an existing phone
// config too (the personal seed below only applies to a fresh install)
const agentFile = path.join(__dirname, 'agent-sync-config.json');
const agentCfg = fs.existsSync(agentFile) ? JSON.parse(fs.readFileSync(agentFile, 'utf8')) : null;
// fourth channel for the School tab, merged in the same way
const schoolFile = path.join(__dirname, 'school-sync-config.json');
const schoolCfg = fs.existsSync(schoolFile) ? JSON.parse(fs.readFileSync(schoolFile, 'utf8')) : null;
const addChannel = (name, cfg) => cfg ? `try{ var c=JSON.parse(localStorage.getItem('tasks.sync.v1')); if(c&&c.url)c={personal:c}; if(c&&!c.${name}){ c.${name}=${JSON.stringify(cfg)}; localStorage.setItem('tasks.sync.v1',JSON.stringify(c)); } }catch(e){}` : '';

let html = fs.readFileSync(src, 'utf8');
// the desktop page's Content-Security-Policy allows only its own script files; Capacitor's native bridge is an
// inline script the WebView injects, so the phone build goes without it (the WebView has no Node side to reach)
html = html.replace(/<!--\s*Only the app's own scripts[^]*?-->\s*<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '');
const seed = `<script>
window.ROMULUS_VERSION=${JSON.stringify(rootPkg.version)}; window.ROMULUS_RELEASES=${JSON.stringify(releases)};
${syncCfg ? `try{ if(!localStorage.getItem('tasks.sync.v1')) localStorage.setItem('tasks.sync.v1', ${JSON.stringify(JSON.stringify(syncCfg))}); }catch(e){}` : ''}
${addChannel('agent', agentCfg)}
${addChannel('school', schoolCfg)}
</script>`;
// calendar accounts on the phone (window.phoneCal, read by the Settings → Calendars panel)
const calPhone = '<script>\n' + fs.readFileSync(path.join(__dirname, 'cal-phone.js'), 'utf8') + '</script>';
// Finance on the phone (window.phoneFinance: fingerprint-locked, paired from the computer's Finance tab)
const financePhone = '<script>\n' + fs.readFileSync(path.join(__dirname, 'finance-phone.js'), 'utf8') + '</script>';
// "Update" banner when a newer release is on GitHub (update-phone.js)
const updatePhone = '<script>\n' + fs.readFileSync(path.join(__dirname, 'update-phone.js'), 'utf8') + '</script>';
// store.js says which build of the phone app this is. On Android each build flavor brings its own copy from
// android/app/src/<flavor>/assets/public ('github': the APK on the releases page, 'play': Google Play), so it
// isn't in www/. iOS has no flavors: `node prepare-www.js --store appstore` writes www/store.js instead.
// the iPhone's home-screen widgets: the page hands them their rows (widgets-phone.js; does nothing on Android)
const widgetsPhone = '<script>\n' + fs.readFileSync(path.join(__dirname, 'widgets-phone.js'), 'utf8') + '</script>';
const store = '<script src="store.js"></script>';
const storeArg = process.argv.indexOf('--store');
const storeName = storeArg > 0 ? process.argv[storeArg + 1] : null;
if (storeArg > 0 && !/^[a-z]+$/.test(storeName || '')) { console.error('usage: node prepare-www.js [--store appstore]'); process.exit(1); }
// the desktop page's Content-Security-Policy bans inline scripts, and the phone page is built from them, so it stays desktop-only
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\r?\n?/, '');
// What the phone page can still be held to without a device to try a stricter rule on: no plug-in content, no <base>
// that re-points every address on the page, and no form posted anywhere. (Scripts can't be limited to the app's own
// files here yet: on an older WebView Capacitor's bridge arrives as an inline script, and so do the blocks below.)
const PHONE_CSP = '<meta http-equiv="Content-Security-Policy" content="object-src \'none\'; base-uri \'none\'; form-action \'none\'">';
html = html.replace('<head>', () => '<head>\n' + PHONE_CSP + '\n' + store + '\n' + seed + '\n' + calPhone + '\n' + financePhone + '\n' + updatePhone + '\n' + widgetsPhone);

fs.mkdirSync(outDir, { recursive: true });
// everything else in renderer/ (the stylesheets and the page's scripts) goes over as it is
fs.cpSync(rendererDir, outDir, { recursive: true, filter: (p) => path.resolve(p) !== path.resolve(src) });
fs.writeFileSync(path.join(outDir, 'index.html'), html);
if (storeName) {
  fs.writeFileSync(path.join(outDir, 'store.js'), '// Which build of the phone app this is (index.html loads it first; prepare-www.js --store wrote it).\n' +
    'window.ROMULUS_STORE = ' + JSON.stringify(storeName) + ';\n');
} else {
  fs.rmSync(path.join(outDir, 'store.js'), { force: true }); // an Android build takes the flavor's copy, not one left by an iOS build
}
console.log('www/index.html written ' + (syncCfg ? 'with baked sync config' : 'without a sync config (none in mobile/; paste the sync code in Settings on the phone)') + ' (plus the rest of renderer/)');

// the home-screen widget reads the same config natively from res/raw
const rawDir = path.join(__dirname, 'android', 'app', 'src', 'main', 'res', 'raw');
if (fs.existsSync(path.join(__dirname, 'android'))) {
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'sync_config.json'), JSON.stringify(syncCfg || {}));
  // the Today / Claude-needs-you / School widgets read these channels too
  fs.writeFileSync(path.join(rawDir, 'agent_sync_config.json'), JSON.stringify(agentCfg || {}));
  fs.writeFileSync(path.join(rawDir, 'school_sync_config.json'), JSON.stringify(schoolCfg || {}));
  console.log('res/raw/sync_config.json written for the widget');
  // the phone's own sign-in clients for calendar accounts (CalAccountsPlugin.java), from oauth-clients.json:
  // Google needs an Android-type client of its own; Microsoft is the desktop's Entra app with an Android platform added
  const oauthFile = path.join(__dirname, '..', 'oauth-clients.json');
  const oauth = fs.existsSync(oauthFile) ? JSON.parse(fs.readFileSync(oauthFile, 'utf8')) : {};
  const phoneClients = {
    google: { clientId: (oauth.googleAndroid && oauth.googleAndroid.clientId) || '' },
    microsoft: { clientId: (oauth.microsoft && oauth.microsoft.clientId) || '' }
  };
  fs.writeFileSync(path.join(rawDir, 'oauth_clients.json'), JSON.stringify(phoneClients));
  // the Firebase project the Agent's notifications come through (Push.java): {projectId, appId, apiKey, senderId},
  // from the Firebase console's Android app. In mobile/push-config.json, or the PUSH_CONFIG_JSON variable in a
  // release build. Without it the app is built without notifications.
  const pushFile = path.join(__dirname, 'push-config.json');
  let pushCfg = {};
  try { pushCfg = JSON.parse(fs.existsSync(pushFile) ? fs.readFileSync(pushFile, 'utf8') : (process.env.PUSH_CONFIG_JSON || '{}')); } catch (e) { pushCfg = {}; }
  const pushSet = !!(pushCfg.projectId && pushCfg.appId && pushCfg.apiKey);
  fs.writeFileSync(path.join(rawDir, 'push_config.json'), JSON.stringify(pushSet ? { projectId: pushCfg.projectId, appId: pushCfg.appId, apiKey: pushCfg.apiKey, senderId: pushCfg.senderId || '' } : {}));
  console.log('res/raw/push_config.json written (notifications: ' + (pushSet ? 'set' : 'not set up') + ')');
  console.log('res/raw/oauth_clients.json written (Google: ' + (phoneClients.google.clientId ? 'set' : 'not set up') +
    ', Microsoft: ' + (phoneClients.microsoft.clientId ? 'set' : 'not set up') + ')');
}

// the iPhone app's own sign-in clients for calendar accounts (CalAccountsPlugin.swift), from oauth-clients.json:
// Google needs an iOS-type client of its own (googleIos); Microsoft is the desktop's Entra app with an iOS platform
// added (bundle id com.jartro.tasks). Always written, even empty, because the Xcode project bundles the file.
const iosAppDir = path.join(__dirname, 'ios', 'App', 'App');
if (fs.existsSync(iosAppDir)) {
  const oauthFile = path.join(__dirname, '..', 'oauth-clients.json');
  const oauth = fs.existsSync(oauthFile) ? JSON.parse(fs.readFileSync(oauthFile, 'utf8')) : {};
  const iosClients = {
    google: { clientId: (oauth.googleIos && oauth.googleIos.clientId) || '' },
    microsoft: { clientId: (oauth.microsoft && oauth.microsoft.clientId) || '' }
  };
  fs.writeFileSync(path.join(iosAppDir, 'oauth_clients.json'), JSON.stringify(iosClients));
  console.log('ios/App/App/oauth_clients.json written (Google: ' + (iosClients.google.clientId ? 'set' : 'not set up') +
    ', Microsoft: ' + (iosClients.microsoft.clientId ? 'set' : 'not set up') + ')');
}
