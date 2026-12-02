/* The text of a file the local model's browser downloaded (an assignment sheet, a rubric, the slides off
   Blackboard or D2L): course sites keep the real instructions in attachments the page itself doesn't show.
   Word, PowerPoint and OpenDocument files are zips of XML, read here; a PDF goes through pdftotext (poppler,
   on Ubuntu by default); plain text, CSV, Markdown and HTML are read as they are. Read only, from Downloads only.
   No Electron here, so it can be tested on its own. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { listDownloads } = require('./worker-files');

const MAX_CHARS = 12000;
const downloadsDir = () => require('./worker-files').downloadsDir(); // the browser's own folder, not the user's Downloads

// Word, PowerPoint, Excel and OpenDocument files are read in agent/office-text.js
const { unzip, unxml, officeText } = require('./office-text');
const pdfText = (file) => new Promise((resolve, reject) => {
  execFile('pdftotext', ['-layout', '-q', file, '-'], { timeout: 30000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (e, out) => {
    if (e) reject(new Error(e.code === 'ENOENT' ? 'pdftotext isn’t installed on this computer (sudo apt install poppler-utils)' : 'couldn’t read the PDF')); else resolve(out);
  });
});

/* name: a file in Downloads (as listed), or '' for the newest. → the text the model reads, or why not.
   dir and list are for tests. */
async function readDownloaded(name, { dir = downloadsDir() } = {}) {
  const files = listDownloads(dir);
  if (!files.length) return 'Nothing in Downloads yet. Click the attachment on the course page to download it, then call read_file.';
  const want = String(name || '').trim().toLowerCase();
  const f = want ? files.find((x) => x.name.toLowerCase() === want) || files.find((x) => x.name.toLowerCase().includes(want)) : files[0];
  if (!f) return 'No file called "' + name + '". Downloads has: ' + files.slice(0, 12).map((x) => x.name).join(', ');
  const file = path.join(dir, f.name), ext = (f.name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
  let text;
  try {
    const e = ext.toLowerCase();
    if (e === 'pdf') text = await pdfText(file);
    else if (['docx', 'pptx', 'xlsx', 'odt', 'odp'].includes(e)) text = officeText(fs.readFileSync(file), e);
    else if (['txt', 'md', 'csv', 'rtf', 'json'].includes(e)) text = fs.readFileSync(file, 'utf8');
    else if (['html', 'htm'].includes(e)) text = require('./local-tools').htmlText(fs.readFileSync(file, 'utf8'));
    else return f.name + ' is a .' + (e || '?') + ' file: it can’t be read as text. Say so in the brief.';
  } catch (err) { return 'Couldn’t read ' + f.name + ': ' + err.message; }
  text = String(text || '').trim();
  if (!text) return f.name + ' has no text in it (a scanned page or a picture): say so in the brief instead of guessing what it says.';
  return 'File: ' + f.name + '\n' + (text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n…(the rest is cut off)' : text);
}

const READ_FILE_TOOL = { type: 'function', function: { name: 'read_file', description: 'Read a file the browser downloaded (an assignment sheet, a rubric, slides: PDF, Word, PowerPoint, text). Click the attachment on the page first to download it. name = the file name, or empty for the newest download.', parameters: { type: 'object', properties: { name: { type: 'string' } } } } };

module.exports = { readDownloaded, unzip, officeText, unxml, READ_FILE_TOOL };
