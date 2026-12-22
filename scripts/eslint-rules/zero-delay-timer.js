// ESLint rule: setTimeout with no delay or a delay of 0. It is the classic copied fix: it once made a
// flicker or an ordering problem go away, nobody wrote down why, and the next person pastes it somewhere
// it does nothing. Counted across the app by scripts/repo-checks.js; the count may fall but not rise.
module.exports = {
  meta: {
    type: 'suggestion',
    docs: { description: 'no new zero-delay timers' },
    schema: [],
    messages: {
      zero: 'setTimeout with no delay hides an ordering problem and gets copied. Call the function directly, or say what you are waiting for: requestAnimationFrame (after the next paint), queueMicrotask (after this handler), or the event or promise that means it is ready. If nothing else works, keep it with "// eslint-disable-next-line romulus/zero-delay-timer -- <what it waits for>".',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const c = node.callee;
        const name = c.type === 'Identifier' ? c.name : (c.type === 'MemberExpression' && !c.computed ? c.property.name : '');
        if (name !== 'setTimeout' || !node.arguments.length) return;
        const delay = node.arguments[1];
        if (!delay || (delay.type === 'Literal' && delay.value === 0)) context.report({ node, messageId: 'zero' });
      },
    };
  },
};
