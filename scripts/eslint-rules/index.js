// Romulus's own ESLint rules: each one is a correction that kept coming up in review, written down as a
// check whose message says what to do instead. no-emoji runs in `npm run lint` (eslint.config.js). The
// other three have old cases all over the code, so scripts/repo-checks.js counts them and `npm test`
// fails when a count rises (the counts live in scripts/repo-checks-baseline.json).
module.exports = {
  meta: { name: 'romulus' },
  rules: {
    'no-emoji': require('./no-emoji'),
    'use-shared-helpers': require('./use-shared-helpers'),
    'zero-delay-timer': require('./zero-delay-timer'),
    'empty-catch': require('./empty-catch'),
  },
};
