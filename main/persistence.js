/* The tasks file: loading it, and saving it, which also wakes everything that follows an edit
   (tray counts, the Agent lanes, "Buy this" emails, calendar sync). On disk the file and its copies are
   encrypted (main/tasks-file.js); here and in the page it is plain text. */
const fs = require('fs');
const path = require('path');
const { learnFrom } = require('../agent/routing');
const { processBuyEmails } = require('./buy-emails');
const { performSync } = require('./gcal-sync');
const tasksFile = require('./tasks-file');
const { parseDoc } = require('../agent/util');

let ctx = null; // { dataFile, refreshTrayStatus, scheduleAgentRun, scheduleLocalRun }
function init(c) { ctx = c; }
const dataFile = () => ctx.dataFile();
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };
/* null = first run (no file yet). Any other read error (antivirus or a backup tool holding the file at login,
   a disk hiccup) is retried; a file that still can't be read, or isn't a tasks document any more, falls back to
   the last good copy (.bak, then the newest daily copy). Only when none of those reads is it thrown: the page
   then shows the problem and refuses to save, instead of starting with an empty list and writing that over the
   real one on the first edit. */
const LOAD_TRIES = 5;
let restoredFrom = null; // the copy the last load fell back to, for the page to say so (tasks:restored)
handle('tasks:load', async () => {
  const file = dataFile();
  restoredFrom = null;
  let problem = null;
  for (let i = 1; ; i++) {
    try {
      const raw = tasksFile.read(file);
      if (taskCount(raw) != null) { noteGood(file); return raw; }
      problem = 'damaged'; break;
    } catch (e) {
      if (e.code === 'ENOENT') { problem = 'missing'; break; }
      // the key is there but would not open (a locked keyring): an older plain copy must not be loaded and saved over it
      if (e.code === 'ELOCKED') throw new Error('could not read ' + path.basename(file) + ' (its key could not be opened; sign in to this computer again, or restart Romulus)');
      if (e.code === 'EDAMAGED') { problem = 'damaged'; break; }
      if (i >= LOAD_TRIES) { problem = e.code || e.message; break; }
      await new Promise((r) => setTimeout(r, 300 * i));
    }
  }
  for (const copy of backupCopies(file)) {
    let raw = null; try { raw = tasksFile.read(copy); } catch (e) { continue; }
    if (taskCount(raw) == null) continue;
    restoredFrom = path.basename(copy);
    console.error(path.basename(file) + ' was ' + problem + '; loaded ' + restoredFrom);
    return raw;
  }
  if (problem === 'missing') return null; // a real first run: no file and no copies
  throw new Error('could not read ' + path.basename(file) + ' (' + problem + ')');
});
handle('tasks:restored', async () => restoredFrom);
// this computer's name, as its claims on Agent tasks carry it ('relay@<host>', agent/task-context.js)
handle('app:host', async () => require('os').hostname());

/* The copies: tasks.json.bak (the file before the last save) and one dated copy a day in backups/, the
   last DAILY_KEEP days of them. A few small files, nothing to set up. */
const DAILY_KEEP = 7;
const backupDir = (file) => path.join(path.dirname(file), 'backups');
// newest first: .bak, then the daily copies by date
function backupCopies(file) {
  let daily = [];
  try { daily = fs.readdirSync(backupDir(file)).filter((n) => /^tasks-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse(); } catch (e) {}
  return [file + '.bak'].concat(daily.map((n) => path.join(backupDir(file), n)));
}
function dailyCopy(file, raw, now = new Date()) {
  const day = require('../agent/util').dayKey(now);
  const dir = backupDir(file), name = 'tasks-' + day + '.json';
  try {
    if (fs.existsSync(path.join(dir, name))) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), tasksFile.seal(raw));
    fs.readdirSync(dir).filter((n) => /^tasks-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse()
      .slice(DAILY_KEEP).forEach((n) => { try { fs.unlinkSync(path.join(dir, n)); } catch (e) {} });
  } catch (e) { console.error('daily copy failed:', e.message); }
}

// the number of tasks in a document's text, or null when it isn't one
function taskCount(raw) {
  try { const d = JSON.parse(raw); return Array.isArray(d.tasks) ? d.tasks.length : null; } catch (e) { return null; }
}
function tombstoneCount(raw) {
  try { const d = JSON.parse(raw); return Array.isArray(d.tombstones) ? d.tombstones.length : 0; } catch (e) { return 0; }
}
// a save that would turn a list of tasks into nothing, with no deletions behind it, is a page that never
// loaded the file (or lost it): keep the file as it is
function wipesTasks(oldRaw, newRaw) {
  const before = taskCount(oldRaw);
  return before > 0 && taskCount(newRaw) === 0 && tombstoneCount(newRaw) === 0;
}
// the text being saved, parsed once and shared with everything the save wakes (agent/util.js parseDoc)
function savedDoc(raw) { try { const d = parseDoc(raw); return d && typeof d === 'object' ? d : null; } catch (e) { return null; } }
/* The file as this app last read or wrote it (size and time). While it still looks like that, it is a tasks
   document and goes to .bak as it is; only a file something else has touched is read and checked first.
   Reading and parsing the whole file on every save was most of what a save cost. */
let good = null;
function noteGood(file) { try { const st = fs.statSync(file); good = { file, size: st.size, at: st.mtimeMs }; } catch (e) { good = null; } }
function stillGood(file) {
  if (!good || good.file !== file) return false;
  try { const st = fs.statSync(file); return st.size === good.size && st.mtimeMs === good.at; } catch (e) { return false; }
}

let syncDebounce = null;
handle('tasks:save', async (_event, raw) => {
  try {
    const file = dataFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const doc = savedDoc(raw);
    const count = doc && Array.isArray(doc.tasks) ? doc.tasks.length : null;
    const empties = count === 0 && !(Array.isArray(doc.tombstones) && doc.tombstones.length);
    // the file as it is now is read only when it has to be: this save has no tasks in it, or something else wrote the file
    let oldGood = stillGood(file);
    if (empties || !oldGood) {
      let oldRaw = null; try { oldRaw = tasksFile.read(file); } catch (e) {}
      if (oldRaw != null && wipesTasks(oldRaw, raw)) { console.error('Refused to save: it would empty ' + path.basename(file)); return false; }
      oldGood = oldRaw != null && taskCount(oldRaw) != null;
    }
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, tasksFile.seal(raw)); // throws while the key is locked: nothing is written
    if (oldGood) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) {} } // the last good copy, like config.json's
    fs.renameSync(tmp, file); // atomic-ish: never leaves a half-written file
    if (count != null) noteGood(file); else good = null;
    if (count > 0) dailyCopy(file, raw);
    ctx.refreshTrayStatus(raw);
    ctx.scheduleAgentRun(raw);
    ctx.scheduleLocalRun(raw);
    learnFrom(raw); // routing learns which lane each type of task goes well on
    processBuyEmails(raw).catch((e) => console.error('buy email error:', e.message));
    clearTimeout(syncDebounce);
    syncDebounce = setTimeout(() => { performSync().catch((e) => console.error('gcal sync failed:', e.message)); }, 3000);
    return true;
  } catch (e) {
    console.error('Failed to save tasks:', e);
    return false;
  }
});


module.exports = { init, handlers, wipesTasks, dailyCopy, LOAD_TRIES, DAILY_KEEP };
