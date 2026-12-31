// The folder he picked for the Agent: what its tools do, what stays closed, and how it rides in as an app.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const folder = require('../agent/folder-tools');
const catalog = require('../agent/apps-catalog');
const mcp = require('../agent/apps-mcp');
const { makeDocx } = require('../agent/docx-writer');
const { appsLine, appsShown } = require('../renderer/js/apps');

// a folder with a few files, and one file beside it that must never be reached
function setUp() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-tools-'));
  const root = path.join(base, 'School');
  fs.mkdirSync(path.join(root, 'essays'), { recursive: true });
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(base, 'outside.txt'), 'not yours');
  fs.writeFileSync(path.join(root, 'notes.txt'), 'Chapter 4 is on the exam.');
  fs.writeFileSync(path.join(root, 'essays', 'draft.md'), '# Draft\nThe river is wide.');
  fs.writeFileSync(path.join(root, '.env'), 'KEY=1');
  fs.writeFileSync(path.join(root, '.git', 'config'), 'x');
  fs.writeFileSync(path.join(root, 'server.pem'), 'x');
  fs.writeFileSync(path.join(root, 'photo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]));
  return { base, root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const call = (root, name, a) => folder.call(root, name, a);

test('nothing outside the folder can be named', () => {
  const { base, root, done } = setUp();
  try {
    for (const p of ['../outside.txt', 'essays/../../outside.txt', path.join(base, 'outside.txt'), '/etc/passwd', 'C:\\Windows\\win.ini', '~/x.txt', '..\\outside.txt'])
      assert.throws(() => call(root, 'read_file', { path: p }), /outside|full address|leads out/, p);
    // hidden and key files stay private, to read, list and find alike
    assert.throws(() => call(root, 'read_file', { path: '.env' }), /closed/);
    assert.throws(() => call(root, 'read_file', { path: '.git/config' }), /closed/);
    assert.throws(() => call(root, 'read_file', { path: 'server.pem' }), /closed/);
    const names = call(root, 'list_files', { deep: true }).items.map((x) => x.path);
    assert.deepStrictEqual(names, ['essays/', 'notes.txt', 'photo.png', 'essays/draft.md']);
    assert.deepStrictEqual(call(root, 'find_files', { text: 'env' }).found, []);
    // names Windows would turn into something else
    for (const p of ['con.txt', 'notes.txt:hidden', 'trail./x.txt', 'x?.txt']) assert.throws(() => call(root, 'write_file', { path: p, text: 'x' }), /isn't a name/, p);
    assert.strictEqual(fs.readFileSync(path.join(base, 'outside.txt'), 'utf8'), 'not yours');
  } finally { done(); }
});

test('a link that leads out of the folder is closed', (t) => {
  const { base, root, done } = setUp();
  try {
    const away = path.join(base, 'away'); fs.mkdirSync(away); fs.writeFileSync(path.join(away, 'secret.txt'), 'x');
    try { fs.symlinkSync(away, path.join(root, 'link'), 'junction'); } catch (e) { return t.skip('links can\'t be made here'); }
    assert.throws(() => call(root, 'read_file', { path: 'link/secret.txt' }), /link to somewhere else/);
    assert.throws(() => call(root, 'write_file', { path: 'link/new.txt', text: 'x' }), /link to somewhere else/);
    assert.ok(!call(root, 'list_files', { deep: true }).items.some((x) => /link|secret/.test(x.path)));
    assert.ok(!fs.existsSync(path.join(away, 'new.txt')));
  } finally { done(); }
});

test('reading: text, long files in parts, Word files, and what can\'t be read', () => {
  const { root, done } = setUp();
  try {
    assert.strictEqual(call(root, 'read_file', { path: 'notes.txt' }).text, 'Chapter 4 is on the exam.');
    assert.strictEqual(call(root, 'read_file', { path: 'essays\\draft.md' }).path, 'essays/draft.md');
    fs.writeFileSync(path.join(root, 'long.txt'), 'a'.repeat(folder.READ_MAX) + 'tail');
    const first = call(root, 'read_file', { path: 'long.txt' });
    assert.strictEqual(first.text.length, folder.READ_MAX);
    assert.match(first.more, new RegExp('from: ' + folder.READ_MAX));
    assert.strictEqual(call(root, 'read_file', { path: 'long.txt', from: folder.READ_MAX }).text, 'tail');
    fs.writeFileSync(path.join(root, 'letter.docx'), makeDocx('Dear Sam\n\nThe form is due Friday.'));
    assert.match(call(root, 'read_file', { path: 'letter.docx' }).text, /The form is due Friday/);
    assert.throws(() => call(root, 'read_file', { path: 'photo.png' }), /isn't text/);
    assert.throws(() => call(root, 'read_file', { path: 'essays' }), /is a folder/);
    assert.throws(() => call(root, 'read_file', { path: 'nope.txt' }), /There is no/);
    // finding: by name, and inside what files say
    assert.deepStrictEqual(call(root, 'find_files', { text: 'draft' }).found.map((x) => x.path), ['essays/draft.md']);
    const inside = call(root, 'find_files', { text: 'river', inside: true }).found;
    assert.strictEqual(inside[0].path, 'essays/draft.md');
    assert.match(inside[0].line, /river is wide/);
  } finally { done(); }
});

test('changes never overwrite, and new files are documents', () => {
  const { root, done } = setUp();
  try {
    assert.deepStrictEqual(call(root, 'write_file', { path: 'plans/week.md', text: 'Mon: read' }), { written: 'plans/week.md', size: 9 });
    assert.throws(() => call(root, 'write_file', { path: 'notes.txt', text: 'gone' }), /already there/);
    assert.strictEqual(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8'), 'Chapter 4 is on the exam.');
    for (const p of ['run.bat', 'x.ps1', 'a.exe', 'script.js', 'noending']) assert.throws(() => call(root, 'write_file', { path: p, text: 'x' }), /is a document/, p);
    call(root, 'copy_file', { from: 'notes.txt', to: 'essays/notes copy.txt' });
    assert.throws(() => call(root, 'copy_file', { from: 'notes.txt', to: 'essays/draft.md' }), /already there/);
    call(root, 'move_file', { from: 'photo.png', to: 'pictures/photo.png' });
    assert.ok(fs.existsSync(path.join(root, 'pictures', 'photo.png')) && !fs.existsSync(path.join(root, 'photo.png')));
    assert.throws(() => call(root, 'move_file', { from: 'notes.txt', to: 'essays/draft.md' }), /never overwrites/);
    assert.throws(() => call(root, 'move_file', { from: 'essays', to: 'essays/inner/essays' }), /into itself/);
    assert.throws(() => call(root, 'move_file', { from: 'notes.txt', to: '../notes.txt' }), /leads out/);
    assert.deepStrictEqual(call(root, 'make_folder', { path: 'archive/2025' }), { made: 'archive/2025/', wasThere: undefined });
  } finally { done(); }
});

test('replacing and removing keep the old file in Removed by Romulus', () => {
  const { root, done } = setUp();
  try {
    const r = call(root, 'replace_file', { path: 'notes.txt', text: 'Chapter 5 too.' });
    assert.strictEqual(fs.readFileSync(path.join(root, 'notes.txt'), 'utf8'), 'Chapter 5 too.');
    assert.match(r.oldCopyKeptAt, /^Removed by Romulus\/\d{4}-\d\d-\d\d\/notes\.txt$/);
    assert.strictEqual(fs.readFileSync(path.join(root, r.oldCopyKeptAt), 'utf8'), 'Chapter 4 is on the exam.');
    // the same name removed the same day: both copies are kept
    const gone = call(root, 'remove_file', { path: 'notes.txt' });
    assert.match(gone.keptAt, /notes \(2\)\.txt$/);
    assert.ok(!fs.existsSync(path.join(root, 'notes.txt')));
    assert.strictEqual(fs.readFileSync(path.join(root, gone.keptAt), 'utf8'), 'Chapter 5 too.');
    // a whole folder goes the same way, and can be taken back with a move
    const dir = call(root, 'remove_file', { path: 'essays' });
    assert.ok(fs.existsSync(path.join(root, dir.keptAt, 'draft.md')));
    call(root, 'move_file', { from: dir.keptAt, to: 'essays' });
    assert.ok(fs.existsSync(path.join(root, 'essays', 'draft.md')));
    // nothing new goes into the kept folder, and it can't be removed itself
    assert.throws(() => call(root, 'write_file', { path: folder.BIN + '/x.txt', text: 'x' }), /nothing new goes in/);
    assert.throws(() => call(root, 'remove_file', { path: folder.BIN }), /nothing new goes in/);
    assert.throws(() => call(root, 'remove_file', { path: '' }), /file or folder to remove/);
  } finally { done(); }
});

test('which folders may be picked', () => {
  const { base, root, done } = setUp();
  try {
    const ok = (dir, o) => folder.folderProblem(dir, o);
    assert.strictEqual(ok(root, { home: base, closed: [path.join(base, 'AppData')] }), '');
    assert.match(ok(path.parse(root).root, {}), /whole drive/);
    assert.match(ok(base, { home: base }), /whole home folder/);
    assert.match(ok(base, { home: root }), /whole home folder/); // a folder that holds his home folder
    assert.match(ok(path.join(root, '.git'), {}), /hidden/);
    assert.match(ok(path.join(root, 'essays'), { closed: [root] }), /programs or app settings/); // inside a closed place
    assert.match(ok(root, { closed: [path.join(root, 'essays')] }), /programs or app settings/); // or holding one
    assert.match(ok(path.join(root, 'notes.txt'), {}), /is a file/);
    assert.match(ok(path.join(root, 'nope'), {}), /could not be opened/);
  } finally { done(); }
});

test('a task gets the folder when it names it', () => {
  const have = { folder: { dir: path.join('C:', 'Users', 'Sam', 'Documents', 'School') }, notion: {} };
  const wants = (title) => catalog.wanted({ title }, have);
  assert.deepStrictEqual(wants('Sort my folder by class'), ['folder']);
  assert.deepStrictEqual(wants('rename the essays in the School folder'), ['folder']);
  assert.deepStrictEqual(wants('#folder tidy up'), ['folder']);
  assert.deepStrictEqual(wants('organize my files'), ['folder']);
  assert.deepStrictEqual(wants('copy my folder notes into Notion').sort(), ['folder', 'notion']);
  // everyday tasks keep the web
  for (const t of ['study for school', 'buy a folder at the store', 'preschool folders for Friday', 'file my taxes'])
    assert.deepStrictEqual(wants(t), [], t);
  assert.deepStrictEqual(catalog.wanted({ title: 'Sort my folder' }, { notion: {} }), []); // none picked
  assert.strictEqual(catalog.byId('folder'), catalog.FOLDER);
});

test('as an app: reading goes through, changes and final steps wait as he set them', async () => {
  const { base, root, done } = setUp();
  const file = path.join(base, 'apps.json');
  const write = (changes) => fs.writeFileSync(file, JSON.stringify([{ id: 'folder', name: 'Folder on this computer ("School")', dir: root, changes, final: false }]));
  process.env.APPS_FILE = file; delete process.env.APPS_FINAL; mcp.state.clear();
  try {
    write(false);
    const tools = await mcp.listTools();
    assert.deepStrictEqual(tools.map((t) => t.name), ['list_apps'].concat(folder.TOOLS.map((t) => 'folder__' + t.name)));
    assert.match(tools.find((t) => t.name === 'folder__remove_file').description, /Waits for his yes/);
    assert.match((await mcp.call('folder__read_file', { path: 'notes.txt' })).content[0].text, /Chapter 4/);
    await assert.rejects(mcp.call('folder__write_file', { path: 'a.txt', text: 'x' }), /waits for his yes/);
    await assert.rejects(mcp.call('folder__read_file', { path: '../outside.txt' }), /leads out/);
    // he let the Agent make changes there: a new file goes through, removing still waits
    write(true); await mcp.listTools();
    await mcp.call('folder__write_file', { path: 'a.txt', text: 'x' });
    await assert.rejects(mcp.call('folder__remove_file', { path: 'a.txt' }), /waits for his yes/);
    await assert.rejects(mcp.call('folder__replace_file', { path: 'a.txt', text: 'y' }), /waits for his yes/);
    assert.strictEqual(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'x');
    // a run his yes started
    process.env.APPS_FINAL = '1'; await mcp.listTools();
    assert.match((await mcp.call('folder__remove_file', { path: 'a.txt' })).content[0].text, /Removed by Romulus/);
    // the folder is gone: the run hears so, and gets no tools
    fs.rmSync(root, { recursive: true, force: true }); mcp.state.clear();
    assert.deepStrictEqual((await mcp.listTools()).map((t) => t.name), ['list_apps']);
    assert.match((await mcp.call('list_apps')).content[0].text, /folder is gone/);
  } finally { delete process.env.APPS_FILE; delete process.env.APPS_FINAL; mcp.state.clear(); done(); }
});

test('the Settings row says what the Agent may do in the folder', () => {
  const row = { id: 'folder', name: 'Folder on this computer', group: 'Notes and files', about: 'One folder you pick', local: true };
  assert.strictEqual(appsLine(row), 'One folder you pick');
  assert.match(appsLine(Object.assign({}, row, { connected: true, dir: 'D:\\School' })), /Using D:\\School\..*any change waits for your yes/);
  assert.match(appsLine(Object.assign({}, row, { connected: true, changes: true })), /make, copy and move.*removing a file waits for your yes/);
  assert.deepStrictEqual(appsShown([row], 'folder').map((r) => r.head || r.id), ['Notes and files', 'folder']);
});

test('a short name or other capitals lead to the same closed file, and a move can\'t change a file\'s kind', () => {
  const { root, done } = setUp();
  try {
    // Windows answers to GIT~1 for .git and ENV~1 for .env where short names are on; elsewhere the name just isn't there
    for (const p of ['GIT~1/config', 'ENV~1', 'git~1/config', 'SERVER~1.PEM']) assert.throws(() => call(root, 'read_file', { path: p }), /closed|There is no/, p);
    fs.mkdirSync(path.join(root, '.git', 'hooks'), { recursive: true });
    // only where the short name is there: anywhere else GIT~1 is an ordinary new folder, and writing into it is allowed
    if (fs.existsSync(path.join(root, 'GIT~1'))) assert.throws(() => call(root, 'write_file', { path: 'GIT~1/hooks/x.txt', text: 'x' }), /closed/);
    assert.throws(() => call(root, 'move_file', { from: 'notes.txt', to: 'GIT~1/hooks/pre-commit' }), /closed|keeps its kind/);
    assert.ok(!fs.existsSync(path.join(root, '.git', 'hooks', 'pre-commit')));
    // a file keeps its kind
    assert.throws(() => call(root, 'move_file', { from: 'notes.txt', to: 'run.bat' }), /keeps its kind/);
    assert.throws(() => call(root, 'move_file', { from: 'notes.txt', to: 'hooks/pre-commit' }), /keeps its kind/);
    assert.throws(() => call(root, 'copy_file', { from: 'notes.txt', to: 'notes.ps1' }), /keeps its kind/);
    assert.deepStrictEqual(call(root, 'copy_file', { from: 'photo.png', to: 'pics/photo.png' }), { copied: 'photo.png', to: 'pics/photo.png' });
    assert.strictEqual(call(root, 'move_file', { from: 'notes.txt', to: 'notes.md' }).to, 'notes.md');
    // the removed-files folder, whatever capitals it is asked for in
    call(root, 'remove_file', { path: 'notes.md' });
    if (fs.existsSync(path.join(root, 'REMOVED BY ROMULUS'))) assert.throws(() => call(root, 'write_file', { path: 'REMOVED BY ROMULUS/new.txt', text: 'x' }), /removed files are kept/);
  } finally { done(); }
});

test('a refusal from the computer itself comes back in plain words, without where his folder is', () => {
  const { base, root, done } = setUp();
  try {
    for (const [name, a] of [['write_file', { path: 'notes.txt/b.txt', text: 'y' }], ['make_folder', { path: 'notes.txt/sub' }], ['move_file', { from: 'essays/draft.md', to: 'notes.txt/c.md' }]]) {
      let said = ''; try { call(root, name, a); } catch (e) { said = e.message; }
      assert.match(said, /^Part of that path is a file, not a folder\.$/, name);
      assert.ok(!said.includes(base), name);
    }
  } finally { done(); }
});
