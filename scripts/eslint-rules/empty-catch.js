// ESLint rule: a catch block with nothing in it, not even a comment. The code has many from before this
// rule, most of them on purpose, but an empty one does not say so and the next copy swallows an error
// that mattered. Counted across the app by scripts/repo-checks.js; the count may fall but not rise.
module.exports = {
  meta: {
    type: 'suggestion',
    docs: { description: 'no new empty catch blocks' },
    schema: [],
    messages: {
      empty: 'Empty catch block. Handle the error, or write inside the braces why it is safe to ignore (a comment is enough: catch (e) { /* the file may not exist yet */ }).',
    },
  },
  create(context) {
    return {
      CatchClause(node) {
        if (!node.body.body.length && !context.sourceCode.getCommentsInside(node.body).length) context.report({ node, messageId: 'empty' });
      },
    };
  },
};
