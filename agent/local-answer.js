/* The mini PC model's answers and memory, kept forgiving and small.
   - readAnswer: its final JSON, even when it's slightly off. Seen in testing: real line breaks inside
     the note string (gemma), and the whole text (an essay) written before an empty-note JSON (Holo4).
   - fitContext: keeps a long task (30-page forms run 60-90 steps) inside the model's context. When
     Ollama's context overflows it silently drops the OLDEST messages, the task itself among them, and
     the model then works on without knowing what it was asked (or its chat template refuses outright).
   No Electron here, so it can be tested on its own. */

// raw control characters inside JSON strings → escapes, so JSON.parse accepts them
function escapeInStrings(s) {
  let out = '', inStr = false, esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      else if (ch === '\n') { out += '\\n'; continue; }
      else if (ch === '\r') continue;
      else if (ch === '\t') { out += '\\t'; continue; }
    } else if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

/* content → the answer object, or null when there's no JSON answer in it */
function readAnswer(content) {
  const text = String(content || '').replace(/```(?:json)?/gi, '');
  const at = text.indexOf('{"status"') >= 0 ? text.indexOf('{"status"') : text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (at < 0 || end <= at) return null;
  const j = text.slice(at, end + 1);
  let a = null;
  try { a = JSON.parse(j); } catch (e) { try { a = JSON.parse(escapeInStrings(j)); } catch (e2) { return null; } }
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  // the real answer written out before the JSON, with the note left empty: use that text as the note
  // (minus a lead-in line like "Based on your notes, here's your essay:")
  const before = text.slice(0, at).trim().replace(/^[^\n]{0,160}:[ \t]*\n+/, '');
  if (!String(a.note || '').trim() && before.split(/\s+/).length >= 25) a.note = before;
  return a;
}

/* Its answer as plain text instead of JSON (Holo4 does this, often with the right answer): the retry is
   forced into this shape with Ollama's `format`, as a bare "reply with only the JSON" made it lose the
   thread ('{"answer":"(c)"}'). */
const ANSWER_SCHEMA = { type: 'object', properties: {
  status: { type: 'string', enum: ['done', 'needs-you'] }, note: { type: 'string' },
  options: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, desc: { type: 'string' }, url: { type: 'string' } } } },
  site_tips: { type: 'array', items: { type: 'object', properties: { site: { type: 'string' }, tip: { type: 'string' } } } },
  pref: { type: ['object', 'null'], properties: { section: { type: 'string' }, text: { type: 'string' } } },
  stuck: { type: ['object', 'null'], properties: { reason: { type: 'string' }, fix: { type: 'string' } } },
  howto: { type: ['string', 'null'] },
  draft: { type: ['object', 'null'], properties: { text: { type: 'string' }, where: { type: 'string' } } },
  notes: { type: ['object', 'null'], properties: { under: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' } } },
  email: { type: ['object', 'null'], properties: { to: { type: 'array', items: { type: 'string' } }, cc: { type: 'array', items: { type: 'string' } }, subject: { type: 'string' }, body: { type: 'string' } } },
}, required: ['status', 'note'] };
const ASK_FOR_JSON = 'Now give that as the JSON answer only: {"status":"done" or "needs-you","note":"<the answer you just wrote, in full>","options":[],"site_tips":[]}';
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
/* the forced retry kept, but its note swapped for the plain-text answer when that said more */
function keepDraft(answer, draft) {
  if (answer && words(draft) >= 8 && words(answer.note) < words(draft) / 2) answer.note = String(draft).trim();
  return answer;
}

/* A note that says nothing about what happened: empty, or only "Done." / "Task completed." / "All finished".
   Holo4 ended a research deliverable with a bare "Done." and he had no way to tell whether it was sent. */
const FILLER = new Set(['done', 'finished', 'complete', 'completed', 'success', 'successful', 'successfully', 'ok', 'okay', 'all', 'task', 'the', 'is', 'its', 'it', 'now', 'this', 'that', 'was', 'has', 'been', 'here', 'yes']);
function bareNote(note) {
  const w = String(note || '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
  return w.length <= 5 && w.every((x) => FILLER.has(x));
}
const ASK_WHAT_DONE = 'Your note doesn\'t say what you ended up doing. Answer again with the JSON, and in the note tell him plainly: ' +
  'what you made or changed, where it is (the page, file or link), whether anything was submitted, posted or sent in this run ' +
  '(only if a page showed it), and what is left for him to do. If you did nothing, say that and why.';
/* What goes in the note when it still won't say: the facts the run itself recorded.
   did = { sites: [hosts it reached], submitted: a final button went through, typed: { where } | null } */
function whatItDid(did) {
  const d = did || {}, sites = (d.sites || []).filter(Boolean).slice(0, 4);
  const parts = [];
  if (sites.length) parts.push('went to ' + sites.join(', '));
  if (d.typed) parts.push('typed text into ' + (d.typed.where ? '“' + String(d.typed.where).slice(0, 80) + '”' : 'a page'));
  parts.push(d.submitted ? 'pressed a final button (Submit, Post or Send)' : 'did not submit, post or send anything');
  const how = !sites.length && !d.typed && !d.submitted ? 'it did not open any page or submit anything' : 'it ' + parts.join(', ');
  return 'It finished without saying what it did. From the run itself: ' + how + '. ' +
    (d.submitted ? 'Check the page to make sure it went through.' : 'So nothing has been turned in from this run. Reply to have it go on, or switch it to Claude.');
}

/* Options written into the note ("1. **Soundcore Space Q45** - $129.99 … https://…") but none in
   `options`: one per link, named by the bold text (or the line) it sits under. Up to 6. */
function optionsFromText(text) {
  const out = [], lines = String(text || '').split('\n');
  let label = '', desc = '';
  for (const line of lines) {
    const url = (line.match(/https:\/\/[^\s)"'<>\]]+/) || [])[0];
    const bold = (line.match(/\*\*([^*]{2,80})\*\*/) || [])[1];
    const rest = line.replace(/https:\/\/\S+/g, '').replace(/\*\*[^*]*\*\*/, '').replace(/^[\s\d.)*•-]+|[\s(:–-]+$/g, '').trim();
    if (bold) { label = bold.trim(); desc = rest.replace(/^[-–:]\s*/, ''); }
    if (!url || out.some((o) => o.url === url.replace(/[.,;]+$/, ''))) continue;
    out.push({ label: (label || rest || url).slice(0, 80), desc: (bold ? rest : label ? desc : '').slice(0, 200), url: url.replace(/[.,;]+$/, '') });
    label = ''; desc = '';
    if (out.length === 6) break;
  }
  return out;
}

/* Was this link on something it actually saw (search results, pages, the browser)? Holo4 suggested
   products with made-up links once it stopped finding them on the page. Exact match (ignoring www. and a
   trailing slash), or its host and its path both seen (pages often link with relative paths). */
function linkSeen(url, seen) {
  let u; try { u = new URL(String(url)); } catch (e) { return false; }
  const host = u.hostname.replace(/^www\./, ''), path = (u.pathname + u.search).replace(/\/$/, '');
  const text = String(seen || '').replace(/https?:\/\/(www\.)?/g, '');
  if (text.includes(host + path)) return true;
  // the browser's page view shortens links to 90 characters (agent/page-reader.js): the start must match
  return path.length >= 8 && text.includes(host) && text.includes(path.slice(0, 60));
}

const size = (m) => String(m.content || '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0) + 20;

/* Shrink the conversation in place so it fits `limit` characters (system prompt and tools included in
   `fixed`). messages[0] = system and messages[1] = the task are always kept. In order: older tool results
   get shortened to 300 characters (the latest `keepFull` stay whole), then to 80, then the oldest steps
   (a call and its results) are dropped, with a line saying how many went. */
function fitContext(messages, { keepFull = 1, limit = 44000, fixed = 0 } = {}) {
  const toolIdx = () => messages.map((m, i) => m.role === 'tool' ? i : -1).filter((i) => i >= 0);
  const total = () => fixed + messages.reduce((n, m) => n + size(m), 0);
  const shorten = (to) => toolIdx().slice(0, -keepFull || undefined).forEach((i) => {
    const c = String(messages[i].content);
    if (c.length > to + 30) messages[i].content = c.slice(0, to) + ' …(older result shortened)';
  });
  shorten(300);
  if (total() <= limit) return 0;
  shorten(80);
  let dropped = 0;
  const tag = /^\((\d+) earlier steps removed[^)]*\)\n/;
  const firstTool = messages.find((m, k) => k >= 2 && m.role === 'tool');
  const before = Number(((firstTool && String(firstTool.content).match(tag)) || [])[1] || 0); // from earlier calls
  // the oldest step after the task: an assistant turn plus the tool results that answer it
  while (total() > limit && messages.length > 4) {
    let i = 2; while (i < messages.length && messages[i].role !== 'assistant') i++;
    let j = i + 1; while (j < messages.length && messages[j].role === 'tool') j++;
    if (i >= messages.length - 2 || j >= messages.length) break; // never the latest step
    messages.splice(i, j - i); dropped++;
  }
  if (dropped) {
    const note = messages.find((m, k) => k >= 2 && m.role === 'tool');
    if (note) note.content = '(' + (dropped + before) + ' earlier steps removed to save memory; the page below shows where you are)\n' + String(note.content).replace(tag, '');
  }
  return dropped;
}

/* Tool calls written as text. Holo4 sometimes writes its call in the content instead of the tool-call slot,
   in Qwen's XML form (<tool_call><function=search_my_data><parameter=query>…</parameter></function></tool_call>)
   or as JSON inside <tool_call> tags. Read as the answer, that came out as a card reading "<tool_call>…".
   → {calls: [{function: {name, arguments}}], text: the content without them}; only tools it was offered */
function textToolCalls(content, names) {
  const known = new Set(names || []), calls = [];
  let text = String(content || '');
  const blocks = text.match(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g) || [];
  for (const b of blocks) {
    const inner = b.replace(/^<tool_call>/, '').replace(/<\/tool_call>$/, '').trim();
    let call = null;
    const fn = inner.match(/<function=([\w.-]+)>([\s\S]*?)(<\/function>|$)/);
    if (fn) {
      const args = {};
      for (const m of fn[2].matchAll(/<parameter=([\w.-]+)>([\s\S]*?)(?:<\/parameter>|(?=<parameter=)|$)/g)) {
        const v = m[2].trim();
        let val = v; if (/^[[{]/.test(v)) { try { val = JSON.parse(v); } catch (e) {} } // a list or object as JSON
        args[m[1]] = val;
      }
      call = { name: fn[1], arguments: args };
    } else {
      try { const j = JSON.parse(escapeInStrings(inner)); if (j && j.name) call = { name: j.name, arguments: j.arguments || j.parameters || {} }; } catch (e) {}
    }
    if (call && known.has(call.name)) { calls.push({ function: call }); text = text.replace(b, ''); }
  }
  return { calls, text: text.trim() };
}

module.exports = { readAnswer, textToolCalls, fitContext, escapeInStrings, ANSWER_SCHEMA, ASK_FOR_JSON, keepDraft, linkSeen, optionsFromText, bareNote, ASK_WHAT_DONE, whatItDid };
