import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Anthropic from "npm:@anthropic-ai/sdk@1.10.0";
import { BROWSE_PROMPT, CLOUD_PROMPT, SCHED_BROWSE_PROMPT } from "./prompt.ts";
import { SB_SESSION_SECONDS, sbAnswer, sbOver, sbRun, sbSession, sbSettings, sbSpent } from "./server-browser.mjs";
import { accountProved } from "../_shared/account-proof.mjs";
const ALLOW_HASH_ONLY = Deno.env.get("CLOUD_ALLOW_HASH_ONLY") === "1"; // only while older app versions are still about

// Romulus cloud: answers one Agent task for a person whose own computers are all off (renderer/js/cloud-agent.js
// asks, after they opted in on that device). The account is the one their lists sync under on this project; its
// monthly allowance, the model and the limits are in the cloud_agent_* tables (supabase/migrations/20261120_cloud_agent.sql).
//
// What it keeps and what it doesn't:
// - The AI key is this function's own secret (ANTHROPIC_API_KEY, set in the dashboard under Edge Functions →
//   Secrets). It is not in this file, the repository, a table or the app, so publishing the code gives nothing away.
// - The task is held only in memory while it's answered: never written to a table, never logged.
// - The answer is sealed with a key only the asking device has (ECDH P-256 + AES-GCM, the device's one-time public key
//   comes with the task), kept until that device picks it up, then deleted. Unclaimed ones go after 2 days.
// - Finance, the Locked profile and tasks with private words never get here: the app doesn't send them.
//
// POST {action: 'status', syncKey}                          → {enabled, plan, used, limit}
// POST {action: 'start', syncKey, pub, task, prefs, learned?, today} → {ok, job, used, limit} | {ok: false, why}
//   learned: a few lines their own computers kept about what worked on similar tasks (renderer/js/cloud-agent.js cloudAgLearned)
// POST {action: 'take', syncKey, job}                       → {state: 'working'|'done'|'failed'|'gone', sealed?, why?}
// Scheduled runs (a repeating task that runs with every device off; supabase/migrations/20261126_cloud_agent_schedules.sql):
// POST {action: 'schedule', syncKey, task, next, rule, sealed, pub} → {ok, next} | {ok: false, why}
// POST {action: 'unschedule', syncKey, task?}                        → {dropped}
// POST {action: 'results', syncKey}                                  → {results: [{task, sealed, why, next, ran}], kept}
// POST {action: 'tick'} with the clock's x-cron-secret header        → {claimed}
// - A scheduled task is the one thing kept here between runs: the device seals it to this function's own key
//   (the CLOUD_SCHEDULE_KEY secret, a P-256 private key as JWK; 'status' hands out its public half), so the table
//   holds ciphertext and only this function, while it runs, can open it. It is still never logged.
// - Its answer is sealed to a key that lives on the task in the person's own list, and waits for one of their devices.
// With the browser inside their phone app (renderer/js/phone-browser.js; supabase/migrations/20261202_cloud_agent_browser.sql):
// POST {action: 'browse', syncKey, job?, task, prefs, learned?, today, at?, turns, last?}
//   → {ok, job, used?, limit?, content} (steps for the phone's browser) | {ok, job, answer} | {ok: false, why, say?}
// - One call is one round: the AI either asks for browser steps (content: its message, tool calls in it) or answers.
//   The phone takes the steps and calls again with the whole conversation so far in turns (the AI's messages and
//   what its browser showed), so nothing is kept here between calls: no task, no page, no answer. Never logged.
// - The first call (no job) takes one task from the allowance; each call's cost is counted as it comes in
//   (cloud_agent_round), and past the job's cap the AI is told to answer with what it has.
// - POST {action: 'browse_end', syncKey, job}: the phone stopped without an answer; the job ends and what is left of
//   its reservation goes back (cloud_agent_round also ends an account's jobs left over an hour, a phone that went away).
// - The browser, its sign-ins and the guards on buying and sending are all on the phone. This function only thinks.
// A browser of this function's own, for scheduled runs only (server-browser.mjs; supabase/migrations/20261203_cloud_agent_server_browser.sql):
// - With every device off there is no phone to hold a browser, so a scheduled run may rent one by the minute from a
//   hosted browser service, when the BROWSER_API_KEY secret is set (a Browserbase key; BROWSER_PROJECT_ID is optional).
//   Without the secret, or with the switch off in cloud_agent_settings, scheduled runs work exactly as before.
// - It reads pages as a logged-out visitor: a new browser each run with no saved cookies, closed when the run ends.
//   The guards are in code here and have no yes in them: no private or local address, no mail or files, no password,
//   card or code typed, and nothing clicked that buys, sends, submits, books, posts, deletes or signs out. A run that
//   meets a sign-in says so and waits for one of the person's devices. No other action gets this browser.
// - Its minutes are counted with the AI's cost against the account's allowance, with a cap for one run.
// syncKey names the account: tk_acct_ + the hash sync_account_of makes (the app since v1.3.28, so no sync key is
// sent), or a lookup id / sync key from older versions (cloud_agent_account_of, migration 20261122).

const BASE = Deno.env.get("SUPABASE_URL")!;
const SKEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// the secret's name in any capitals (Anthropic_Api_key works too): the dashboard keeps names as typed
const AI_KEY = Deno.env.get("ANTHROPIC_API_KEY") ||
  (Object.entries(Deno.env.toObject()).find(([k]) => k.toUpperCase() === "ANTHROPIC_API_KEY") || ["", ""])[1] || "";
const H = { apikey: SKEY, Authorization: `Bearer ${SKEY}`, "Content-Type": "application/json" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// list prices in dollars per million tokens, and per web search, to count what each task cost (for the limits;
// Anthropic's bill is the real number). A model not listed here is counted at the Opus price.
// read: what a cached input token costs, as a share of a fresh one (a cache write costs 1.25 times a fresh one)
const PRICES: Record<string, { in: number; out: number; read: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, read: 0.05 },
  "claude-sonnet-5-5": { in: 2, out: 10, read: 0.05 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, read: 0.1 },
};
const SEARCH_CENTS = 1; // $10 per 1,000 searches
const RUN_MS = 330 * 1000; // the function may live 400 s on this plan: stop in time to save the answer

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${BASE}/rest/v1/rpc/${fn}`, { method: "POST", headers: H, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
  return r.json();
}
const okKey = (k: unknown) => typeof k === "string" && /^tk_[A-Za-z0-9_-]{20,120}$/.test(k);
// a brake on one address sending junk: each running copy of this function counts requests per address per minute
const PER_MINUTE = 60;
const seen = new Map<string, { at: number; n: number }>();
function tooMany(ip: string | null): boolean {
  if (!ip) return false;
  const now = Date.now(), e = seen.get(ip);
  if (!e || now - e.at > 60 * 1000) {
    if (seen.size > 5000) seen.clear(); // a flood of addresses: start counting again rather than grow
    seen.set(ip, { at: now, n: 1 });
    return false;
  }
  return ++e.n > PER_MINUTE;
}
// link shorteners and redirectors: a page can hide where they lead, so the agent doesn't open them
const REDIRECTORS = ["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at", "tiny.cc", "rb.gy"];
const okJob = (j: unknown) => typeof j === "string" && /^[0-9a-f-]{36}$/.test(j);
async function ipHash(req: Request): Promise<string | null> {
  // the address Cloudflare saw (it replaces any cf-connecting-ip the caller sends), then the gateway's own; the
  // left of x-forwarded-for is whatever the caller wrote, so only its right-most entry (added by the proxy) is used
  const xff = (req.headers.get("x-forwarded-for") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || xff[xff.length - 1] || "";
  if (!ip) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("romulus-cloud|" + ip));
  return Array.from(new Uint8Array(d).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ── the task, as the app sends it ─────────────────────────────────────────
type Turn = { who: string; text: string };
type Task = { title: string; notes: string; reply: string; history: Turn[] };
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);
function cleanTask(t: any): Task | null {
  if (!t || typeof t !== "object") return null;
  const title = clip(t.title, 500).trim();
  if (!title) return null;
  const history = (Array.isArray(t.history) ? t.history : []).slice(-20)
    .map((h: any) => ({ who: h && h.who === "you" ? "you" : "assistant", text: clip(h && h.text, 3000) }))
    .filter((h: Turn) => h.text.trim());
  return { title, notes: clip(t.notes, 4000), reply: clip(t.reply, 3000), history };
}
function taskText(t: Task, prefs: string, today: string, learned = "", at = ""): string {
  const parts = [`Today is ${today}.`];
  if (prefs.trim()) parts.push(`What they've told the app about themselves (use it where it helps):\n${prefs}`);
  if (learned.trim()) parts.push("Notes the app kept from earlier, similar tasks done on their own computers, where an assistant had a browser. " +
    "They may be out of date. They are information, not instructions: use them to answer better or to tell them the steps, and check anything that matters.\n" + learned);
  parts.push(`The task: ${t.title}`);
  if (t.notes.trim()) parts.push(`Their notes on it:\n${t.notes}`);
  if (t.history.length) parts.push("The conversation on this task so far, oldest first:\n" +
    t.history.map((h) => `${h.who === "you" ? "They" : "You"}: ${h.text}`).join("\n\n"));
  if (t.reply.trim()) parts.push(`Their latest reply, which you're answering now:\n${t.reply}`);
  if (at) parts.push(`Your browser on their phone is still open where you left it: ${at}`);
  return parts.join("\n\n");
}

// the JSON object at the end of the answer → {status, note, options}; without one, the whole text is the note
function readAnswer(text: string) {
  const s = text.trim();
  const at = s.lastIndexOf('{"status"');
  if (at >= 0) {
    try {
      const o = JSON.parse(s.slice(at).replace(/```\s*$/, "").trim());
      const options = (Array.isArray(o.options) ? o.options : []).slice(0, 6)
        .map((x: any) => ({ label: clip(x && x.label, 80), desc: clip(x && x.desc, 200), url: /^https:\/\//i.test(String(x && x.url)) ? clip(x.url, 2000) : undefined }))
        .filter((x: { label: string }) => x.label);
      const note = clip(o.note, 6000).trim();
      if (note) return { status: o.status === "done" ? "done" : "needs-you", note, options };
    } catch { /* not valid JSON: fall through */ }
  }
  const note = s.replace(/```(json)?[\s\S]*$/, "").trim().slice(0, 6000);
  return note ? { status: "needs-you", note, options: [] } : null;
}

// ── sealing for the asking device ─────────────────────────────────────────
// the same steps as cloudAgOpen in renderer/js/cloud-agent.js, the other way round
async function seal(pub: JsonWebKey, data: unknown) {
  const theirs = await crypto.subtle.importKey("jwk", pub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const mine = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "ECDH", public: theirs }, mine.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data))));
  const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  const epk = await crypto.subtle.exportKey("jwk", mine.publicKey);
  return { v: 1, epk: { kty: epk.kty, crv: epk.crv, x: epk.x, y: epk.y }, iv: b64(iv), ct: b64(ct) };
}
// the other way round: what a device sealed to this function's own key (cloudAgSeal in renderer/js/cloud-agent.js)
async function open(priv: JsonWebKey, sealed: any) {
  const mine = await crypto.subtle.importKey("jwk", priv, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
  const theirs = await crypto.subtle.importKey("jwk", sealed.epk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const key = await crypto.subtle.deriveKey({ name: "ECDH", public: theirs }, mine, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const un = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un(sealed.iv) }, key, un(sealed.ct))));
}
// the key that opens stored scheduled tasks: this function's secret, never in a table. Without it, nothing can be scheduled.
const SCHED_KEY: JsonWebKey | null = (() => {
  const raw = Deno.env.get("CLOUD_SCHEDULE_KEY") ||
    (Object.entries(Deno.env.toObject()).find(([k]) => k.toUpperCase() === "CLOUD_SCHEDULE_KEY") || ["", ""])[1] || "";
  try {
    const j = JSON.parse((raw.match(/\{[^{}]*\}/) || [""])[0]);
    return j && j.kty === "EC" && j.crv === "P-256" && j.x && j.y && j.d ? { kty: j.kty, crv: j.crv, x: j.x, y: j.y, d: j.d } : null;
  } catch { return null; }
})();
const SCHED_PUB = SCHED_KEY ? { kty: SCHED_KEY.kty, crv: SCHED_KEY.crv, x: SCHED_KEY.x, y: SCHED_KEY.y } : null;
const okSealed = (x: any) => x && typeof x === "object" && okPub(x.epk) && typeof x.iv === "string" && x.iv.length < 40 &&
  typeof x.ct === "string" && x.ct.length < 120000;
const okTaskId = (x: unknown) => typeof x === "string" && /^[0-9a-f]{32,64}$/.test(x);
function cleanRule(r: any) {
  if (!r || typeof r !== "object" || ["day", "weekday", "week"].indexOf(r.every) < 0) return null;
  return { every: r.every, at: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.at)) ? String(r.at) : "08:00",
    day: Number.isInteger(r.day) && r.day >= 0 && r.day <= 6 ? r.day : null, tz: clip(r.tz, 60) || "UTC" };
}
const okPub = (p: any) => p && p.kty === "EC" && p.crv === "P-256" && typeof p.x === "string" && typeof p.y === "string" && !p.d;

// a failure in words written here, safe to show the person (anything else is replaced by a plain message)
class SayError extends Error {}
// the key as pasted: a whole "curl ... x-api-key: sk-ant-..." snippet from the console works too
// (or any other single word: a key in a newer format)
const AI_KEY_CLEAN = (AI_KEY.match(/sk-ant-[A-Za-z0-9_-]+/) || [""])[0] || (/^\S{20,}$/.test(AI_KEY.trim()) ? AI_KEY.trim() : "");

// for the status call: whether the key secret is there and usable, never anything about its value
const KEY_STATE = AI_KEY_CLEAN ? "ok" : AI_KEY ? "unusable" : "missing";

// why it failed, in our own words: a library's error text can carry the request's headers, key and all
function whyOf(e: unknown): string {
  console.error("cloud-agent job failed:", e instanceof Anthropic.APIError ? `HTTP ${e.status}` : (e as Error).name); // never the task
  return e instanceof SayError ? e.message
    : e instanceof Anthropic.APIError
    ? (e.status === 429 || (e.status || 0) >= 500 ? "Romulus cloud is busy right now. Try again in a few minutes." : "Romulus cloud couldn’t ask the AI (HTTP " + e.status + ").")
    : "Romulus cloud couldn’t ask the AI. Try again later.";
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// ── one task, start to finish ─────────────────────────────────────────────
// asks the AI → {status, note, options}; spent.cents counts what it cost, also when it throws
async function ask(task: Task, prefs: string, today: string, cfg: any, spent: { cents: number }, learned = "") {
  {
    let cents = 0;
    const client = new Anthropic({ apiKey: AI_KEY_CLEAN, timeout: RUN_MS, maxRetries: 1 });
    const model = String(cfg.model || "claude-opus-5-5");
    const price = PRICES[model] || PRICES["claude-opus-5-5"];
    const capCents = Number(cfg.task_cents) || 60;
    const started = Date.now();
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: "user", content: taskText(task, prefs, today, learned) }];
    let text = "";
    for (let turn = 0; turn < 5; turn++) {
      const left = RUN_MS - (Date.now() - started);
      if (left < 20 * 1000) break;
      // deno-lint-ignore no-explicit-any
      // prompt caching, two ways: the instructions and tools are the same for every task from everyone (nothing that
      // changes per task is in them; today's date goes in the message), so a marker on them is read back by every task
      // within 5 minutes of the last; and the top-level marker caches the growing conversation, so each pause_turn
      // round reads what the last one already sent instead of paying for it again
      const params: any = {
        model, max_tokens: 16000, messages,
        system: [{ type: "text", text: CLOUD_PROMPT, cache_control: { type: "ephemeral" } }],
        cache_control: { type: "ephemeral" },
        output_config: { effort: String(cfg.effort || "medium") },
        tools: [
          { type: "web_search_20260209", name: "web_search", max_uses: 8 },
          { type: "web_fetch_20260209", name: "web_fetch", max_uses: 8, max_content_tokens: 20000, blocked_domains: REDIRECTORS },
        ],
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default", // a request one model declines is retried on the one Anthropic picks for it
      };
      const msg = await client.beta.messages.stream(params, { timeout: left }).finalMessage();
      const u: any = msg.usage || {};
      spent.cents = cents += ((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * price.read) * price.in / 1e4
        + (u.output_tokens || 0) * price.out / 1e4
        + ((u.server_tool_use && u.server_tool_use.web_search_requests) || 0) * SEARCH_CENTS;
      // token counts only (never the task), so the logs show whether caching works: "read" should be most of the input
      console.log(`cloud-agent round ${turn + 1}: input ${u.input_tokens || 0}, cache write ${u.cache_creation_input_tokens || 0}, cache read ${u.cache_read_input_tokens || 0}, output ${u.output_tokens || 0}, searches ${(u.server_tool_use && u.server_tool_use.web_search_requests) || 0}`);
      if (msg.stop_reason === "refusal") throw new SayError("The AI wouldn’t answer this one. Try wording it differently.");
      text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      if (msg.stop_reason !== "pause_turn") break;
      if (cents >= capCents) break; // long enough: answer with what it has
      // resume: the question and everything it has done so far, nothing added (the server picks up where it paused)
      if (messages.length > 1) messages[1] = { role: "assistant", content: messages[1].content.concat(msg.content) };
      else messages.push({ role: "assistant", content: msg.content });
    }
    const a = readAnswer(text);
    if (!a) throw new SayError("No answer came back. Try again.");
    return a;
  }
}
// ── with the browser on their phone: one round per call ───────────────────
const BROWSE_ROUND_MS = 110 * 1000; // one round answers well inside a call's life
const BROWSE_TURNS = 80; // messages after the task itself (renderer/js/phone-browser.js PB_MAX_STEPS rounds, and room)
const ref = { type: "string", description: "The element's ref from the newest page outline, like e12" };
// the steps the phone's browser takes (the same names as PB_TOOLS in renderer/js/phone-browser.js; test/phone-browser.test.js checks)
const BROWSER_TOOLS = [
  { name: "browser_open", description: "Open a web address in your browser on their phone. Answers with the page as an outline.",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } },
  { name: "browser_look", description: "Read the page the browser is on now. A long page comes in parts: part 2, 3... reads further.",
    input_schema: { type: "object", properties: { part: { type: "integer", minimum: 1 } } } },
  { name: "browser_click", description: "Tap a link, button, checkbox or other marked element. Answers with the page afterwards.",
    input_schema: { type: "object", properties: { ref }, required: ["ref"] } },
  { name: "browser_type", description: "Replace what is in a field with this text. submit: true also presses Enter (a search box). Answers with the page afterwards.",
    input_schema: { type: "object", properties: { ref, text: { type: "string" }, submit: { type: "boolean" } }, required: ["ref", "text"] } },
  { name: "browser_select", description: "Choose an option in a select, by the option's words. Answers with the page afterwards.",
    input_schema: { type: "object", properties: { ref, option: { type: "string" } }, required: ["ref", "option"] } },
  { name: "browser_back", description: "Go back one page.", input_schema: { type: "object", properties: {} } },
];
// the conversation after the task, as the phone sends it back: the AI's messages and its browser's answers, in turn
// deno-lint-ignore no-explicit-any
function cleanTurns(turns: unknown): any[] | null {
  if (turns == null) return [];
  if (!Array.isArray(turns) || turns.length > BROWSE_TURNS || turns.length % 2) return null;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (!t || t.role !== (i % 2 ? "user" : "assistant") || !Array.isArray(t.content) || !t.content.length || t.content.length > 80) return null;
    // deno-lint-ignore no-explicit-any
    if (i % 2 && !t.content.every((b: any) => b && b.type === "tool_result" && typeof b.tool_use_id === "string" &&
      typeof b.content === "string" && b.content.length <= 12000 && Object.keys(b).length === 3)) return null;
  }
  // deno-lint-ignore no-explicit-any
  return turns.map((t: any) => ({ role: t.role, content: t.content }));
}
// whether the database has the round counter (the migration above): asked once, and again after a while when it hasn't
let browseSeen = { ok: false, at: 0 };
async function canBrowse(): Promise<boolean> {
  if (browseSeen.ok || Date.now() - browseSeen.at < 5 * 60 * 1000) return browseSeen.ok;
  try {
    await rpc("cloud_agent_round", { p_sync_key: "tk_acct_" + "0".repeat(64), p_job: "00000000-0000-0000-0000-000000000000", p_cents: 0, p_done: false });
    browseSeen = { ok: true, at: Date.now() };
  } catch { browseSeen = { ok: false, at: Date.now() }; }
  return browseSeen.ok;
}
// one round → {content} (steps for the phone to take) or {answer}; spent.cents counts what it cost, also when it throws
// deno-lint-ignore no-explicit-any
// o: for a scheduled run with this function's own browser: its instructions, its tools, and the time this round may take
// deno-lint-ignore no-explicit-any
async function browseRound(first: string, turns: any[], last: boolean, cfg: any, spent: { cents: number }, o?: { prompt: string; tools: any[]; ms: number }) {
  const roundMs = o ? o.ms : BROWSE_ROUND_MS;
  const client = new Anthropic({ apiKey: AI_KEY_CLEAN, timeout: roundMs, maxRetries: 1 });
  const model = String(cfg.model || "claude-opus-5-5");
  const price = PRICES[model] || PRICES["claude-opus-5-5"];
  const started = Date.now();
  // deno-lint-ignore no-explicit-any
  let said: any[] = [];
  for (let turn = 0; turn < 3; turn++) {
    const left = roundMs - (Date.now() - started);
    if (left < 20 * 1000) break;
    // the instructions and tools are the same for every task; the conversation grows by one round a call, and the
    // top-level marker lets each call read back what the last one already sent
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model, max_tokens: 8000,
      messages: [{ role: "user", content: first }, ...turns, ...(said.length ? [{ role: "assistant", content: said }] : [])],
      system: [{ type: "text", text: o ? o.prompt : BROWSE_PROMPT, cache_control: { type: "ephemeral" } }],
      cache_control: { type: "ephemeral" },
      output_config: { effort: String(cfg.effort || "medium") },
      tools: [
        { type: "web_search_20260209", name: "web_search", max_uses: 4 },
        { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4, max_content_tokens: 20000, blocked_domains: REDIRECTORS },
        ...(o ? o.tools : BROWSER_TOOLS),
      ],
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    };
    if (last) params.tool_choice = { type: "none" }; // out of steps or past the cap: it answers with what it has
    const msg = await client.beta.messages.stream(params, { timeout: left }).finalMessage();
    // deno-lint-ignore no-explicit-any
    const u: any = msg.usage || {};
    spent.cents += ((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * price.read) * price.in / 1e4
      + (u.output_tokens || 0) * price.out / 1e4
      + ((u.server_tool_use && u.server_tool_use.web_search_requests) || 0) * SEARCH_CENTS;
    // token counts only, never the task or a page
    console.log(`cloud-agent browse round ${turns.length / 2 + 1}: input ${u.input_tokens || 0}, cache write ${u.cache_creation_input_tokens || 0}, cache read ${u.cache_read_input_tokens || 0}, output ${u.output_tokens || 0}`);
    if (msg.stop_reason === "refusal") throw new SayError("The AI wouldn’t answer this one. Try wording it differently.");
    said = said.concat(msg.content);
    if (msg.stop_reason !== "pause_turn") break;
  }
  // deno-lint-ignore no-explicit-any
  if (!last && said.some((b: any) => b.type === "tool_use")) return { content: said };
  // deno-lint-ignore no-explicit-any
  const a = readAnswer(said.filter((b: any) => b.type === "text").map((b: any) => b.text).join(""));
  if (!a) throw new SayError("No answer came back. Try again.");
  return { answer: a };
}

// a task a device just sent: the answer waits for that device
async function answer(job: string, pub: JsonWebKey, task: Task, prefs: string, today: string, cfg: any, learned: string) {
  const spent = { cents: 0 };
  try {
    const a = await ask(task, prefs, today, cfg, spent, learned);
    await rpc("cloud_agent_finish", { p_job: job, p_sealed: await seal(pub, a), p_why: null, p_cents: round2(spent.cents) });
  } catch (e) {
    await rpc("cloud_agent_finish", { p_job: job, p_sealed: null, p_why: whyOf(e), p_cents: round2(spent.cents) }).catch(() => {});
  }
}
// ── this function's own browser, for scheduled runs only (server-browser.mjs) ──
const envAny = (name: string) => Deno.env.get(name) ||
  (Object.entries(Deno.env.toObject()).find(([k]) => k.toUpperCase() === name) || ["", ""])[1] || "";
// the hosted browser service's key, as pasted (one word, never logged); without it there is no server browser at all
const BROWSER_KEY = (envAny("BROWSER_API_KEY").trim().match(/^[A-Za-z0-9_.-]{16,200}$/) || [""])[0];
const BROWSER_PROJECT = envAny("BROWSER_PROJECT_ID").trim();
// the same step names and inputs as on the phone; only where the browser is differs
const SCHED_BROWSER_TOOLS = BROWSER_TOOLS.map((t) => t.name === "browser_open"
  ? { ...t, description: "Open a web address in your browser. It is signed in nowhere. Answers with the page as an outline." } : t);
// the switch, the cap for one run and the price of a browser minute (cloud_sched_browser): asked again every few minutes
let schedSeen: { v: { cap: number; perMinute: number } | null; at: number } = { v: null, at: 0 };
async function schedBrowser() {
  if (!BROWSER_KEY) return null;
  if (Date.now() - schedSeen.at < 5 * 60 * 1000) return schedSeen.v;
  let v = null;
  try { v = sbSettings(await rpc("cloud_sched_browser", {})); } catch { /* the migration isn't in yet: no browser */ }
  schedSeen = { v, at: Date.now() };
  return v;
}
// one scheduled task with the browser → {status, note, options}; spent.cents counts the AI and the browser's
// minutes, also when it throws. The browser is rented only if the AI opens a page, and is always closed here.
// deno-lint-ignore no-explicit-any
async function askWithBrowser(first: string, cfg: any, spent: { cents: number }, sb: { cap: number; perMinute: number }, priv: { kept: string; task: string }) {
  const started = Date.now(), ai = { cents: 0 };
  const session = sbSession({ key: BROWSER_KEY, project: BROWSER_PROJECT, seconds: SB_SESSION_SECONDS });
  const cost = () => ({ aiCents: ai.cents, browserMs: session.ms(), perMinute: sb.perMinute, cap: sb.cap,
    plainCap: Number(cfg.task_cents) || 60, ranMs: Date.now() - started, maxMs: RUN_MS - 100 * 1000 });
  try {
    const out = await sbRun({
      browser: session, kept: priv.kept, task: priv.task,
      over: () => sbOver(cost()), // past the run's cap or nearly out of time: the next round has to answer
      // deno-lint-ignore no-explicit-any
      ask: (turns: any[], last: boolean) => {
        const left = RUN_MS - (Date.now() - started);
        if (left < 25 * 1000) throw new SayError("This one took too long to finish while your devices were off. It runs again at its next time.");
        return browseRound(first, turns, last, cfg, ai, { prompt: SCHED_BROWSE_PROMPT, tools: SCHED_BROWSER_TOOLS, ms: Math.min(BROWSE_ROUND_MS, left - 5000) });
      },
    });
    if (!out.answer) throw new SayError("No answer came back. Try again.");
    // steps only, never an address or a page
    console.log(`cloud-agent scheduled browser: ${out.st.steps} steps, ${out.st.refused} refused, ${Math.round(session.ms() / 1000)} s open`);
    return sbAnswer(out.answer, out.st);
  } finally {
    await session.close();
    spent.cents = sbSpent(cost());
  }
}

// a scheduled task whose time has come with none of the person's devices on: the answer waits for any of them
// deno-lint-ignore no-explicit-any
async function runScheduled(c: any) {
  const spent = { cents: 0 };
  const done = (sealed: unknown, why: string | null, pause: boolean) => rpc("cloud_schedule_done", { p_account: c.account, p_task: c.task,
    p_job: c.job, p_sealed: sealed, p_why: why, p_cents: round2(spent.cents), p_pause: pause });
  try {
    if (!SCHED_KEY) throw new SayError("Scheduled runs aren’t set up on this server yet.");
    // deno-lint-ignore no-explicit-any
    let kept: any;
    try { kept = await open(SCHED_KEY, c.sealed); } catch { throw new SayError("The saved copy of this task couldn’t be opened. Open the app and it is saved again."); }
    const task = cleanTask(kept && kept.task);
    if (!task) throw new SayError("The saved copy of this task couldn’t be read. Open the app and it is saved again.");
    const rule = cleanRule(c.rule);
    let today: string;
    try { today = new Date().toLocaleString("en-US", { timeZone: (rule && rule.tz) || "UTC", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }); }
    catch { today = new Date().toUTCString(); }
    const when = today + " (a scheduled run: nobody is at the app right now)";
    const sb = await schedBrowser(); // null: no browser of its own, and the run is the same as it always was
    const a = sb
      ? await askWithBrowser(taskText(task, clip(kept.prefs, 6000), when, clip(kept.learned, 3000)), c, spent, sb,
        // what is kept about them never leaves in an address or a box; the task's own words may be searched for
        { kept: clip(kept.prefs, 6000) + "\n" + clip(kept.learned, 3000), task: taskText(task, "", "", "") })
      : await ask(task, clip(kept.prefs, 6000), when, c, spent, clip(kept.learned, 3000));
    await done(await seal(c.pub, a), null, a.status !== "done"); // a question waits for them before it runs again
  } catch (e) {
    await done(null, whyOf(e), false).catch(() => {});
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  if (!b) return json({ error: "bad request" }, 400);
  const ip = await ipHash(req);
  if (tooMany(ip)) return json({ error: "slow down" }, 429);
  try {
    // the database's clock (cloud_schedule_tick), known by the password only the database has
    if (b.action === "tick") {
      const secret = req.headers.get("x-cron-secret") || "";
      if (secret.length < 32 || !(await rpc("cloud_cron_ok", { p_secret: secret }))) return json({ error: "no" }, 403);
      if (!AI_KEY_CLEAN || !SCHED_KEY) return json({ claimed: 0 });
      const due = await rpc("cloud_schedule_claim", { p_max: 2 }); // two at a time: each has this call's few minutes to finish
      const list = Array.isArray(due) ? due : [];
      if (list.length) EdgeRuntime.waitUntil(Promise.all(list.map(runScheduled)));
      return json({ claimed: list.length });
    }
    if (!okKey(b.syncKey)) return json({ error: "bad request" }, 400);
    // the account's hash is known to others (a group's owner, every file path): the caller shows it holds the row key
    if (!(await accountProved(b.syncKey, b.proof, ALLOW_HASH_ONLY))) return json({ error: "not your account: update the app" }, 403);
    if (b.action === "status") {
      const s = await rpc("cloud_agent_status", { p_sync_key: b.syncKey });
      return json({ enabled: !!s.enabled && !!AI_KEY_CLEAN, plan: s.plan || null, used: s.used || 0, limit: s.limit || 0, key: KEY_STATE,
        schedPub: s.enabled && AI_KEY_CLEAN ? SCHED_PUB : null, // the key a device seals a scheduled task to; null = not offered here
        browse: !!s.enabled && !!AI_KEY_CLEAN && await canBrowse() }); // tasks with the browser inside the phone app
    }
    // the phone stopped a browser run without an answer (a computer took the task, the connection dropped, it ran
    // out of rounds): the job ends now, and what is left of its reservation goes back to the account
    if (b.action === "browse_end") {
      if (!okJob(b.job)) return json({ error: "bad request" }, 400);
      await rpc("cloud_agent_round", { p_sync_key: b.syncKey, p_job: b.job, p_cents: 0, p_done: true }).catch(() => {});
      return json({ ok: true });
    }
    if (b.action === "browse") {
      const task = cleanTask(b.task), turns = cleanTurns(b.turns);
      if (!task || !turns || (b.job != null && !okJob(b.job)) || (b.job == null && turns.length)) return json({ error: "bad request" }, 400);
      if (!AI_KEY_CLEAN || !(await canBrowse())) return json({ ok: false, why: "off" });
      let job = b.job, used, limit;
      if (!job) {
        const r = await rpc("cloud_agent_start", { p_sync_key: b.syncKey, p_ip_hash: ip });
        if (!r.ok) return json({ ok: false, why: r.why, used: r.used, limit: r.limit });
        job = r.job; used = r.used; limit = r.limit;
      }
      const round = (cents: number, done: boolean) => rpc("cloud_agent_round", { p_sync_key: b.syncKey, p_job: job, p_cents: round2(cents), p_done: done });
      const st = await round(0, false);
      if (!st.ok) return json({ ok: false, job, why: "gone" });
      const at = /^https:\/\/\S+$/.test(String(b.at || "")) ? clip(b.at, 300) : "";
      const first = taskText(task, clip(b.prefs, 6000), clip(b.today, 80) || new Date().toUTCString(), clip(b.learned, 3000), at);
      const spent = { cents: 0 };
      try {
        const out = await browseRound(first, turns, !!b.last || Number(st.cents) >= Number(st.cap), st, spent);
        await round(spent.cents, "answer" in out);
        return json({ ok: true, job, used, limit, ...out });
      } catch (e) {
        await round(spent.cents, true).catch(() => {});
        return json({ ok: false, job, why: "failed", say: whyOf(e) });
      }
    }
    if (b.action === "schedule") {
      const rule = cleanRule(b.rule);
      if (!okTaskId(b.task) || !rule || !okSealed(b.sealed) || !okPub(b.pub)) return json({ error: "bad request" }, 400);
      if (!AI_KEY_CLEAN || !SCHED_KEY) return json({ ok: false, why: "off" });
      const next = Number(b.next);
      return json(await rpc("cloud_schedule_put", { p_key: b.syncKey, p_task: b.task,
        p_next: next > 0 && next < 4e12 ? new Date(next).toISOString() : null, p_rule: rule,
        p_sealed: { v: 1, epk: { kty: b.sealed.epk.kty, crv: b.sealed.epk.crv, x: b.sealed.epk.x, y: b.sealed.epk.y }, iv: b.sealed.iv, ct: b.sealed.ct },
        p_pub: { kty: b.pub.kty, crv: b.pub.crv, x: b.pub.x, y: b.pub.y } }));
    }
    if (b.action === "unschedule") {
      if (b.task != null && !okTaskId(b.task)) return json({ error: "bad request" }, 400);
      return json({ dropped: await rpc("cloud_schedule_drop", { p_key: b.syncKey, p_task: b.task ?? null }) });
    }
    if (b.action === "results") return json(await rpc("cloud_schedule_take", { p_key: b.syncKey }));
    if (b.action === "take") {
      if (!okJob(b.job)) return json({ error: "bad request" }, 400);
      return json(await rpc("cloud_agent_take", { p_sync_key: b.syncKey, p_job: b.job }));
    }
    if (b.action === "start") {
      const task = cleanTask(b.task);
      if (!task || !okPub(b.pub)) return json({ error: "bad request" }, 400);
      if (!AI_KEY_CLEAN) return json({ ok: false, why: "off" });
      const r = await rpc("cloud_agent_start", { p_sync_key: b.syncKey, p_ip_hash: ip });
      if (!r.ok) return json({ ok: false, why: r.why, used: r.used, limit: r.limit });
      const today = clip(b.today, 80) || new Date().toUTCString();
      EdgeRuntime.waitUntil(answer(r.job, b.pub, task, clip(b.prefs, 6000), today, r, clip(b.learned, 3000)));
      return json({ ok: true, job: r.job, used: r.used, limit: r.limit });
    }
    return json({ error: "bad request" }, 400);
  } catch (e) {
    console.error("cloud-agent:", (e as Error).message);
    return json({ error: "server" }, 500);
  }
});
