// ESLint rule: no emoji anywhere in an app source file (UI text, notes, prompts, comments), typed
// directly or written as an escape inside a string. The pattern is the one renderer/js/no-emoji.js
// strips from text that comes in from outside; test/eslint-rules.test.js holds the two equal.
// Text arrows and the copyright and registered signs are not emoji and stay allowed.
const EMOJI_SOURCE = '(?:[\\u{1F1E6}-\\u{1F1FF}]{2}|(?![\\u{A9}\\u{AE}\\u{2197}\\u{21AA}])\\p{Extended_Pictographic}\\u{FE0F}?\\u{20E3}?)[\\u{1F3FB}-\\u{1F3FF}]?';
const emojiRe = () => new RegExp(EMOJI_SOURCE, 'gu');
const codeOf = (s) => [...s].map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' ');

// every emoji in a piece of text → [{ index, text }]
function findEmoji(text) {
  return [...String(text).matchAll(emojiRe())].map((m) => ({ index: m.index, text: m[0] }));
}

module.exports = {
  EMOJI_SOURCE,
  findEmoji,
  meta: {
    type: 'problem',
    docs: { description: 'no emoji in UI text, notes or prompts' },
    schema: [],
    messages: {
      emoji: 'Emoji ({{code}}) in the source. The app shows no emoji: say it in plain words, or use the SVG icons the page already has. If this is data for a test, build it with String.fromCodePoint in the test instead.',
    },
  },
  create(context) {
    const src = context.sourceCode;
    const typed = new Set();
    // an emoji written as an escape ("\u{1F600}") is not in the file's text, so look at what each string says too
    const checkValue = (node, value) => {
      if (typeof value !== 'string') return;
      if (typed.has(node.range[0])) return;
      const hit = findEmoji(value)[0];
      if (hit && !findEmoji(src.getText(node)).length) context.report({ node, messageId: 'emoji', data: { code: codeOf(hit.text) } });
    };
    return {
      Program() {
        for (const hit of findEmoji(src.text)) {
          const start = src.getLocFromIndex(hit.index);
          const end = src.getLocFromIndex(hit.index + hit.text.length);
          context.report({ loc: { start, end }, messageId: 'emoji', data: { code: codeOf(hit.text) } });
        }
      },
      Literal(node) { checkValue(node, node.value); },
      TemplateElement(node) { checkValue(node, node.value.cooked); },
    };
  },
};
