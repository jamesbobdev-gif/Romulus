/* What the agent browser's launcher knows about the page: which refs a snapshot listed, and what each one is called.
   The yes guards in browser-proxy.js go by these names, so two things have to hold. An action may only name an element
   by a ref from a snapshot the launcher has read (Playwright also takes CSS selectors, which say nothing about what is
   pressed), and a name has to come from the page's own outline, never from text a page put in some other answer.
   agent/agent-browser.js copies this file next to browser-proxy.js. */

const PRESSED = new Set(['button', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'tab', 'option', 'checkbox', 'radio', 'switch', 'treeitem']);
const FILLED = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox', 'listbox', 'slider']);
const NEAR = 8, FAR = 40; // lines read inside a nameless box, and inside one the page marks as clickable
/* After these the page may be another one, and every page counts its refs from the start: e5 can be something else. Typing without
   Enter and filling a form are not here: Playwright (0.0.83) lists no new refs for those two, and an old ref names nothing on a new page. */
const MOVES = new Set(['browser_navigate', 'browser_navigate_back', 'browser_click', 'browser_select_option', 'browser_hover', 'browser_drag',
  'browser_handle_dialog', 'browser_file_upload', 'browser_wait_for']);
const moves = (name, a) => MOVES.has(name) || (name === 'browser_tabs' && a.action !== 'list') || (name === 'browser_type' && !!(a.submit || a.slowly))
  || (name === 'browser_press_key' && ([...String(a.key || '')].length !== 1 || /\s/.test(a.key)));
const bare = (url) => String(url).replace(/#.*$/, '');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function unquote(s) {
  if (!/^".*"$/.test(s)) return s;
  try { return JSON.parse(s.replace(/\\(\\|x([0-9a-f]{2}))/gi, (all, _, hex) => (hex ? '\\u00' + hex : all))); } catch (e) { return s.slice(1, -1); } // not quite JSON: its raw words still count
}
// one line of a snapshot → { indent, role, name, ref, pointer, value, open }, or null
function readLine(line) {
  const at = /^(\s*)- (.*)$/.exec(line);
  if (!at) return null;
  let rest = at[2];
  const quoted = /^'((?:[^']|'')*)'(?=:|$)/.exec(rest); // a name with a colon in it: - 'button "Submit: final" [ref=e9]'
  let key = null;
  if (quoted) { key = quoted[1].replace(/''/g, "'"); rest = rest.slice(quoted[0].length); }
  const m = /^(\/?[\w-]+)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)/.exec(key == null ? rest : key);
  if (!m) return null;
  const tail = key == null ? rest.slice(m[0].length) : rest;
  const value = /^: (.+)$/.exec(tail), old = /^ (".*")$/.exec(tail);
  return { indent: at[1].length, role: m[1], name: m[2] ? unquote(m[2]).trim() : '', ref: (/ \[ref=(\w+)\]/.exec(m[3]) || [])[1] || null,
    pointer: / \[cursor=pointer\]/.test(m[3]), value: value ? unquote(value[1]).trim() : old ? unquote(old[1]).trim() : '', open: tail === ':' };
}
// the words a node may be known by, the likeliest first
function wordsOf(nodes, i) {
  const n = nodes[i], out = [n.name], filled = FILLED.has(n.role);
  if (!filled) out.push(n.value); // a field's value is what was typed into it, not its name
  const reach = PRESSED.has(n.role) || n.pointer ? FAR : NEAR;
  for (let j = i + 1; j < nodes.length && j <= i + reach && nodes[j].indent > n.indent; j++) {
    const c = nodes[j];
    if (c.role === '/placeholder') { if (nodes[j].indent === n.indent + 2) out.push(c.value); continue; }
    if (filled || c.role[0] === '/' || c.role === 'option' || FILLED.has(c.role)) continue;
    if (PRESSED.has(c.role) && (n.name || j > i + NEAR)) continue; // a button inside a named row is its own thing
    out.push(c.name, c.value);
  }
  const words = out.filter(Boolean);
  // "Total $5Place order": the page's text runs together where its boxes meet
  return [...words, words.join(' ')].flatMap((w) => { const apart = w.replace(/([a-z0-9.,!)])([A-Z])/g, '$1 $2'); return apart === w ? [w] : [w, apart]; });
}

/* risk(words, role) → how much it matters if this is pressed (0 = not at all): of the words a thing is known by, the
   ones that matter most become its name, so an icon in front of "Place order" can't hide it. */
function createPageRefs(risk) {
  const labels = {}; // ref → role and name
  const urls = {}; // ref → where it leads, for a link and what is inside it
  let seenAt = ''; // the address of the page the names are from
  const asked = new Map(); // answers on their way: request id → what was asked, and on which page
  let page = 0;
  const empty = () => { for (const o of [labels, urls]) for (const k of Object.keys(o)) delete o[k]; };
  const forget = () => { page++; seenAt = ''; empty(); };
  const riskOf = (label) => { const at = label.indexOf(' '); return at < 0 ? 0 : risk(label.slice(at + 1), label.slice(0, at)); };

  // part: only some of the page (a search in it, one branch), where a name may be cut off
  function learn(text, part) {
    const nodes = String(text || '').split('\n').map((l) => readLine(l.replace(/\r$/, '')) || (/^\s*\.\.\.$/.test(l) || !l.trim() ? null : { indent: -1, role: '' })).filter(Boolean);
    const above = []; // the things this line is inside of
    nodes.forEach((n, i) => {
      while (above.length && above[above.length - 1].indent >= n.indent) above.pop();
      if (n.indent < 0) return;
      const words = n.role === 'text' ? [] : wordsOf(nodes, i);
      const best = words.reduce((a, w) => (risk(w, n.role) > risk(a, n.role) ? w : a), words[0] || '');
      let label = (n.role + ' ' + best).trim();
      const own = PRESSED.has(n.role) || FILLED.has(n.role);
      // a picture or a word inside a button presses the button
      if (!own) for (const a of above) if (a.presses && riskOf(a.label) > riskOf(label)) label = a.label;
      const inside = nodes[i + 1] && nodes[i + 1].indent > n.indent ? nodes[i + 1] : null;
      const to = inside && inside.role === '/url' ? inside.value : own ? '' : (above.filter((x) => x.to).pop() || {}).to || '';
      if (n.ref && to) urls[n.ref] = to; else if (n.ref && !part) delete urls[n.ref];
      if (n.ref) {
        const cutOff = part && !best && n.role !== 'text' && !FILLED.has(n.role);
        const kept = part && has(labels, n.ref) && riskOf(labels[n.ref]) > riskOf(label);
        if (!kept && !(cutOff && !has(labels, n.ref))) labels[n.ref] = label;
      }
      above.push({ indent: n.indent, label, to, presses: PRESSED.has(n.role) || n.pointer });
    });
  }

  // a call on its way to Playwright
  function sent(msg) {
    const name = msg && msg.params && msg.params.name, a = (msg && msg.params && msg.params.arguments) || {};
    if (moves(name, a)) forget();
    if ((name === 'browser_snapshot' || name === 'browser_find') && msg.id != null) asked.set(msg.id, { name, a, page });
  }
  // its answer. Only a snapshot and a search in it are read: a console message or a dialog can hold any text a page likes
  function answered(m) {
    if (!m || m.id == null || !asked.has(m.id)) return;
    const { name, a, page: then } = asked.get(m.id); asked.delete(m.id);
    if (then !== page || !m.result || m.result.isError || !Array.isArray(m.result.content)) return;
    let text = m.result.content.map((c) => c.text || '').join('\n');
    if (/^### Modal state/m.test(text)) return;
    if (name === 'browser_find') {
      if (/\n|\[ref=/.test(String(a.text || '') + String(a.regex || ''))) return; // the answer repeats what was searched for
      return learn(text.replace(/^[\s\S]*?:\n\n/, ''), true);
    }
    const at = text.search(/^### Snapshot$/m), from = (/^- Page URL: (\S+)/m.exec(at >= 0 ? text.slice(0, at) : '') || [])[1] || '';
    if (at >= 0) text = text.slice(at);
    const part = !!a.target || a.depth != null;
    if (!part && /\[ref=/.test(text)) { empty(); seenAt = from; } else if (!seenAt) seenAt = from;
    learn(text, part);
  }

  const given = (v) => v != null && String(v) !== '';
  // → a reason to refuse this call, or null: every element it names has to be one the launcher has seen, on the page the tab is on now (here)
  function refusal(msg, here) {
    if (!msg || !msg.params) return null;
    const name = String(msg.params.name), a = msg.params.arguments || {};
    const named = [[a.target, a.ref], [a.startTarget, a.startRef], [a.endTarget, a.endRef]];
    if (name === 'browser_fill_form') for (const f of Array.isArray(a.fields) ? a.fields : []) if (f) named.push([f.target, f.ref]);
    for (const [target, ref] of named) {
      if (given(target) && given(ref) && target !== ref) return 'Two different elements are named here (' + String(target).slice(0, 40) + ' and ' + String(ref).slice(0, 40) + '). Pass one: the ref from the snapshot, as target.';
      const t = given(target) ? target : ref;
      if (given(t) && here && seenAt && bare(here) !== bare(seenAt)) return 'The page changed since the last snapshot (it is now ' + String(here).slice(0, 80) + '). Take a browser_snapshot and use a ref from it.';
      if (given(t) && !(typeof t === 'string' && has(labels, t)))
        return '"' + String(t).slice(0, 60) + '" is not a ref from the last snapshot of this page. Take a browser_snapshot (without a filename) and pass the ref it lists, like e12, as target. CSS selectors are not taken here, so that what is pressed can be checked first.';
    }
    return null;
  }
  return { labels, urls, learn: (text) => learn(text), sent, answered, refusal, forget };
}

module.exports = { createPageRefs, readLine };
