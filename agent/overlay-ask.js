/* The screen helper's answers (main/overlay.js): one quick question, maybe with a picture of his screen,
   to the first AI that can take it. Not an Agent task: nothing is queued, synced or saved, and the AI gets
   no tools, browser, files or mail — only the question, the picture and the chat so far.
   - lane 'cloud': his AI connections in his order (cloudOrder), each called straight, no tool loop. The
     free-tier ones (Grok, Groq…) only answer without a picture; ChatGPT on his plan (Codex) is skipped.
   - lane 'local': his own model (Lupa) through Ollama, so the picture never leaves his machines.
   No Electron here, so it can be tested on its own (fetch and spawn are handed in). */
const fs = require('fs');
const path = require('path');
const providers = require('./providers');

const ASK_MS = 2 * 60 * 1000;
const LOCAL_MS = 4 * 60 * 1000; // the mini PC reads a picture slowly
// a long input (agent/ai-json.js): the room it asks Ollama for, the same as minipc/setup.sh sets, so the model isn't
// loaded again for it. Ollama drops the start of anything longer without a word, so too long a one is refused here
const LOCAL_CTX = 16384, LOCAL_ANSWER = 3000, LOCAL_MAX_CHARS = (LOCAL_CTX - LOCAL_ANSWER) * 3;
// Claude Code's model names → the API's, for when he saved an Anthropic key (a straight call, no CLI)
const CLAUDE_API_MODELS = { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' };

const RULES = 'You are the screen helper in the user\'s Romulus app. He pressed a shortcut and asked you something ' +
  'about what he is doing. When a screenshot is attached, it is his screen right now: read it closely (text, code, ' +
  'error messages, forms) and answer about what is actually there. Answer directly and briefly: the answer first, ' +
  'then only the detail he needs. Short Markdown (lists, `code`, code blocks) is fine. You have no tools and can\'t ' +
  'click or type anything for him: tell him what to do instead. If the picture doesn\'t show enough, say what you ' +
  'would need to see.';

/* the text sent with the picture: the rules, the chat so far (text only), and his question */
function promptText(question, history) {
  const turns = (Array.isArray(history) ? history : []).slice(-6)
    .map((h) => 'He asked: ' + String(h.q || '').slice(0, 2000) + '\nYou answered: ' + String(h.a || '').slice(0, 4000));
  return RULES + (turns.length ? '\n\n## Earlier in this chat\n' + turns.join('\n\n') : '') +
    '\n\n## His question\n' + (String(question || '').trim() || 'What\'s on my screen, and what should I do next?');
}

/* who to ask, in turn: [{id, how}] where how is the call below that fits. A picture rules out the text-only ones */
function plan(cfg, { lane, order, local, image }) {
  if (lane === 'local') return local ? [{ id: 'local', how: 'ollama' }] : [];
  const s = providers.settings(cfg);
  const out = [];
  for (const id of order || []) {
    if (id === 'claude') out.push({ id, how: s.anthropicKey || String(((cfg || {}).ai || {}).anthropicKey || '').trim() ? 'anthropic' : 'claude-cli' });
    else if (id === 'gemini' && s.geminiKey) out.push({ id, how: 'gemini' });
    else if (id === 'openai' && s.openaiVia !== 'chatgpt' && s.openaiKey) out.push({ id, how: 'openai' });
    else if (id === 'openrouter' && s.openrouterKey) out.push({ id, how: 'openrouter' });
    else if (providers.COMPAT[id] && s[id + 'Key'] && !image && !providers.COMPAT[id].account) out.push({ id, how: 'compat' });
  }
  return out;
}

async function postJson(fetch, url, headers, body, ms) {
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(ms), headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const e = j && (j.error || j.message);
    throw new Error((e && (typeof e === 'string' ? e : e.message)) || 'HTTP ' + r.status);
  }
  return j;
}
const dataUrl = (img) => 'data:' + img.mime + ';base64,' + img.b64;

/* one call → the answer's text (throws when there's none). maxTokens: a longer answer (agent/ai-json.js) */
async function callOne(step, cfg, { text, image, maxTokens, format }, deps) {
  const s = providers.settings(cfg), f = deps.fetch;
  const key = (k) => String(((cfg || {}).ai || {})[k] || s[k] || '').trim();
  if (step.how === 'anthropic') {
    const content = (image ? [{ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.b64 } }] : []).concat({ type: 'text', text });
    const j = await postJson(f, 'https://api.anthropic.com/v1/messages', { 'x-api-key': key('anthropicKey'), 'anthropic-version': '2023-06-01' },
      { model: CLAUDE_API_MODELS[s.claudeModel] || CLAUDE_API_MODELS.sonnet, max_tokens: maxTokens || 2000, messages: [{ role: 'user', content }] }, ASK_MS);
    return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  }
  if (step.how === 'claude-cli') return deps.claudeCli(text, image);
  if (step.how === 'gemini') {
    const parts = (image ? [{ inline_data: { mime_type: image.mime, data: image.b64 } }] : []).concat({ text });
    const j = await postJson(f, 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(s.geminiModel || providers.GEMINI_DEFAULT_MODEL) + ':generateContent',
      { 'x-goog-api-key': s.geminiKey }, { contents: [{ role: 'user', parts }] }, ASK_MS);
    const c = j.candidates && j.candidates[0];
    return ((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('');
  }
  if (step.how === 'openai') {
    const content = [{ type: 'input_text', text }].concat(image ? [{ type: 'input_image', image_url: dataUrl(image) }] : []);
    // store: false — OpenAI doesn't keep it
    const j = await postJson(f, 'https://api.openai.com/v1/responses', { Authorization: 'Bearer ' + s.openaiKey },
      { model: s.openaiModel || providers.OPENAI_DEFAULT_MODEL, store: false, input: [{ role: 'user', content }] }, ASK_MS);
    if (j.output_text) return j.output_text;
    return (j.output || []).flatMap((o) => o.content || []).filter((c) => c.type === 'output_text').map((c) => c.text).join('');
  }
  if (step.how === 'openrouter' || step.how === 'compat') {
    const content = [{ type: 'text', text }].concat(image ? [{ type: 'image_url', image_url: { url: dataUrl(image) } }] : []);
    const body = { messages: [{ role: 'user', content: image ? content : text }], max_tokens: maxTokens || 2000 };
    let url, auth;
    if (step.how === 'openrouter') {
      url = 'https://openrouter.ai/api/v1/chat/completions'; auth = s.openrouterKey; body.model = s.openrouterModel;
      // only providers that don't collect what's sent, as for the Agent (agent/providers.js)
      body.provider = s.openrouterZdr ? { data_collection: 'deny', zdr: true } : { data_collection: 'deny' };
    } else {
      const p = providers.COMPAT[step.id];
      url = p.base + '/chat/completions'; auth = s[step.id + 'Key']; body.model = s[step.id + 'Model'] || p.model;
    }
    const j = await postJson(f, url, { Authorization: 'Bearer ' + auth }, body, ASK_MS);
    const m = j.choices && j.choices[0] && j.choices[0].message;
    return (m && m.content) || '';
  }
  if (step.how === 'ollama') {
    const msg = { role: 'user', content: text };
    if (image) msg.images = [image.b64];
    const body = { model: deps.local.model, stream: false, think: false, messages: [msg] };
    if (format) { // a JSON schema the answer must fit (agent/ai-json.js)
      if (text.length > LOCAL_MAX_CHARS) throw new Error('too long for the local model to read in one go');
      Object.assign(body, { format, options: { temperature: 0, num_ctx: LOCAL_CTX, num_predict: LOCAL_ANSWER } });
    }
    const j = await postJson(f, deps.local.url + '/api/chat', {}, body, LOCAL_MS);
    return (j.message && j.message.content) || '';
  }
  throw new Error('unknown');
}

/* one AI's answer, or a "timed out" error once ms have gone by (no ms: its own limit above applies) */
function capped(p, ms) {
  if (!(ms > 0)) return p;
  let t;
  return Promise.race([p, new Promise((_r, reject) => { t = setTimeout(() => reject(new Error('timed out')), ms); })])
    .finally(() => clearTimeout(t));
}

/* {question, image: {mime, b64} | null, history, lane} → {text, via} or {why}
   deps: {fetch, order: the cloud AIs in his order, notReady: ids turned on but not connected, local: {url, model} | null, claudeCli(text, image) → text,
   stepMs: optional shorter wait for each AI, onStep(name): optional, called as each one is asked} */
async function ask(cfg, { question, image, history, lane, maxTokens, plain }, deps) {
  const steps = plan(cfg, { lane, order: deps.order, local: deps.local, image });
  if (!steps.length) {
    return { why: lane === 'local' ? 'Lupa isn’t set up on this computer (Settings → Local model).'
      : image ? 'None of your AI connections on this computer can read a screenshot. Add a Claude, Gemini, OpenAI or OpenRouter key in Settings → AI connections, or switch to Lupa.'
        : 'No AI is connected on this computer (Settings → AI connections).' };
  }
  // plain: the caller wrote the whole prompt itself (agent/home-ask.js), so the screen helper's rules stay off it
  const text = plain ? String(question || '') : promptText(question, history), tried = [], raw = [];
  for (const step of steps) {
    const who = step.id === 'local' ? 'Lupa' : providers.NAMES[step.id] || step.id;
    if (typeof deps.onStep === 'function') { try { deps.onStep(who); } catch (e) {} }
    try {
      const out = String(await capped(callOne(step, cfg, { text, image, maxTokens }, deps), deps.stepMs) || '').trim();
      if (out) return { text: out, via: who };
      tried.push(who + ': no answer');
    } catch (e) {
      const m = String(e && e.message || e);
      tried.push(who + ': ' + plainError(m));
      raw.push(who + ': ' + m.slice(0, 300));
    }
  }
  const out = { why: 'No AI answered. ' + tried.concat(skipped(steps, { image, lane }, deps)).join(' · ') +
    (lane === 'local' ? '' : '. Check Settings → AI connections.') };
  if (raw.length) out.detail = raw.join(' · '); // the providers' own words, for the Agent log only
  return out;
}

/* One question put to Lupa and his cloud AIs, in the order the caller wants. Lupa first keeps it home when it can
   (an EBT receipt); cloudFirst follows his own AI order and falls to Lupa only when none of them gives a usable
   answer (Kitchen). usable(text): false when an answer can't be used (meal ideas with no meal in it), so the other
   side is asked too. → {text, via}; with nobody usable, the last answer given, or the cloud's reasons, for the page to explain */
async function askBoth(cfg, q, deps, { cloudFirst, usable } = {}) {
  const one = (lane) => ask(cfg, Object.assign({}, q, { lane }), deps);
  const good = (r) => !!(r && r.text) && (!usable || usable(r.text));
  const lanes = (cloudFirst ? ['cloud', 'local'] : ['local', 'cloud']).filter((l) => l !== 'local' || deps.local);
  const first = await one(lanes[0]);
  if (good(first) || lanes.length < 2) return first;
  const second = await one(lanes[1]);
  if (good(second)) return second;
  if (second && second.text) return second;
  if (first && first.text) return first;
  return cloudFirst ? first : second; // nobody answered: the cloud's reasons name each AI that was tried
}

/* a provider's error, as a few plain words: no team ids, links or billing boilerplate on the page */
function plainError(m) {
  const s = String(m || '');
  if (/quota|credit|billing|spending limit|insufficient|payment|balance/i.test(s)) return 'out of credits or over its limit';
  if (/rate.?limit|too many requests|\b429\b|overloaded|high demand|\b503\b|unavailable/i.test(s)) return 'busy right now';
  if (/api key|unauthori[sz]ed|invalid.*key|\b401\b|authentication/i.test(s)) return 'key not accepted';
  if (/access denied|forbidden|\b403\b|network settings|region|country/i.test(s)) return 'refused the connection';
  if (/\b410\b|\b404\b|model.*(not found|deprecated|decommissioned|retired|does not exist)/i.test(s)) return 'that model is no longer offered';
  if (/timeout|timed out|abort/i.test(s)) return 'took too long';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN/i.test(s)) return 'couldn’t be reached';
  const first = s.replace(/https?:\/\/\S+/g, '').split(/(?<=[.!?])\s/)[0].trim();
  return (first.length > 80 ? first.slice(0, 77) + '...' : first) || 'no answer';
}

/* the ones in his order that weren't asked, and why, so a "No answer" doesn't hide them.
   deps.notReady: turned on in his order but not connected on this computer (Claude Code signed out…) */
function skipped(steps, { image, lane }, deps) {
  if (lane === 'local') return [];
  const name = (id) => providers.NAMES[id] || id;
  const out = (deps.notReady || []).map((id) => name(id) + (id === 'claude' ? ': Claude Code isn’t signed in on this computer' : ': not connected'));
  const textOnly = image ? (deps.order || []).filter((id) => providers.COMPAT[id] && !steps.some((s) => s.id === id)) : [];
  if (textOnly.length) out.push(textOnly.map(name).join(', ') + ': can’t read a screenshot');
  return out;
}

/* Claude on his Claude Code sign-in (no API key): the picture goes in an empty folder and the CLI may only
   Read it. spawn and exe are handed in; dir is wiped before each run */
function claudeCliRunner({ spawn, exe, env, dir, model }) {
  return (text, image) => new Promise((resolve, reject) => {
    try { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    let prompt = text;
    if (image) {
      const file = 'screen.' + (image.mime === 'image/png' ? 'png' : 'jpg');
      fs.writeFileSync(path.join(dir, file), Buffer.from(image.b64, 'base64'));
      prompt = 'First Read ./' + file + ' in this folder: it is the screenshot.\n\n' + text;
    }
    let out = '', p;
    try {
      p = spawn(exe, ['-p', '--output-format', 'json', '--model', model || 'sonnet', '--max-turns', '3', '--tools', 'Read', '--strict-mcp-config',
        '--allowedTools', 'Read', '--disallowedTools', 'Bash,PowerShell,Write,Edit,NotebookEdit,Agent,WebSearch,WebFetch'], { cwd: dir, windowsHide: true, env });
    } catch (e) { return reject(new Error('could not start Claude Code')); }
    const killer = setTimeout(() => { try { p.kill(); } catch (e) {} }, ASK_MS);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', () => {});
    p.on('error', (e) => { clearTimeout(killer); reject(e); });
    p.stdin.on('error', () => {}); p.stdin.end(prompt);
    p.on('close', () => {
      clearTimeout(killer);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
      let j = null; try { j = JSON.parse(out); } catch (e) {}
      if (j && !j.is_error && typeof j.result === 'string') resolve(j.result);
      else reject(new Error((j && j.result) ? String(j.result).slice(0, 160) : 'Claude Code gave no answer'));
    });
  });
}

module.exports = { ask, askBoth, plan, callOne, capped, promptText, plainError, claudeCliRunner, CLAUDE_API_MODELS }; // callOne: also "Do it" (agent/pc-control.js)
