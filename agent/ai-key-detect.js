/* Which AI an API key belongs to, from its shape, so Settings needs only one box: paste any key and it is
   saved under the right AI and switched on. Finds the key inside whatever was pasted (a curl line from a
   console, "KEY=...", quotes). No Electron here, so it can be tested on its own. */

// most specific first: sk-ant- and sk-or- before OpenAI's plain sk-
const SHAPES = [
  { id: 'claude', field: 'anthropicKey', re: /sk-ant-api\d*-[A-Za-z0-9_-]{20,}/ },
  { id: 'openrouter', field: 'openrouterKey', re: /sk-or-(?:v\d+-)?[A-Za-z0-9_-]{20,}/ },
  { id: 'xai', field: 'xaiKey', re: /xai-[A-Za-z0-9_-]{20,}/ },
  { id: 'groq', field: 'groqKey', re: /gsk_[A-Za-z0-9]{20,}/ },
  { id: 'nvidia', field: 'nvidiaKey', re: /nvapi-[A-Za-z0-9_-]{20,}/ },
  { id: 'gemini', field: 'geminiKey', re: /AIza[A-Za-z0-9_-]{30,}/ },
  { id: 'openai', field: 'openaiKey', re: /sk-(?!ant-|or-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/ },
];

/* text → {id, field, key} or {error}. Cloudflare needs two pieces: the account ID (32 hex) and an API token */
function detectKey(text) {
  const t = String(text || '').trim();
  if (!t) return { error: 'nothing pasted' };
  if (/sk-ant-oat/.test(t)) return { error: 'that is a Claude sign-in token, not an API key: use Sign in to Claude, or make a key at console.anthropic.com' };
  for (const s of SHAPES) { const m = t.match(s.re); if (m) return { id: s.id, field: s.field, key: m[0] }; }
  const acct = t.match(/\b[0-9a-f]{32}\b/i);
  const token = t.replace(acct ? acct[0] : '', ' ').match(/\b[A-Za-z0-9_-]{40}\b/);
  if (acct && token) return { id: 'cloudflare', field: 'cloudflareKey', key: acct[0] + ' ' + token[0] };
  if (acct || token) return { error: 'looks like Cloudflare: paste the account ID and the API token together, with a space between' };
  return { error: 'not a key Romulus knows. It takes keys from Claude, ChatGPT (OpenAI), Gemini, OpenRouter, Grok, Groq, Cloudflare and NVIDIA' };
}

module.exports = { detectKey };
