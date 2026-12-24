/* home:ask — Home's quick answers (renderer/js/home.js homeQuickSend): a question about his own day, answered at
   once from his tasks (handed over by the page) and his calendar (the app's own connection). One straight ask to
   his cloud AIs in his order, Lupa only when none of them answers (main/overlay.js readPicture with no picture).
   The prompt and the answer's clean-up are in agent/home-ask.js.
   {question, tasks, history} → {text, via}, {task: true} (make an Agent task of it instead) or {why}.
   plain: true is a message that is not about his things (a plain question, small talk): nothing of his is read or sent.
   The request also carries the other sources the question is about (renderer/js/home-sources.js): sections may go
   to any AI, homeSections stay on his own model unless he chose otherwise (mode: 'split' | 'local' | 'cloud',
   Settings, Agent, Home answers). His inbox is read here, on a computer, when the question is about email: the
   last week, sender, subject and first words only (agent/look-ahead.js recentMail).
   What never goes to a cloud AI: a question with one of his private words (his own model answers it, or it becomes
   an Agent task), a question about his money (always an Agent task: Finance is read only by the local lane), any
   private task or private line, in 'split' his health numbers, notes and email, his email in any mode while "Keep
   email on my own computer" is on, and his health numbers in any mode
   until he has allowed it (renderer/js/health-consent.js). */
const homeAsk = require('../agent/home-ask');
const homeSources = require('../renderer/js/home-sources');
const routing = require('../agent/routing');
const lookAhead = require('../agent/look-ahead');
const gmailDates = require('./gmail-dates');
const { calendarForAgent, agentRow } = require('../agent/task-context');
const { healthMaySend } = require('../agent/grocery');

const STEP_MS = 25 * 1000; // an AI that hasn't answered by then is passed over: this is the quick lane
let ctx = null; // { readPicture, agentLog }
function init(c) { ctx = c; }

async function ask(_e, req) {
  req = req || {};
  const question = String(req.question || '').trim().slice(0, 2000);
  if (!question) return { task: true };
  const asked = { title: question, history: (Array.isArray(req.history) ? req.history : []).slice(-4).map((h) => ({ who: 'you', text: String((h && h.q) || '') })) };
  try {
    if (routing.moneyQuestion(asked)) return { task: true };
    const began = Date.now(), now = new Date();
    const his = [question].concat(asked.history.map((h) => h.text));
    const priv = !!routing.privateMatch({ title: question }), mode = homeSources.mode(req.mode);
    // the sources that stay home in 'split': what the page sent, and his inbox when the question is about email
    const plain = !!req.plain; // not about his things at all: no lists, no calendar, no mail (homeLight in home.js)
    const home = plain ? [] : homeSources.clean(req.homeSections);
    if (!plain && homeSources.topicsFor(question, asked.history.map((h) => h.text)).includes('mail')) {
      let mails = null;
      if (gmailDates.mailAllowed()) { try { mails = await lookAhead.recentMail(gmailDates.gmail); } catch (e) { ctx.agentLog('home answer: mail skipped: ' + e.message); mails = []; } }
      home.push(Object.assign({ topic: 'mail' }, homeSources.mail(mails, now)));
    }
    const topics = home.map((s) => s.topic);
    // his yes to an AI having his health numbers (renderer/js/health-consent.js): this computer's copy, or a newer one synced
    const healthOk = mode === 'cloud' && topics.includes('health') && healthMaySend(await agentRow(':macros').catch(() => ''), req.healthAi);
    const local = homeSources.local(topics, mode, priv, healthOk) || (topics.includes('mail') && gmailDates.mailStaysHome()); // his own model only
    const notPrivate = (line) => !routing.privateMatch({ title: line });
    const { tasks, held } = homeAsk.sendable(plain ? [] : req.tasks, local ? null : (t) => !routing.privateMatch({ id: t.id, title: t.title }));
    const sections = homeSources.clean(plain ? [] : req.sections).concat(home).map((s) => (local ? s : homeSources.sift(s, notPrivate)));
    // the chat so far: what his own model answered, or anything with a private word, is not shown to another AI
    const history = (Array.isArray(req.history) ? req.history : []).filter((h) => h && (local || (!h.home && !routing.privateMatch({ title: String(h.q || '') + '\n' + String(h.a || '') }))));
    // a week of calendar, or as far as the question reaches ("in December": to the end of December)
    const ahead = homeAsk.daysAhead(his, now);
    const cal = plain ? null : await calendarForAgent({ back: 1, days: ahead + 2, max: 400 });
    const text = homeAsk.prompt({ question, now, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      tasks, events: cal ? cal.events : null, history, held, ahead, sections, plain });
    const r = local ? await ctx.readPicture(text, null, 1500, null, { lane: 'local', plain: true })
      : await ctx.readPicture(text, null, 1500, null, { cloudFirst: true, plain: true, stepMs: STEP_MS });
    if (!r || !r.text) {
      ctx.agentLog('home answer: ' + ((r && (r.detail || r.why)) || 'no answer'));
      // a private question about his day with no model of his own to answer it: the Agent's own lane takes it, as before
      if (local && priv && !home.length && mode !== 'local') return { task: true };
      return { why: local ? (mode === 'cloud' && topics.includes('health') && !healthOk ? 'Your own model answers this one until you let your AI use your health data (Health tab, Food plan). ' : 'Your own model answers this one. ') + ((r && r.why) || 'It did not answer.') : (r && r.why) || 'No answer.' };
    }
    const out = homeAsk.answer(r.text, plain ? null : text);
    ctx.agentLog('home answer: ' + (out.task ? 'passed to the Agent' : 'from ' + r.via + (local ? ' (kept on his own model)' : '') + ' in ' + Math.round((Date.now() - began) / 100) / 10 + 's' +
      (sections.length ? ', with ' + sections.map((s) => s.topic || 'more').join(', ') : '') + (out.unsure ? ', a time it gave is not in the lists' : '')));
    return out.task ? out : local ? { text: out.text, via: r.via, home: true } : { text: out.text, via: r.via };
  } catch (e) {
    return { why: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { init, handlers: { 'home:ask': ask } };
