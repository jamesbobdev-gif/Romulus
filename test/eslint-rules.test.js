// The repository's own ESLint rules (scripts/eslint-rules/): each one passes the right way of writing
// something and fails on a planted copy of the mistake it is there to stop.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { RuleTester } = require('eslint');
const rules = require('../scripts/eslint-rules').rules;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' } });
const GRIN = String.fromCodePoint(0x1F600), CHECK = String.fromCodePoint(0x2705), FLAG = String.fromCodePoint(0x1F1FA, 0x1F1F8);

test('no-emoji: plain text, arrows and the copyright sign pass; an emoji typed or escaped fails', () => {
  tester.run('no-emoji', rules['no-emoji'], {
    valid: [
      "const label = 'Saved';",
      "const arrow = 'Open \\u2197 and \\u21AA back, \\u00A9 2026';",
      'const strip = /\\u{1F600}/u; // a pattern that finds one is not one',
    ],
    invalid: [
      { code: `const label = '${CHECK} Saved';`, errors: [{ messageId: 'emoji' }] },
      { code: `// done ${GRIN}\nconst a = 1;`, errors: [{ messageId: 'emoji', line: 1 }] },
      { code: 'const prompt = `Reply with ' + FLAG + ' first`;', errors: [{ messageId: 'emoji' }] },
      { code: "const label = '\\u{1F600} Hi';", errors: [{ messageId: 'emoji' }] },
      { code: 'const label = `\\u2705 Done`;', errors: [{ messageId: 'emoji' }] },
    ],
  });
});

test('no-emoji looks for the same thing renderer/js/no-emoji.js strips from the page', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'no-emoji.js'), 'utf8');
  const m = /const EMOJI_PICTO=\/(.+?)\/u,/.exec(page);
  assert.ok(m, 'the page still declares EMOJI_PICTO as a regex literal');
  assert.strictEqual(rules['no-emoji'].EMOJI_SOURCE, m[1]);
});

test('zero-delay-timer: a real wait passes; no delay or 0 fails', () => {
  tester.run('zero-delay-timer', rules['zero-delay-timer'], {
    valid: [
      'setTimeout(save, 300);',
      'setTimeout(save, wait);',
      'requestAnimationFrame(draw);',
      'queueMicrotask(draw);',
    ],
    invalid: [
      { code: 'setTimeout(draw, 0);', errors: [{ messageId: 'zero' }] },
      { code: 'setTimeout(function () { el.focus(); }, 0);', errors: [{ messageId: 'zero' }] },
      { code: 'setTimeout(draw);', errors: [{ messageId: 'zero' }] },
      { code: 'window.setTimeout(() => draw(), 0);', errors: [{ messageId: 'zero' }] },
    ],
  });
});

test('empty-catch: a handler or a reason passes; bare braces fail', () => {
  tester.run('empty-catch', rules['empty-catch'], {
    valid: [
      'try { load(); } catch (e) { log(e); }',
      'try { load(); } catch (e) { /* the file may not exist yet */ }',
      'try { load(); } catch (e) {\n  // first run: nothing saved\n}',
      'if (ok) {}',
    ],
    invalid: [
      { code: 'try { load(); } catch (e) {}', errors: [{ messageId: 'empty' }] },
      { code: 'try { load(); } catch {}', errors: [{ messageId: 'empty' }] },
      { code: 'try { load(); } catch (e) {\n}', errors: [{ messageId: 'empty' }] },
    ],
  });
});

test('use-shared-helpers: the helpers pass; each hand-written copy fails with the helper to use', () => {
  const node = [{ where: 'node' }], page = [{ where: 'page' }];
  tester.run('use-shared-helpers', rules['use-shared-helpers'], {
    valid: [
      "const { dayKey, hostOf, escapeRe, escapeHtml } = require('./util'); const k = dayKey(new Date());",
      "const label = d.getFullYear() + ' ' + names[d.getMonth()];", // no "-": words for a person, not a key
      'const stamp = new Date().toISOString();',
      'const time = new Date().toISOString().slice(11, 16);',
      "const range = a + '-' + b;",
      "const port = new URL(u).port;",
      "const quoted = id.replace(/[\"\\\\]/g, '\\\\$&');", // escaping for a CSS selector is a different job
      // the page has no hostOf or escapeRe, so these are not copies of anything there
      { code: 'const h = new URL(u).hostname;', options: page },
      { code: "const re = s.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');", options: page },
    ],
    invalid: [
      { code: "const k = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());", options: node, errors: [{ messageId: 'dayKey' }] },
      { code: "const k = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');", options: page, errors: [{ messageId: 'dayKey' }] },
      { code: 'const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;', options: node, errors: [{ messageId: 'dayKey' }] },
      { code: "const k = d.getFullYear() + '-' + pad(d.getMonth() + 1);", options: node, errors: [{ messageId: 'monthKey' }] },
      { code: 'const today = new Date().toISOString().slice(0, 10);', options: node, errors: [{ messageId: 'utcDay' }] },
      { code: "const today = new Date().toISOString().split('T')[0];", options: page, errors: [{ messageId: 'utcDay' }] },
      { code: 'const h = new URL(u).hostname;', options: node, errors: [{ messageId: 'hostOf' }] },
      { code: "const re = new RegExp(s.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'));", options: node, errors: [{ messageId: 'escapeRe' }] },
      { code: "const safe = s.replace(/&/g, '&amp;').replace(/</g, '&lt;');", options: page, errors: [{ messageId: 'escapeHtml' }] },
      { code: "const safe = s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));", options: node, errors: [{ messageId: 'escapeHtml' }] },
    ],
  });
});

test('every message says what to do instead', () => {
  for (const [name, rule] of Object.entries(rules)) {
    for (const [id, text] of Object.entries(rule.meta.messages)) {
      assert.match(text, /\b(Use|Call|Handle|say it)\b/, `${name}/${id} names the fix`);
    }
  }
});
