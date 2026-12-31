/* Scripts the Agent writes and runs in the folder he picked (the Apps page → Folder on this computer → "Let the
   Agent run scripts"): one more tool beside agent/folder-tools.js, folder__run_code, for work that tools can't
   do one file at a time (rename two hundred files, add up a CSV, convert a batch).
   A script is a program: once it runs it can do whatever he can on this computer, and is not held to the
   folder. So it is off until he turns it on, and then:
   - No script ever runs in the run that wrote it. The first call saves it as waiting and refuses; the app (not
     the AI) puts the script in front of him: a copy in "Scripts for Romulus" inside the folder and its first
     lines in the task's note (agent/runner.js, askNote below).
   - His yes on that task starts a run where exactly that script may run, once: the text is compared by hash,
     so what he read is what runs. Anything else the AI sends, and anything written during that run, is saved
     as a new script waiting for a new yes.
   - It runs with the folder as its working folder, for two minutes at most, and what it prints comes back.
   Python (when installed), PowerShell on Windows or bash elsewhere, and JavaScript on the node that runs this.
   Plain node, no packages: the runner copies it out of the app beside apps-mcp.js.
   No Electron here, so it can be tested on its own. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { dayKey } = require('./util');

const CODE_MAX = 20000;                    // one script's text
const OUT_MAX = 20000;                     // what comes back of what it printed
const RUN_MS = 120000;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;   // a script nobody said yes to in a week is forgotten
const DIR = 'Scripts for Romulus';
const SHOW_LINES = 60, SHOW_CHARS = 4000; // how much of a waiting script the note itself shows
const NAMES = { python: 'Python', powershell: 'PowerShell', bash: 'bash', javascript: 'JavaScript' };
const EXT = { python: 'py', powershell: 'ps1', bash: 'sh', javascript: 'js' };

/* what can run on this computer → { language: [command, ...args before the script's path] } */
let found = null;
function runners() {
  if (found) return found;
  const works = (cmd, args, want) => {
    try { const r = spawnSync(cmd, args, { timeout: 8000, windowsHide: true, encoding: 'utf8' }); return r.status === 0 && want.test(String(r.stdout) + String(r.stderr)); }
    catch (e) { return false; }
  };
  found = { javascript: [process.execPath] };
  if (process.platform === 'win32') found.powershell = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'];
  else if (works('bash', ['--version'], /bash/i)) found.bash = ['bash'];
  // Windows' own "python" can be a stub that only opens the Store: it has to say its version
  for (const c of [['python'], ['python3'], ['py', '-3']]) if (works(c[0], c.slice(1).concat('--version'), /Python 3/)) { found.python = c; break; }
  return found;
}

const tidy = (code) => String(code == null ? '' : code).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').trim();
const hashOf = (language, code) => crypto.createHash('sha256').update(language + '\n' + tidy(code)).digest('hex');
function readPending(file, now) {
  let a = []; try { a = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
  return (Array.isArray(a) ? a : []).filter((r) => r && r.hash && r.task && (now || Date.now()) - r.at < KEEP_MS);
}
const writePending = (file, list) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(list), { mode: 0o600 }); };

// what the AI sent → { language, code, task } or a refusal. o: { tasks: the run's task ids, langs: runners() }
function parse(a, o) {
  const langs = o.langs || runners(), language = String((a && a.language) || '').toLowerCase().trim();
  if (!Object.prototype.hasOwnProperty.call(langs, language)) throw new Error('`language` is one of: ' + Object.keys(langs).join(', ') + ' (what this computer can run).');
  const code = tidy(a.code);
  if (!code) throw new Error('`code` is empty.');
  if (code.length > CODE_MAX) throw new Error('That script is too long (' + code.length + ' characters; ' + CODE_MAX + ' at most).');
  const tasks = Array.isArray(o.tasks) ? o.tasks.map(String) : [];
  const task = a.taskId ? String(a.taskId) : tasks.length === 1 ? tasks[0] : '';
  if (!task || !tasks.includes(task)) throw new Error('`taskId` is the id of the task this script is for (one of the tasks in this run).');
  return { language, code, task };
}

/* A script he hasn't said yes to: saved as waiting (one per task: a newer one takes the older one's place), with a
   copy he can open in the folder → what the AI is told. Nothing runs. */
function propose(a, o) {
  const p = parse(a, o), now = o.now || Date.now(), d = new Date(now), two = (n) => String(n).padStart(2, '0');
  const name = dayKey(d) + ' ' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds()) + ' ' + p.language + ' ' + hashOf(p.language, p.code).slice(0, 6) +
    '.' + EXT[p.language] + '.txt'; // its own name: two scripts saved in the same second never share a copy
  let file = '';
  try { fs.mkdirSync(path.join(o.root, DIR), { recursive: true }); fs.writeFileSync(path.join(o.root, DIR, name), p.code + '\n'); file = DIR + '/' + name; } catch (e) {}
  const rec = { hash: hashOf(p.language, p.code), language: p.language, code: p.code, task: p.task, at: now, file, why: String(a.why || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
  writePending(o.pendingFile, readPending(o.pendingFile, now).filter((r) => r.task !== p.task).concat(rec));
  return 'Not run: a script waits for his yes, and this one is now saved as waiting. Don\'t call run_code again in this run. Set the task to ' +
    'needs-you and say in your note, in a sentence or two of plain words, what the script will do and to which files. The app shows him ' +
    'the script itself and asks for his yes. After his yes, call run_code with exactly this code (same language, same text): only that runs.';
}
/* The waiting script the ask he answered was about (agent/agent-browser.js approvedScriptFor): the note the app
   wrote for it (askNote) names its copy in his folder. → its hash, or '' when that ask was about something else */
function askedFor(pendingFile, task, askText, now) {
  const s = String(askText || '');
  if (!/script is waiting for your yes/.test(s)) return '';
  const rec = readPending(pendingFile, now).find((r) => r.task === String(task) && (!r.file || s.includes(r.file)));
  return rec ? rec.hash : '';
}
/* in a run his yes started: the waiting script for that task, if this is exactly it, it was waiting before the run
   began (o.before) and it is the one the ask he said yes to showed him (o.asked): never one written since, and
   never one left waiting from an earlier ask when his yes was to something else */
function approved(a, o) {
  let p; try { p = parse(a, o); } catch (e) { return null; }
  if (!Array.isArray(o.tasks) || o.tasks.length !== 1) return null; // a yes is for one task
  if (!(o.before > 0)) return null;
  const rec = readPending(o.pendingFile, o.now).find((r) => r.task === p.task && r.at < o.before && r.hash === o.asked && r.language === p.language && r.hash === hashOf(p.language, p.code)) || null;
  // the copy in his folder is what he was sent to read: if it is gone or says something else now, his yes was not
  // to this script (the folder tools can't touch that folder, but a script or another program could have)
  if (rec && rec.file && o.root) {
    let there = null; try { there = fs.readFileSync(path.join(o.root, rec.file), 'utf8'); } catch (e) {}
    if (there == null || tidy(there) !== rec.code) return null;
  }
  return rec;
}

// the script's own process gets none of the run's own settings (where the apps' tokens are)
function cleanEnv() {
  const env = Object.assign({}, process.env);
  for (const k of Object.keys(env)) if (/^(APPS_|MAIL_|TASKS_)/.test(k)) delete env[k];
  return env;
}
function killTree(p) {
  // with whatever it started: taskkill /T on Windows, its own process group elsewhere (run starts it as the group's leader)
  try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-p.pid, 'SIGKILL'); } catch (e) {}
  try { p.kill(); } catch (e) {}
}
/* Run a script he said yes to, once: it leaves the waiting list first, so a second call needs a new yes.
   → { exitCode, timedOut?, output } */
function run(rec, o) {
  const langs = o.langs || runners(), cmd = langs[rec.language];
  if (!cmd) return Promise.reject(new Error(NAMES[rec.language] + ' isn\'t on this computer any more.'));
  writePending(o.pendingFile, readPending(o.pendingFile, o.now).filter((r) => r.hash !== rec.hash || r.task !== rec.task));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-script-')), script = path.join(tmp, 'script.' + EXT[rec.language]);
  fs.writeFileSync(script, rec.code + '\n');
  return new Promise((resolve) => {
    let out = '', timedOut = false, done = false, p;
    const finish = (exitCode, extra) => {
      if (done) return; done = true; clearTimeout(timer);
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
      const text = (out.length > OUT_MAX ? out.slice(0, OUT_MAX) + '\n[… the rest of what it printed is cut off]' : out).trim();
      resolve({ exitCode, timedOut: timedOut || undefined, output: (text + (extra ? '\n' + extra : '')).trim() || '(it printed nothing)' });
    };
    const timer = setTimeout(() => { timedOut = true; if (p) killTree(p); finish(null, 'Stopped: it ran longer than ' + Math.round((o.runMs || RUN_MS) / 1000) + ' seconds.'); }, o.runMs || RUN_MS);
    try { p = spawn(cmd[0], cmd.slice(1).concat(script), { cwd: o.root, windowsHide: true, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' }); }
    catch (e) { return finish(null, 'It could not start: ' + e.message); }
    const take = (d) => { if (out.length <= OUT_MAX) out += d; };
    p.stdout.on('data', take); p.stderr.on('data', take);
    p.on('error', (e) => finish(null, 'It could not start: ' + e.message));
    p.on('close', (code) => finish(code));
  });
}

// the tool, as the AI sees it; langs: runners()
function tool(langs) {
  const have = Object.keys(langs || runners());
  return { name: 'run_code', cls: 'final', description: 'Run a script you wrote, with his folder as its working folder, for work the other tools can\'t do one file at a time ' +
    '(renaming many files, adding up a CSV, converting a batch). Languages on this computer: ' + have.join(', ') + '. A script never runs in the run that wrote it: ' +
    'the first call saves it and the app shows it to him; after his yes, the same code runs once and you get what it printed (two minutes at most). ' +
    'Keep it to his folder (relative paths), print what you did, and never fetch or send anything over the network.',
  inputSchema: { type: 'object', properties: { language: { type: 'string', enum: have }, code: { type: 'string' },
    taskId: { type: 'string', description: 'The id of the task this is for' }, why: { type: 'string', description: 'One line: what it does' } }, required: ['language', 'code', 'taskId'] } };
}

/* For the app (agent/runner.js): the script proposed for a task since `since` (this run), and the note he reads.
   The note's script lines come from the saved script, never from the AI's own words. */
const waitingFor = (pendingFile, task, since, now) => readPending(pendingFile, now).find((r) => r.task === String(task) && r.at >= (since || 0)) || null;
function askNote(note, rec) {
  // enough of it that what he says yes to is what he saw: a short script whole, a long one up to SHOW_LINES
  const lines = rec.code.split('\n'), first = lines.slice(0, SHOW_LINES).join('\n').slice(0, SHOW_CHARS);
  const more = first !== rec.code;
  return (String(note || '').trim().slice(0, 600) + '\n\nA ' + NAMES[rec.language] + ' script is waiting for your yes (' + lines.length + (lines.length === 1 ? ' line' : ' lines') + ')' +
    (rec.file ? '. The whole script is in your folder: ' + rec.file : '') + '.\n\n' + first + (more ? '\n...' : '') +
    '\n\nA script can change or remove many files at once, and it is not held to the folder. Reply yes to run exactly this script, once.').trim();
}

module.exports = { DIR, CODE_MAX, NAMES, runners, tidy, hashOf, readPending, propose, askedFor, approved, run, tool, waitingFor, askNote };
