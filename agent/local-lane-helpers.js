/* Local lane, helper AIs: the cloud AIs the local model may send research questions to (ask_helpers),
   and the one call that gets an answer from one of them (runHelperOn, also the legion's scouts and
   writers). Search and page reading only: no browser, files or mail, and never for a private task. */
const path = require('path');
const fs = require('fs');
const { claudeExe, claudeEnv } = require('./platform');
const providers = require('./providers');
const usage = require('./usage-limit');
const { parseUsageLimit, holdForUsage } = usage;
const routing = require('./routing');
const { privateMatch } = routing;
const { cloudOrder, acctCfg } = require('./ai-connections');
const accounts = require('./ai-accounts');
const base = require('./local-lane-base');
const { readConfig } = base;

/* ask_helpers: the mini PC's model sends up to 4 sub-questions out to the cloud pool at once (see
   agent/helpers.js). Offered only when he left it on (Settings → AI connections), something in the pool
   is connected, and the task isn't private: a private task never leaves his machines, not even in pieces. */
const ASK_HELPERS_TOOL = { type: 'function', function: { name: 'ask_helpers', description: 'Send research questions to helper AIs in the cloud; they all work at once and each answers with facts and links. Use it for web research that would take you many searches (comparing products, looking up several things). Each question must make sense on its own. Never put his personal details in a question.', parameters: { type: 'object', properties: { questions: { type: 'array', items: { type: 'string' }, description: '1 to 4 questions' } }, required: ['questions'] } } };
const LOCAL_HELPERS_RULES = `

## Helpers (ask_helpers)
Helper AIs in the cloud can research for you, several questions at once, much faster than you can.
Hand them the web research (finding, comparing, checking facts) and do the thinking and writing
yourself. Each question must stand on its own: they see only the question, not the task. Never put
his name, contact details, anything from the locked profile, or anything private in a question.`;
function helpersFor(t) {
  if ((readConfig().ai || {}).helpers === false || !cloudOrder().length) return false;
  return !privateMatch(t);
}
// one helper answer from one cloud AI → {text} or {why}. Search and page reading only: no browser, files or mail
function runHelperOn(which, prompt, ms = 4 * 60 * 1000) { // also the legion's scouts and writers (agent/legion.js)
  // an extra account (claude~2, agent/ai-accounts.js) runs as its AI with its own key or sign-in
  const id = accounts.baseOf(which), extra = accounts.isAccount(which), cfg = extra ? acctCfg(which) : readConfig();
  if (id === 'gemini') return providers.runGeminiApi(cfg, { prompt, timeoutMs: ms, note: '' });
  if (id === 'openai') return providers.runOpenAI(cfg, { prompt, timeoutMs: ms, note: '' });
  if (id === 'openrouter') return providers.runOpenRouter(cfg, { prompt, timeoutMs: ms, note: '' });
  if (providers.COMPAT[id]) return providers.runCompat(id, cfg, { prompt, timeoutMs: ms, note: '' });
  if (extra ? accounts.heldUntil(which) : Date.now() < usage.blockedUntil()) return Promise.resolve({ why: 'out of usage' });
  const exe = claudeExe(cfg);
  const dir = path.join(base.ctx.userData(), 'helper-run'); // empty: nothing of his to read
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  return new Promise((resolve) => {
    let out = '', err = '', p;
    try {
      p = require('child_process').spawn(exe, ['-p', '--output-format', 'json', '--max-turns', '12', '--tools', 'WebSearch,WebFetch', '--strict-mcp-config',
        '--allowedTools', 'WebSearch,WebFetch', '--disallowedTools', 'Bash,PowerShell,Write,Edit,NotebookEdit,Agent,Read'], { cwd: dir, windowsHide: true, env: claudeEnv(cfg) });
    } catch (e) { return resolve({ why: 'could not start Claude' }); }
    const killer = setTimeout(() => { try { p.kill(); } catch (e) {} }, ms);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(killer); resolve({ why: e.message }); });
    p.stdin.on('error', () => {}); p.stdin.end(prompt);
    p.on('close', () => {
      clearTimeout(killer);
      let j = null; try { j = JSON.parse(out); } catch (e) {}
      if (j && !j.is_error && typeof j.result === 'string' && j.result.trim()) return resolve({ text: j.result });
      const resetAt = parseUsageLimit(err + '\n' + out);
      if (resetAt) { if (extra) accounts.hold(which, resetAt); else holdForUsage([], resetAt); } // The Agent lane waits too, instead of hitting the same wall
      resolve({ why: resetAt ? 'out of usage' : 'no answer' });
    });
  });
}
module.exports = { ASK_HELPERS_TOOL, LOCAL_HELPERS_RULES, helpersFor, runHelperOn };
