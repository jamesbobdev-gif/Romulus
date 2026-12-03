/* The text inside a Word, PowerPoint, Excel or OpenDocument file: each is a zip of XML, read here with nothing
   but node's own zlib. Shared by agent/file-text.js (a file the local model's browser downloaded) and
   agent/folder-tools.js (a file in the folder he picked for the Agent), which runs as plain node outside the
   app, so this file needs nothing else from it. */
const zlib = require('zlib');

// a zip's files → {name: Buffer}, from its central directory (stored or deflated, as Office writes them)
const INFLATE_MAX = 32 * 1024 * 1024, INFLATE_TOTAL = 96 * 1024 * 1024; // a 10 MB file that inflates to gigabytes stops here
function unzip(buf) {
  const out = {};
  let total = 0;
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  let at = buf.readUInt32LE(end + 16);
  const count = buf.readUInt16LE(end + 10);
  for (let i = 0; i < count && buf.readUInt32LE(at) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.slice(at + 46, at + 46 + nameLen).toString('utf8');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.slice(start, start + size);
    if (method === 0) out[name] = data; else if (method === 8) out[name] = zlib.inflateRawSync(data, { maxOutputLength: INFLATE_MAX });
    if (out[name]) { total += out[name].length; if (total > INFLATE_TOTAL) throw new Error('the file unpacks to more than this reader takes'); }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
const unxml = (x) => String(x).replace(/<\/w:p>|<\/a:p>|<\/text:p>|<\/text:h>|<w:br\/>|<w:tab\/>/g, (m) => /tab/.test(m) ? '\t' : '\n')
  .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
// Word: the body, then its tables come with it; PowerPoint: each slide in order, numbered
function officeText(buf, ext) {
  const files = unzip(buf);
  if (ext === 'docx') return unxml((files['word/document.xml'] || '').toString('utf8'));
  if (ext === 'pptx') {
    const slides = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    return slides.map((n, i) => '--- Slide ' + (i + 1) + ' ---\n' + unxml(files[n].toString('utf8').replace(/<\/a:p>/g, '</a:p>'))).join('\n\n');
  }
  if (ext === 'xlsx') return unxml((files['xl/sharedStrings.xml'] || '').toString('utf8').replace(/<\/si>/g, '</si>\n'));
  return unxml((files['content.xml'] || '').toString('utf8')); // odt, odp
}

module.exports = { unzip, unxml, officeText };
