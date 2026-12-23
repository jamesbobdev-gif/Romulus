/* Local lane, gather-then-write tasks: a coach brief (agent/coach.js) or a study plan (agent/study-plan.js).
   Which of the two a task is, the notes kept per task, and the brief the local model writes from those
   notes (and rewrites on his reply), saved as Word + Markdown in Documents/Claude Agent. */
const path = require('path');
const fs = require('fs');
const coach = require('./coach');
const studyPlan = require('./study-plan');
const { makeDocx } = require('./docx-writer');
const base = require('./local-lane-base');
const { dayKey } = require('./util');
const { agentLog, sendToRenderer } = base;
const { lupaThink } = require('./local-lane-model');

// gather-then-write runs (a coach brief, a study plan): which one this task is, or null
const guideFor = (t) => studyPlan.isStudy(t) ? studyPlan : coach.isCoach(t) ? coach : null;
/* a coach task's notes from his course (agent/coach.js), kept per task so a reply ("make it 2 minutes",
   "I want to talk about my job") rewrites the brief from them without going through the course again */
const coachFile = (id) => path.join(base.ctx.userData(), 'coach', String(id).replace(/[^\w-]/g, '') + '.json');
function loadCoach(id) { try { return JSON.parse(fs.readFileSync(coachFile(id), 'utf8')); } catch (e) { return null; } }
// the brief, written by Lupa from the notes alone (a fresh context: nothing it read is cut short) → the note he gets
// guide: agent/coach.js or agent/study-plan.js (the study plan is written the same way, from its own notes)
async function writeCoachBrief(c, t, saved, { reply, show } = {}) {
  const guide = guideFor(t) || coach;
  const topic = guide.topicOf(t);
  show('\n' + guide.WRITING + '\n', true);
  let brief = String(await lupaThink(c, guide.WRITE_PROMPT(topic, [t.due, t.dueTime].filter(Boolean).join(' '), saved.dossier || {},
    { reply, before: reply ? saved.brief : '', gathered: saved.gathered, today: new Date().toDateString() }), { ms: 25 * 60 * 1000 })).replace(/^```(?:markdown)?\s*|```\s*$/g, '').trim();
  brief = coach.noEmoji(brief).trim(); // he doesn't want emoji, even when the model adds them
  if (!brief) throw new Error('the model gave no brief');
  let where = '';
  try {
    fs.mkdirSync(path.dirname(coachFile(t.id)), { recursive: true });
    fs.writeFileSync(coachFile(t.id), JSON.stringify(Object.assign({}, saved, { kind: guide.KIND, brief, at: Date.now() })));
    const dir = path.join(base.ctx.documents(), 'Claude Agent', guide.FOLDER);
    const name = (topic.replace(/[\/:*?"<>|\u0000-\u001F#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'Brief') + ' ' + dayKey(new Date());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.md'), brief);
    fs.writeFileSync(path.join(dir, name + '.docx'), makeDocx(topic.slice(0, 200), brief));
    where = '\n\nSaved: ' + path.join(dir, name + '.docx');
  } catch (e) { agentLog('coach: saving the brief failed: ' + e.message); }
  return brief.slice(0, 11000) + where + '\n\n' + guide.AFTER;
}
// his reply on a coach task that already has its notes: only the brief changes, no browsing
async function rewriteCoach(c, t, saved) {
  let live = '';
  const show = (s) => { live = (live + s).slice(-6000); sendToRenderer('agent:live', { id: t.id, text: live }); };
  agentLog('coach: rewriting the brief for "' + String(t.title).slice(0, 60) + '" from its notes');
  const note = await writeCoachBrief(c, t, saved, { reply: String(t.reply || '').trim(), show });
  sendToRenderer('agent:results', [{ id: t.id, lane: 'local', status: 'needs-you', note, options: null, pref: null, thoughts: live || undefined }]);
}
module.exports = { guideFor, coachFile, loadCoach, writeCoachBrief, rewriteCoach };
