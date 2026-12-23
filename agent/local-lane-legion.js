/* Local lane, #legion tasks (agent/legion.js): the lead splits the request into general questions, each
   cloud AI gets one, and the lead writes the report (saved as Word + Markdown in Documents/Claude
   Agent/Research). The lead is the local model, or a cloud AI when there is none to lead. Replies
   afterwards are answered from the report, sent out again, or done locally (runLegionStep). */
const path = require('path');
const fs = require('fs');
const providers = require('./providers');
const legion = require('./legion');
const { makeDocx } = require('./docx-writer');
const usage = require('./usage-limit');
const routing = require('./routing');
const { privateMatch } = routing;
const { cloudOrder, cloudRoomNow } = require('./ai-connections');
const { agentRow } = require('./task-context');
const { enrichOption } = require('./previews');
const base = require('./local-lane-base');
const { dayKey } = require('./util');
const { readConfig, agentLog, sendToRenderer, isMoneyTask, doing } = base;
const { UNREACHABLE, lupaThink } = require('./local-lane-model');
const { runHelperOn } = require('./local-lane-helpers');
const { runLocalTask } = require('./local-lane-task');

/* a legion a cloud AI may lead when there's no local model to (runLegionTask with no c): not private, not his
   money, and some cloud AI connected */
const cloudLeadable = (t) => legion.isLegion(t) && !privateMatch(t) && !isMoneyTask(t) && cloudOrder().length > 0;
function cloudLegionFailed(t, e) {
  const msg = String(e && e.message || e);
  agentLog('legion (cloud lead) failed: ' + msg);
  sendToRenderer('agent:results', [{ id: t.id, lane: 'local', status: 'needs-you', options: undefined, pref: null,
    note: 'The legion couldn’t finish: ' + msg.slice(0, 200) + '. Reply to try again.' }]);
}
/* a #legion task (agent/legion.js): Lupa splits it into general questions, each cloud AI in his pool gets one
   (so none can tell what he is researching), and Lupa puts the answers together into the report. The report is
   also saved as Word + Markdown in Documents/Claude Agent/Research. A reply afterwards stays a legion without him
   tagging it: Lupa answers it from the report, sends the legion out on the new question when the report doesn't have
   it, or (for "book the 9am one") does it itself with its own browser. #legion (or "dig deeper") re-runs the whole. */
// who leads a legion, as the live box and the report name it: localModel.name in config.json if set
const legionLead = () => String((readConfig().localModel || {}).name || '').trim() || 'your local model';
const legionFile = (id) => path.join(base.ctx.userData(), 'legion', String(id).replace(/[^\w-]/g, '') + '.md');
/* c: the local model; null when there isn't one to lead (not set up, or out of reach): then the cloud AI with
   the most usage left leads (legion.cloudLead) and the rest of the pool takes the pieces. If the lead fails
   mid-run the next AI with room takes over, so it may see the request too. */
async function runLegionTask(c, t) {
  doing({ what: 'legion research', id: t.id, title: t.title });
  const pool = cloudOrder().filter((x) => x !== 'claude' || Date.now() >= usage.blockedUntil());
  const names = providers.NAMES, topic = legion.topicOf(t), reply = String(t.reply || '').trim(), id = t.id;
  let order = pool, think, leadName = legionLead();
  if (c) think = (prompt, o) => lupaThink(c, prompt, o);
  else {
    const pick = legion.cloudLead(pool, (cloudRoomNow() || {}).best);
    if (!pick) throw new Error('no local model to lead it, and no cloud AI is connected');
    order = pick.scouts; leadName = names[pick.lead] || pick.lead;
    const leads = [pick.lead].concat(pool.filter((x) => x !== pick.lead));
    think = async (prompt, o = {}) => {
      let why = '';
      for (const l of leads) {
        const r = await runHelperOn(l, prompt, o.ms).catch((e) => ({ why: e.message }));
        if (r && typeof r.text === 'string' && r.text.trim()) return r.text;
        why = (names[l] || l) + ': ' + ((r && r.why) || 'no answer');
      }
      throw new Error(why || 'no cloud AI answered');
    };
    agentLog('legion: no local model, ' + leadName + ' leads');
  }
  let before = ''; try { before = fs.readFileSync(legionFile(id), 'utf8'); } catch (e) {}
  let again = !before || !reply || /(^|\s)#(legion|research)\b|\b(dig deeper|research (it )?(again|more)|send the legion)\b/i.test(reply);
  let live = '';
  const show = (s) => { live = (live + s).slice(-6000); sendToRenderer('agent:live', { id, text: live }); };
  // the turns since the report (his "I can't drive", Lupa's answers), without the report itself or this reply
  const hist = (Array.isArray(t.history) ? t.history : []).filter((h) => h.who !== 'app' && String(h.text || '').trim());
  const since = hist.slice(Math.max(0, hist.map((h) => String(h.text || '').slice(0, 200)).lastIndexOf(before.slice(0, 200)) + 1)).slice(-8);
  if (since.length && since[since.length - 1].who === 'you' && String(since[since.length - 1].text).trim() === reply) since.pop();
  const earlier = since.map((h) => (h.who === 'you' ? 'He said: ' : 'You answered: ') + String(h.text).trim().slice(0, 800)).join('\n\n');
  let note, options = [], lookup = ''; // lookup: a follow-up question the legion goes out on (the report doesn't have it)
  if (!again) {
    show('' + leadName.charAt(0).toUpperCase() + leadName.slice(1) + ' is answering from the report…\n');
    const f = await legion.followUp(topic, before, reply, { think, earlier });
    if (f.task && c) return runLegionStep(c, t, before, f.answer);
    // something to do, with no local model to do it on his machine: the option's Book this button sends it to the Agent
    if (f.task) note = (f.answer ? f.answer + '\n\n' : '') + 'Your local model isn’t available to do this itself. Tap Book this on the option you want, or add it as its own Agent task.';
    else if (f.research) { show('' + (f.answer || 'The report doesn’t have that') + ': sending the legion out on it\n'); again = true; lookup = f.lookup || reply; }
    else note = f.answer;
  }
  if (again) {
    // what he told us along the way ("I can't drive") goes with the legion, so the new report applies it
    const told = hist.filter((h) => h.who === 'you').map((h) => String(h.text).trim());
    const extra = [lookup ? 'This is one part of his bigger request: ' + topic : '', t.notes, ...told.filter((x) => x !== reply), reply].filter(Boolean).join('\n').slice(-1500);
    agentLog('legion: ' + (lookup || topic).slice(0, 80) + (lookup ? ' (follow-up)' : '') + ' (' + order.join(', ') + ')');
    const started = Date.now();
    const r = await legion.research(lookup || topic, { order, run: runHelperOn, think, names, lead: leadName, extra, whole: lookup ? topic : undefined,
      privateWords: routing.getRouting().private, locked: await agentRow(':locked'), onStep: show });
    if (r.error) {
      // Lupa itself not answering is a failure like any other local task's (it waits for him: never handed to the cloud)
      if (c && (UNREACHABLE.test(r.error) || /timed? ?out/i.test(r.error))) throw new Error(r.error);
      note = 'The legion couldn’t finish: ' + r.error + '. Reply to try again.';
    } else {
      const full = r.report + '\n\n' + legion.credits(r, names, leadName, { cloud: !c });
      const dir = path.join(base.ctx.documents(), 'Claude Agent', 'Research');
      const name = ((lookup || topic).replace(/[\/:*?"<>|\u0000-\u001F#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Research') + ' ' + dayKey(new Date());
      let saved = '';
      try {
        fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.dirname(legionFile(id)), { recursive: true });
        fs.writeFileSync(path.join(dir, name + '.md'), full);
        fs.writeFileSync(path.join(dir, name + '.docx'), makeDocx(topic.slice(0, 200), full));
        // a follow-up's report goes after the earlier one, so later replies are answered from both
        fs.writeFileSync(legionFile(id), lookup && before ? (before + '\n\n---\n\n' + full).slice(0, 30000) : full);
        saved = '\n\nSaved: ' + path.join(dir, name + '.docx');
      } catch (e) { agentLog('legion: saving the report failed: ' + e.message); }
      note = full.slice(0, 11000) + saved +
        (c && !lookup && !reply && legion.isTask(topic) ? '\n\nReply “go ahead” (or pick an option) and ' + leadName + ' does it with its own browser, on your machine.' : '');
      options = (await Promise.all(r.options.map((o) => enrichOption(o).catch(() => o)))).filter(Boolean);
      agentLog('legion: done in ' + Math.round((Date.now() - started) / 1000) + 's, ' + r.scouts.filter((x) => !x.error).length + '/' + r.scouts.length + ' pieces answered');
    }
  }
  sendToRenderer('agent:results', [{ id, lane: 'local', status: 'needs-you', note: note || 'Your local model gave no answer. Reply to try again.',
    options: options.length ? options : null, pref: null, thoughts: live || undefined }]);
}
/* a legion's "book the 9am one" / "go ahead": Lupa does it as a local task with its own browser, knowing what the
   report found. It stays a legion: the task never goes to the cloud whole (runLocalTask), its helper questions
   mustn't give the request away, and his next reply comes back to runLegionTask to be sorted again. */
function runLegionStep(c, t, report, plan) {
  agentLog('legion: doing "' + String(t.reply || '').slice(0, 60) + '" locally');
  const found = String(report || '').split(/\n---\n/)[0].slice(0, 3000);
  return runLocalTask(c, Object.assign({}, t, { notes: [t.notes, 'This comes out of research you did for him (private: only you have seen all of it). ' +
    'What your report found:\n' + found, plan ? 'What you said you would do: ' + plan : ''].filter(Boolean).join('\n\n') }));
}
module.exports = { cloudLeadable, cloudLegionFailed, legionLead, legionFile, runLegionTask, runLegionStep };
