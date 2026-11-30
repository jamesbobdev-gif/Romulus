/* home:ask — Home's quick answers (renderer/js/home.js homeQuickSend): a question about his own day, answered at
   once from his tasks (handed over by the page) and his calendar (the app's own connection). One straight ask to
   his cloud AIs in his order, Lupa only when none of them answers (main/overlay.js readPicture with no picture).
   The prompt and the answer's clean-up are in agent/home-ask.js.
   {question, tasks, history} → {text, via}, {task: true} (make an Agent task of it instead) or {why}.
   What never goes: a question with his private words or about his money (it becomes an Agent task, which stays on
   the mini PC), and any task that is private (agent/routing.js privateMatch). */
const homeAsk = require('../agent/home-ask');
const routing = require('../agent/routing');
const { calendarForAgent } = require('../agent/task-context');

const STEP_MS = 25 * 1000; // an AI that hasn't answered by then is passed over: this is the quick lane
let ctx = null; // { readPicture, agentLog }
function init(c) { ctx = c; }

async function ask(_e, req) {
  req = req || {};
  const question = String(req.question || '').trim().slice(0, 2000);
  if (!question) return { task: true };
  const asked = { title: question, history: (Array.isArray(req.history) ? req.history : []).slice(-4).map((h) => ({ who: 'you', text: String((h && h.q) || '') })) };
  try {
    if (routing.privateMatch(asked) || routing.moneyQuestion(asked)) return { task: true };
    const began = Date.now();
    const { tasks, held } = homeAsk.sendable(req.tasks, (t) => !routing.privateMatch({ id: t.id, title: t.title }));
    const cal = await calendarForAgent({ back: 1, days: 9 });
    const text = homeAsk.prompt({ question, now: new Date(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      tasks, events: cal ? cal.events : null, history: req.history, held });
    const r = await ctx.readPicture(text, null, 1500, null, { cloudFirst: true, plain: true, stepMs: STEP_MS });
    if (!r || !r.text) { ctx.agentLog('home answer: ' + ((r && (r.detail || r.why)) || 'no answer')); return { why: (r && r.why) || 'No answer.' }; }
    const out = homeAsk.answer(r.text);
    ctx.agentLog('home answer: ' + (out.task ? 'passed to the Agent' : 'from ' + r.via + ' in ' + Math.round((Date.now() - began) / 100) / 10 + 's'));
    return out.task ? out : { text: out.text, via: r.via };
  } catch (e) {
    return { why: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { init, handlers: { 'home:ask': ask } };
