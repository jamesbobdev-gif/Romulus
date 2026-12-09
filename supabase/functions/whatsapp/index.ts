import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Where WhatsApp (Meta's Cloud API) delivers the messages someone sends to their own Romulus number. Meta only
// delivers to a public web address, so this is the one chat app whose messages pass through the server; the
// computer reads Telegram, Discord and Slack itself.
//
// The address is .../functions/v1/whatsapp?h=<hook>: the hook id is made on the person's computer and
// registered with their account (wa_register, supabase/migrations/20261201_whatsapp.sql). Two calls come here:
//   GET   Meta's hello when the address is saved in the Meta app: it sends the verify token the computer made;
//         when its hash matches the one registered, the challenge is echoed back.
//   POST  messages. Each one is cut down to who sent it, its id, its words and the message it replies to,
//         sealed to the computer's public key, and stored (wa_put). The words are in this function's memory
//         for that moment only: the database holds ciphertext, and only that computer's private key opens it
//         (agent/chat-apps.js waOpen). Delivery receipts and everything that is not a message are dropped.
//
// Sealing: an ECDH P-256 key pair made for the one message, HKDF-SHA256 (salt 'romulus-wa-v1', info 'wa') over
// the shared secret, AES-256-GCM; {epk, iv, ct} in base64, the tag at the end of ct.
// Deploy with JWT verification off: Meta calls it with no key. The hook id (144 random bits) is the check.

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const HOOK = /^[A-Za-z0-9_-]{20,64}$/;
const enc = new TextEncoder();
const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

const b64 = (b: Uint8Array) => { let s = ""; b.forEach((x) => { s += String.fromCharCode(x); }); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

async function seal(pubkey: string, obj: unknown) {
  const theirs = await crypto.subtle.importKey("raw", unb64(pubkey), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const mine = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256);
  const hk = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const aes = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("romulus-wa-v1"), info: enc.encode("wa") },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(JSON.stringify(obj))));
  const epk = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  return { epk: b64(epk), iv: b64(iv), ct: b64(ct) };
}

// Meta's delivery → the messages in it, each cut down to what the computer needs
// deno-lint-ignore no-explicit-any
function messagesOf(body: any) {
  const out: { from: string; id: string; text: string; ctx: string | null; at: number }[] = [];
  for (const entry of (body && Array.isArray(body.entry) ? body.entry : [])) {
    for (const change of (entry && Array.isArray(entry.changes) ? entry.changes : [])) {
      const v = change && change.field === "messages" && change.value;
      for (const m of (v && Array.isArray(v.messages) ? v.messages : [])) {
        if (!m || typeof m.id !== "string" || typeof m.from !== "string") continue;
        const words = m.type === "text" && m.text && typeof m.text.body === "string" ? m.text.body.slice(0, 4000) : "";
        out.push({ from: m.from.slice(0, 32), id: m.id.slice(0, 200), text: words, ctx: m.context && typeof m.context.id === "string" ? m.context.id.slice(0, 200) : null, at: Number(m.timestamp) || 0 });
      }
    }
  }
  return out.slice(0, 20);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const hook = url.searchParams.get("h") || "";
  if (!HOOK.test(hook)) return text("not found", 404);
  const { data, error } = await db.rpc("wa_hook", { p_hook: hook });
  if (error) return text("server", 500);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.pubkey) return text("not found", 404);

  if (req.method === "GET") {
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (url.searchParams.get("hub.mode") !== "subscribe" || !token || token.length > 200 || (await sha256(token)) !== row.verify_hash) return text("forbidden", 403);
    return text(challenge.slice(0, 200));
  }
  if (req.method !== "POST") return text("method not allowed", 405);
  const raw = await req.text();
  if (raw.length > 200000) return text("too large", 413);
  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try { body = JSON.parse(raw); } catch (_e) { return text("bad json", 400); }
  // Meta signs each delivery with the app's secret (X-Hub-Signature-256). That secret never comes here: the
  // signature and the exact words it was made over ride along inside the seal, and the computer, which holds the
  // secret, checks them (agent/chat-apps.js waSigned). Someone who learned the address can then post all they like:
  // without the secret nothing they send is taken as his.
  const sig = (req.headers.get("x-hub-signature-256") || "").slice(0, 100);
  const proof = sig && raw.length <= 6000 ? { sig, raw } : {};
  for (const m of messagesOf(body)) {
    try { await db.rpc("wa_put", { p_hook: hook, p_env: await seal(row.pubkey, Object.assign({}, m, proof)) }); } catch (_e) { /* one bad message doesn't stop the rest */ }
  }
  return text("ok"); // always, once the address is known: Meta sends again and again otherwise
});
