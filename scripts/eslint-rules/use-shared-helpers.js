// ESLint rule: a date key, hostname, RegExp escaper or HTML escaper written out by hand where a shared
// helper already does it (agent/util.js for agent/ and main/, renderer/js/util.js for the page). Each
// copy drifts a little (UTC instead of the local day, "www." kept or dropped, a character not escaped).
// Option { where: 'node' | 'page' } picks where the message says the helper is: the page has no siteOf.
// Counted across the app by scripts/repo-checks.js; the count may fall but not rise.
const HOW = {
  node: "from agent/util.js (const { NAME } = require('./util') in agent/, require('../agent/util') in main/)",
  page: "from renderer/js/util.js (a global on the page; a file a test loads on its own uses (typeof NAME==='function'?NAME:require('./util').NAME))",
};
const KEEP = ' If this case really is different, keep it with "// eslint-disable-next-line romulus/use-shared-helpers -- <why>".';

const methodName = (node) => (node && node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed ? node.callee.property.name : '');
const isLit = (node, value) => !!node && node.type === 'Literal' && node.value === value;
const FUNCTIONS = new Set(['FunctionExpression', 'ArrowFunctionExpression', 'FunctionDeclaration']);

module.exports = {
  meta: {
    type: 'suggestion',
    docs: { description: 'use the shared date, host and escaping helpers' },
    schema: [{ type: 'object', properties: { where: { enum: ['node', 'page'] } }, additionalProperties: false }],
    messages: {
      dayKey: 'A "YYYY-MM-DD" date put together by hand. Use dayKey(d) {{how}}.' + KEEP,
      monthKey: 'A "YYYY-MM" month put together by hand. Use monthKey(d) {{how}}.' + KEEP,
      utcDay: 'toISOString() gives the day in UTC, which is yesterday or tomorrow on this device for part of every day. Use dayKey(d) {{how}} for the day on the device\'s own clock.' + KEEP,
      hostOf: 'A hostname read with new URL() by hand. Use hostOf(u) (lowercase, "www." kept) {{how}}; it gives \'\' for something that is not a link instead of throwing.{{site}}' + KEEP,
      escapeRe: 'A RegExp escaper written by hand. Use escapeRe(s) {{how}}.' + KEEP,
      escapeHtml: 'An HTML escaper written by hand. Use escapeHtml(s) {{how}}.' + KEEP,
    },
  },
  create(context) {
    const where = (context.options[0] && context.options[0].where) || 'node';
    const src = context.sourceCode;
    const site = where === 'node' ? ' siteOf(u), beside it, also drops "www." and takes a bare domain.' : '';
    const report = (node, messageId, name) => context.report({ node, messageId, data: { how: HOW[where].replace(/NAME/g, name || messageId), site } });

    // the method names called inside an expression, and whether one of its text pieces has a "-" (not looking inside functions)
    const scan = (node, found) => {
      if (!node || typeof node.type !== 'string' || FUNCTIONS.has(node.type)) return found;
      const m = methodName(node);
      if (m) found.calls.add(m);
      if (node.type === 'Literal' && typeof node.value === 'string' && node.value.includes('-')) found.dash = true;
      if (node.type === 'TemplateElement' && node.value.raw.includes('-')) found.dash = true;
      for (const key of src.visitorKeys[node.type] || []) {
        const child = node[key];
        if (Array.isArray(child)) child.forEach((c) => scan(c, found)); else scan(child, found);
      }
      return found;
    };
    const dateByHand = (node) => {
      const found = scan(node, { calls: new Set(), dash: false });
      if (!found.dash || !found.calls.has('getFullYear') || !found.calls.has('getMonth')) return;
      report(node, found.calls.has('getDate') ? 'dayKey' : 'monthKey');
    };

    return {
      // d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), looked at once at the outermost "+"
      BinaryExpression(node) { if (node.operator === '+' && !(node.parent.type === 'BinaryExpression' && node.parent.operator === '+')) dateByHand(node); },
      TemplateLiteral(node) { dateByHand(node); },

      CallExpression(node) {
        const name = methodName(node);
        const [a, b] = node.arguments;
        const onIso = methodName(node.callee.object) === 'toISOString';
        // x.toISOString().slice(0, 10) and x.toISOString().split('T')[0]
        if (onIso && ['slice', 'substring', 'substr'].includes(name) && isLit(a, 0) && isLit(b, 10)) report(node, 'utcDay', 'dayKey');
        if (onIso && name === 'split' && isLit(a, 'T') && node.parent.type === 'MemberExpression' && node.parent.computed && isLit(node.parent.property, 0)) report(node.parent, 'utcDay', 'dayKey');
        if (name !== 'replace' || !b) return;
        // s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        if (isLit(b, '\\$&') && a.type === 'Literal' && a.regex && a.regex.pattern.includes('.*+?')) report(node, 'escapeRe');
        // s.replace(/&/g, '&amp;')...
        if (isLit(b, '&amp;')) report(node, 'escapeHtml');
      },
      // { '&': '&amp;', '<': '&lt;', ... }
      ObjectExpression(node) {
        if (node.properties.some((p) => p.type === 'Property' && isLit(p.value, '&amp;'))) report(node, 'escapeHtml');
      },
      // new URL(u).hostname
      MemberExpression(node) {
        if (!node.computed && node.property.name === 'hostname' && node.object.type === 'NewExpression' && node.object.callee.type === 'Identifier' && node.object.callee.name === 'URL') report(node, 'hostOf');
      },
    };
  },
};
