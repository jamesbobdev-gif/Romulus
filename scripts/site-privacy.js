/* Makes the website's Privacy page (site/privacy/index.html) from PRIVACY.md, so the policy has one source.
   `node scripts/site-privacy.js` after PRIVACY.md changes; commit the page with it. The markdown it reads is
   only what PRIVACY.md uses: headings, paragraphs, lists (one level of nesting), one kind of table, bold,
   italic, code and links. sitePage() is the frame the Terms page (site/terms/index.html) was written in too. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SITE = 'https://getromulus.app/';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// bold, italic, code and links inside one block of text
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*]+)\*/g, '<i>$1</i>');
}
// → { title, updated, html }: the first heading and the "Last updated" line come out; the rest is the body
function mdToHtml(md) {
  const lines = String(md).replace(/\r/g, '').split('\n');
  const out = [];
  let title = '', updated = '', para = [], list = null; // list: [{ text, kids: [text] }]
  const endPara = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
  const endList = () => {
    if (!list) return;
    out.push('<ul>' + list.map((li) => '<li>' + inline(li.text) + (li.kids.length ? '<ul>' + li.kids.map((k) => '<li>' + inline(k) + '</li>').join('') + '</ul>' : '') + '</li>').join('\n') + '</ul>');
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (!l.trim()) { endPara(); endList(); continue; }
    if ((m = /^(#{1,3}) (.+)$/.exec(l))) {
      endPara(); endList();
      if (m[1].length === 1) title = m[2]; else out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>');
      continue;
    }
    if (/^\|/.test(l)) {
      endPara(); endList();
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i].replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i++; }
      i--;
      const body = rows.filter((r) => !r.every((c) => /^-+$/.test(c)));
      out.push('<div class="table"><table><thead><tr>' + body[0].map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>\n' +
        body.slice(1).map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('\n') + '\n</tbody></table></div>');
      continue;
    }
    if ((m = /^- (.+)$/.exec(l))) { endPara(); (list = list || []).push({ text: m[1], kids: [] }); continue; }
    if (list && (m = /^ {2,}- (.+)$/.exec(l))) { list[list.length - 1].kids.push(m[1]); continue; }
    if (list && /^ {2,}\S/.test(l)) { // a list line carried on
      const li = list[list.length - 1];
      if (li.kids.length) li.kids[li.kids.length - 1] += ' ' + l.trim(); else li.text += ' ' + l.trim();
      continue;
    }
    endList();
    if (!updated && (m = /^Last updated: (.+)$/.exec(l.trim()))) { updated = m[1]; continue; }
    para.push(l.trim());
  }
  endPara(); endList();
  return { title, updated, html: out.join('\n') };
}

// one of the site's plain reading pages: o = { slug, title, description, h1, updated, body }
function sitePage(o) {
  const url = SITE + o.slug + '/';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="Romulus">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}img/card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE}img/card.png">
<link rel="icon" href="../img/icon.png">
<link rel="stylesheet" href="../fonts/fonts.css">
<link rel="stylesheet" href="../styles.css">
</head>
<body>

<header class="bar">
  <a class="brand" href="../"><img src="../img/icon.png" alt="" width="28" height="28">Romulus</a>
  <nav class="nav">
    <a href="../#download">Download</a>
    <a href="../#faq">Questions</a>
    <a href="https://github.com/jamesbobdev-gif/Romulus">GitHub</a>
  </nav>
</header>

<main>
<section class="hero wrap">
  <div class="eyebrow"><span class="mono">Last updated ${esc(o.updated)}</span></div>
  <h1>${esc(o.h1)}</h1>
</section>

<section class="wrap prose">
${o.body}
</section>
</main>

<footer>
  <span>Romulus · MIT · <a href="https://github.com/jamesbobdev-gif/Romulus">Source</a> · <a href="https://github.com/jamesbobdev-gif/romulus-releases/releases">All releases</a></span>
  <span><a href="../privacy/">Privacy</a> · <a href="../terms/">Terms</a> · <a href="../terms/#contact">Contact</a></span>
</footer>
</body>
</html>
`;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { mdToHtml, sitePage, inline };

if (require.main === module) {
  const doc = mdToHtml(fs.readFileSync(path.join(ROOT, 'PRIVACY.md'), 'utf8'));
  const page = sitePage({
    slug: 'privacy', title: 'Privacy policy: Romulus', h1: 'Privacy policy', updated: doc.updated,
    description: 'What Romulus keeps on your device, what leaves it and where it goes. No accounts, no analytics, no telemetry and no ads; synced lists are end-to-end encrypted.',
    body: doc.html
  });
  const out = path.join(ROOT, 'site', 'privacy', 'index.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page);
  console.log('site/privacy/index.html from PRIVACY.md (' + doc.updated + ')');
}
