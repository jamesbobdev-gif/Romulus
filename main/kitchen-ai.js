/* kitchen:ideas — the Kitchen tab's "Suggest meals" (renderer/js/kitchen.js): his pantry and recipes come from the
   page, his preferences from the synced ':prefs' row and his usual groceries from his grocery orders. One ask,
   his cloud AIs in his order, and Lupa only when none of them answers (main/overlay.js readPicture with no
   picture). The prompt and the answer's clean-up are in agent/meal-ideas.js.
   With follow set it's a question or change on one idea instead (follow below).
   kitchen:photo — the Kitchen tab's pantry photos: groceries to add, or a meal that used some of the pantry.
   Same order (readPicture with the picture); the prompt and clean-up are in renderer/js/pantry-photo.js.
   kitchen:week — the Kitchen tab's "Plan your week": the same data, one Sunday cook for Monday to Sunday
   (agent/meal-prep.js), with room for a longer answer. */
const fs = require('fs');
const mealIdeas = require('../agent/meal-ideas');
const pantryPhoto = require('../renderer/js/pantry-photo');
const mealPrep = require('../agent/meal-prep');
const { agentRow } = require('../agent/task-context');
const { newestGroceryList, macroBrief, healthMaySend } = require('../agent/grocery');

const CLOUD_FIRST = { cloudFirst: true }; // every Kitchen ask: his own AI order, Lupa last
let ctx = null; // { dataFile, readPicture, agentLog }
// the tasks file's text: it is encrypted on disk (main/tasks-file.js), so main.js hands the reader in
const readTasks = () => (ctx.readTasks ? ctx.readTasks() : readTasks());
let asking = false, reading = false, planning = false;
const IDEAS_TOKENS = 6000;
function init(c) { ctx = c; }

function usualGroceries() {
  let tasks = [];
  try { tasks = JSON.parse(readTasks()).tasks || []; } catch (e) {}
  return (newestGroceryList(tasks) || []).map((x) => (x && typeof x === 'object' ? x.name : x));
}

// what both asks send along: his pantry, recipes, usual groceries, preferences, aim and Food plan (meal-ideas input)
async function askData(req, pantry) {
  const prefs = await agentRow(':prefs').catch(() => '');
  // his Food plan: this computer's copy from the page, else the synced ':macros' row; none once it has run out,
  // and none until he has said an AI may have it (renderer/js/health-consent.js; req.healthAi: this computer's copy of his answer)
  const row = await agentRow(':macros').catch(() => ''), may = healthMaySend(row, req.healthAi);
  let brief = may && req.plan && typeof req.plan === 'object' ? macroBrief(JSON.stringify(req.plan)) : undefined;
  if (may && !brief) brief = macroBrief(row);
  return mealIdeas.input({ pantry, recipes: req.recipes, usual: usualGroceries(), prefs, aim: req.aim, plan: brief && brief.perDay });
}

// The page hears which AI is being asked ('kitchen:asking'), so the button can say who it is waiting on.
const RETRY_UNDER_MS = 60 * 1000; // a second ask only when the first came back quickly
function askOpts(e) {
  return { cloudFirst: true, onStep: (who) => { try { if (e && e.sender && !e.sender.isDestroyed()) e.sender.send('kitchen:asking', who); } catch (x) {} } };
}

// {pantry, recipes, aim, plan} → {meals, via} or {why}
async function ideas(e, req) {
  if (asking) return { why: 'Still working on the last ones.' };
  req = req || {};
  const pantry = Array.isArray(req.pantry) ? req.pantry : [];
  if (!pantry.length) return { why: 'Add some food to the Pantry first.' };
  if (req.follow) return follow(req.follow, pantry, e);
  asking = true;
  try {
    const question = mealIdeas.prompt() + '\n' + await askData(req, pantry);
    // room for six whole recipes (2000 tokens cut them off), and the cloud when Lupa's answer has no meals in it
    let r = null, meals = [];
    const began = Date.now();
    for (let tries = 0; tries < 2 && !meals.length && (tries === 0 || Date.now() - began < RETRY_UNDER_MS); tries++) { // an answer that isn't meals gets one quiet second ask
      r = await ctx.readPicture(question, null, IDEAS_TOKENS, (text) => mealIdeas.parse(text).length > 0, askOpts(e));
      if (!r || !r.text) { ctx.agentLog('meal ideas: ' + ((r && (r.detail || r.why)) || 'no answer')); return { why: (r && r.why) || 'No answer.' }; }
      meals = mealIdeas.parse(r.text);
      ctx.agentLog('meal ideas: ' + meals.length + ' from ' + r.via);
    }
    return meals.length ? { meals, via: r.via } : { meals: [], via: r.via, quiet: true }; // the page shows nothing for this
  } catch (e) {
    return { why: String(e && e.message || e).slice(0, 200) };
  } finally { asking = false; }
}

/* A follow-up on one idea: {meal, talk, said} → {reply, meal|null, via} or {why}. Same order of AIs. */
let following = false;
async function follow(f, pantry, e) {
  const said = typeof f.said === 'string' ? f.said.trim().slice(0, 300) : '';
  if (!said || !f.meal || typeof f.meal !== 'object') return { why: 'Nothing to ask.' };
  if (following) return { why: 'Still answering the last one.' };
  following = true;
  try {
    const prefs = await agentRow(':prefs').catch(() => '');
    const question = mealIdeas.followPrompt() + '\n' + mealIdeas.followInput({ meal: f.meal, talk: f.talk, said, pantry, prefs });
    const r = await ctx.readPicture(question, null, undefined, undefined, askOpts(e));
    if (!r || !r.text) { ctx.agentLog('meal follow-up: ' + ((r && (r.detail || r.why)) || 'no answer')); return { why: (r && r.why) || 'No answer.' }; }
    const out = mealIdeas.parseFollow(r.text);
    ctx.agentLog('meal follow-up: ' + (out ? (out.meal ? 'changed' : 'answered') : 'unusable') + ' from ' + r.via);
    return out ? Object.assign(out, { via: r.via }) : { why: r.via + ' answered, but not usefully. Try again.' };
  } catch (e) {
    return { why: String(e && e.message || e).slice(0, 200) };
  } finally { following = false; }
}

/* {mode: 'food'|'shop'|'meal', image: {mime, b64}, pantry} → food: {items, via}; meal: {meal, used, via}; or {why}.
   shop: {items, via}, what to put on the shopping list. A meal can come as words instead of a picture: {mode: 'meal', said: 'chicken and rice', pantry} */
async function photo(_e, req) {
  if (reading) return { why: 'Still reading the last one.' };
  req = req || {};
  const mode = req.mode === 'meal' || req.mode === 'shop' ? req.mode : 'food', pic = req.image || {};
  const said = mode === 'meal' && typeof req.said === 'string' ? req.said.trim().slice(0, 300) : '';
  const mime = /^image\/(jpeg|png|webp)$/.test(pic.mime) ? pic.mime : null;
  const b64 = typeof pic.b64 === 'string' && /^[A-Za-z0-9+/=]+$/.test(pic.b64) ? pic.b64 : null;
  if (!said && (!mime || !b64 || b64.length > 8 * 1024 * 1024)) return { why: 'That picture can’t be read.' };
  const pantry = Array.isArray(req.pantry) ? req.pantry : [];
  if (mode === 'meal' && !pantry.length) return { why: 'The pantry is empty, so there is nothing to take out.' };
  reading = true;
  try {
    const r = await ctx.readPicture(pantryPhoto.prompt(mode, pantry, said), said ? null : { mime, b64 }, undefined, undefined, CLOUD_FIRST);
    if (!r || !r.text) { ctx.agentLog('pantry photo: ' + ((r && (r.detail || r.why)) || 'no answer')); return { why: (r && r.why) || 'No answer.' }; }
    const out = pantryPhoto.parse(mode, r.text);
    const n = mode === 'meal' ? out.used.length : out.items.length;
    ctx.agentLog('pantry photo (' + mode + '): ' + n + ' from ' + r.via);
    if (!n) return { why: mode === 'meal' ? r.via + ' couldn’t match that meal to anything in the pantry.' : mode === 'shop' ? r.via + ' didn’t see anything to buy in that picture.' : r.via + ' didn’t see any food in that picture or receipt.' };
    return Object.assign(out, { via: r.via });
  } catch (e) {
    return { why: String(e && e.message || e).slice(0, 200) };
  } finally { reading = false; }
}

// {pantry, recipes, aim, plan, slots:['lunch', ...]} → {week, via} (agent/meal-prep.js parse) or {why}
async function week(_e, req) {
  if (planning) return { why: 'Still planning the last week.' };
  req = req || {};
  const pantry = Array.isArray(req.pantry) ? req.pantry : [];
  if (!pantry.length) return { why: 'Add some food to the Pantry first.' };
  planning = true;
  try {
    const slots = mealPrep.slotsOf(Array.isArray(req.slots) ? req.slots : []);
    const question = mealPrep.prompt(slots) + '\n' + await askData(req, pantry);
    const r = await ctx.readPicture(question, null, 8000, undefined, CLOUD_FIRST);
    if (!r || !r.text) { ctx.agentLog('week plan: ' + ((r && r.why) || 'no answer')); return { why: (r && r.why) || 'No answer.' }; }
    const w = mealPrep.parse(r.text, slots);
    ctx.agentLog('week plan: ' + (w ? w.prep.length + ' dishes, ' + w.days.length + ' days' : 'unusable') + ' from ' + r.via);
    return w ? { week: w, via: r.via } : { why: r.via + ' answered, but not with a week plan. Try again.' };
  } catch (e) {
    return { why: String(e && e.message || e).slice(0, 200) };
  } finally { planning = false; }
}

module.exports = { init, handlers: { 'kitchen:ideas': ideas, 'kitchen:photo': photo, 'kitchen:week': week } };
