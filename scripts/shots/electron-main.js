/* What `npm run shots` starts in place of main.js: the real app, shut in. Run by Electron as its main script
   (scripts/shots.js starts it); it then loads ../../main.js unchanged.
   Before the app's own code runs it:
   - points every folder Electron hands out (user data, app data, documents, downloads...) at the throwaway
     folder in ROMULUS_SHOTS_DIR, so the tasks file, config.json and the old "Tasks" folder main.js would bring
     over are never the real ones;
   - turns the network off: the main process may only connect to this computer itself (lib.js isLoopback), the
     page's Chromium resolves no host name, and the app starts no other program (a command-line AI would have
     its own network). Nothing syncs and no AI can be asked, whatever the page tries;
   - keeps the operating system's keychain out of it (a made-up one), and opens the DevTools port the driver
     connects to (a free port, printed by Chromium as "DevTools listening on ...").
   It quits when the driver drops a file called `quit` into that folder. */
'use strict';
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { isLoopback, connectHost, APP_FOLDERS } = require('./lib');

const dir = process.env.ROMULUS_SHOTS_DIR;
if (!dir || !fs.existsSync(dir)) { console.error('[shots] ROMULUS_SHOTS_DIR is not a folder: start this with `npm run shots`'); process.exit(2); }

for (const name of APP_FOLDERS) {
  const p = path.join(dir, name);
  fs.mkdirSync(p, { recursive: true });
  try { app.setPath(name, p); } catch (e) { console.error('[shots] could not move ' + name + ': ' + e.message); process.exit(2); }
}

// the main process (Node): a connection anywhere but this computer fails, and the driver hears where it was going
const rawConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const host = connectHost(args);
  if (host === null || isLoopback(host)) return rawConnect.apply(this, args);
  console.error('[shots] blocked ' + host);
  process.nextTick(() => this.destroy(Object.assign(new Error('npm run shots: the network is off (' + host + ')'), { code: 'ENETUNREACH' })));
  return this;
};
/* No other program is started either: a command-line AI the app found on this computer would have a network of
   its own. An asked-for program "is not there" (the same answer as one that isn't installed), and the driver
   hears its name. Electron's own helper processes are not started this way and are untouched. */
const cp = require('child_process');
const { EventEmitter } = require('events');
const refused = (file) => { console.error('[shots] not started ' + path.basename(String(file))); return Object.assign(new Error('npm run shots: no other program is started (' + file + ')'), { code: 'ENOENT', errno: -2, syscall: 'spawn', path: String(file) }); };
const deadChild = (file, cb) => {
  const { PassThrough } = require('stream');
  const c = Object.assign(new EventEmitter(), { pid: undefined, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), killed: false, exitCode: null, kill: () => false, unref() {}, ref() {} });
  const err = refused(file);
  process.nextTick(() => { c.stdout.end(); c.stderr.end(); if (typeof cb === 'function') cb(err, '', ''); else c.emit('error', err); c.emit('close', -2, null); });
  return c;
};
const lastFn = (args) => (typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null);
cp.spawn = (file) => deadChild(file);
cp.fork = (file) => deadChild(file);
cp.execFile = (file, ...rest) => deadChild(file, lastFn(rest) || (() => {}));
cp.exec = (cmd, ...rest) => deadChild(String(cmd).split(/\s+/)[0], lastFn(rest) || (() => {}));
cp.spawnSync = (file) => ({ error: refused(file), status: null, signal: null, pid: 0, output: [null, '', ''], stdout: '', stderr: '' });
cp.execFileSync = (file) => { throw refused(file); };
cp.execSync = (cmd) => { throw refused(String(cmd).split(/\s+/)[0]); };

// the page (Chromium): no host name resolves
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost');
app.commandLine.appendSwitch('remote-debugging-port', '0');
app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1');
app.commandLine.appendSwitch('use-mock-keychain');
app.commandLine.appendSwitch('password-store', 'basic');
if (process.platform === 'linux') app.commandLine.appendSwitch('disable-gpu');

const quitFile = path.join(dir, 'quit');
setInterval(() => { if (fs.existsSync(quitFile)) app.exit(0); }, 250).unref();

require('../../main.js');
