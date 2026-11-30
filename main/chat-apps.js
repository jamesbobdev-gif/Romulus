/* Message Romulus from Telegram or Discord (Settings → Agent → Chat apps). This keeps each bot's token (in
   config.json, encrypted like the other keys, never synced), listens for his messages while the app is open or
   in the tray, and hands them to the page (renderer/js/chat-apps.js), which makes the task and sends the answer
   back through here. The calls themselves are in agent/chat-apps.js.
   Only one chat is ever listened or written to: on Telegram the private chat that sent the 6-digit code shown
   in Settings, on Discord the direct messages of the user id he typed in. Anyone else who finds the bot gets
   no task and no answer. Listening starts when the page first asks for the status, so no message arrives
   before there is a page to take it. */
const api = require('../agent/chat-apps');

let ctx = null; // { readConfig, writeConfig, sendToRenderer, agentLog }
function init(c) { ctx = c; }
const log = (m) => { try { ctx.agentLog('chat apps: ' + m); } catch (e) {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const live = { started: false, tg: { gen: 0, code: '', wrong: 0, error: '' }, dc: { gen: 0, error: '', invite: '' } };

const saved = (app) => ((ctx.readConfig().chatApps || {})[app]) || null;
// change one app's saved settings: fn gets the current ones (or {}) and returns the new ones, or null to forget them
function save(app, fn) {
  const cfg = ctx.readConfig(); const all = cfg.chatApps || {};
  const next = fn(Object.assign({}, all[app]));
  if (next) all[app] = next; else delete all[app];
  cfg.chatApps = all; ctx.writeConfig(cfg);
}
const toPage = (app, m) => ctx.sendToRenderer('chatapps:message', { app, text: m.text, mid: m.mid, replyTo: m.replyTo, other: !!m.other, at: Date.now() });

// what Settings shows: never a token
function view() {
  const t = saved('telegram'), d = saved('discord');
  return {
    telegram: t && t.botToken ? { bot: t.bot || '', linked: !!t.chat, name: t.name || '', code: t.chat ? '' : live.tg.code, error: live.tg.error } : null,
    discord: d && d.botToken ? { bot: d.bot || '', linked: !!d.channel, error: live.dc.error } : null,
  };
}

/* ── Telegram: one long poll after another ── */
async function tgLoop() {
  const gen = ++live.tg.gen; live.tg.error = '';
  if (!(saved('telegram') || {}).chat && !live.tg.code) live.tg.code = api.pairCode();
  while (gen === live.tg.gen) {
    const s = saved('telegram'); if (!s || !s.botToken) return;
    let got;
    try { got = await api.tgUpdates(s.botToken, s.offset || 0, 25); }
    catch (e) {
      if (gen !== live.tg.gen) return;
      if (e.status === 401 || e.status === 404) { live.tg.error = 'Telegram no longer accepts this bot’s token. Disconnect and paste a new one.'; log('telegram: token refused'); return; }
      await sleep(e.status === 409 ? 30000 : 10000); continue; // 409: something else is reading this bot's messages
    }
    if (gen !== live.tg.gen) return;
    if (!got.next) continue;
    for (const m of got.messages) {
      const now = saved('telegram') || {};
      if (now.chat) { if (m.chat === now.chat && !/^\/start\b/.test(m.text)) toPage('telegram', m); continue; }
      if (m.text === live.tg.code) {
        save('telegram', (x) => Object.assign(x, { chat: m.chat, name: m.from }));
        live.tg.code = ''; live.tg.wrong = 0; log('telegram: chat linked');
        api.tgSend(s.botToken, m.chat, 'Connected. Message me here the way you would on Home: I’ll put it on your list, or do it and answer here.').catch(() => {});
        ctx.sendToRenderer('chatapps:changed');
      } else {
        // ten wrong guesses and the code changes, so it can't be found by trying them all
        if (/^\d{6}$/.test(m.text) && ++live.tg.wrong >= 10) { live.tg.code = api.pairCode(); live.tg.wrong = 0; ctx.sendToRenderer('chatapps:changed'); }
        api.tgSend(s.botToken, m.chat, 'To link this chat, send the 6-digit code shown in Romulus under Settings, Agent, Chat apps.').catch(() => {});
      }
    }
    save('telegram', (x) => (x.botToken ? Object.assign(x, { offset: got.next }) : null));
  }
}

/* ── Discord: his direct messages, read every few seconds ── */
async function dcLoop() {
  const gen = ++live.dc.gen; live.dc.error = '';
  while (gen === live.dc.gen) {
    const s = saved('discord'); if (!s || !s.botToken || !s.channel) return;
    let wait = 5000;
    try {
      const got = await api.dcMessages(s.botToken, s.channel, s.userId, s.last || null);
      if (gen !== live.dc.gen) return;
      got.messages.forEach((m) => toPage('discord', m));
      if (got.last && got.last !== s.last) save('discord', (x) => (x.botToken ? Object.assign(x, { last: got.last }) : null));
    } catch (e) {
      if (gen !== live.dc.gen) return;
      if (e.status === 401) { live.dc.error = 'Discord no longer accepts this bot’s token. Disconnect and paste a new one.'; log('discord: token refused'); return; }
      wait = e.status === 429 ? Math.min(60000, Math.ceil((Number(e.retryAfter) || 5) * 1000) + 500) : 15000;
    }
    await sleep(wait);
  }
}

function start() {
  if (live.started) return; live.started = true;
  tgLoop().catch((e) => log('telegram stopped: ' + e.message));
  dcLoop().catch((e) => log('discord stopped: ' + e.message));
}

async function connectTelegram(o) {
  const token = String((o && o.token) || '').trim();
  if (!api.TG_TOKEN.test(token)) return { error: 'That doesn’t look like a bot token. It is the long line BotFather gives you, like 123456789:AAE...' };
  let me;
  try { me = await api.tgMe(token); } catch (e) { return { error: e.status === 401 || e.status === 404 ? 'Telegram doesn’t know that token. Copy it again from BotFather.' : 'Couldn’t reach Telegram. Check the connection and try again.' }; }
  // a bot set up to post its messages to a web address can't be read from here: turn that off
  try { await fetch('https://api.telegram.org/bot' + token + '/deleteWebhook', { method: 'POST', signal: AbortSignal.timeout(15000) }); } catch (e) {}
  save('telegram', () => ({ botToken: token, bot: me.username }));
  live.tg.code = api.pairCode(); live.tg.wrong = 0;
  tgLoop().catch((e) => log('telegram stopped: ' + e.message));
  return view();
}
async function connectDiscord(o) {
  const token = String((o && o.token) || '').trim(), userId = String((o && o.userId) || '').trim();
  if (token.length < 50 || /\s/.test(token)) return { error: 'That doesn’t look like a bot token. It is on your application’s Bot page, under Reset Token.' };
  if (!api.DC_ID.test(userId)) return { error: 'Your user ID is a long number, like 80351110224678912.' };
  let me, channel, hello;
  try { me = await api.dcMe(token); } catch (e) { return { error: e.status === 401 ? 'Discord doesn’t know that token. Copy it again from the Bot page.' : 'Couldn’t reach Discord. Check the connection and try again.' }; }
  try {
    channel = await api.dcDm(token, userId);
    hello = await api.dcSend(token, channel, 'Connected. Message me here the way you would on Home: I’ll put it on your list, or do it and answer here.');
  } catch (e) {
    return { error: 'Discord wouldn’t let the bot message you. Add the bot to a server you are in, check the user ID, then try again.', invite: api.dcInvite(me.id) };
  }
  save('discord', () => ({ botToken: token, bot: me.username, botId: me.id, userId, channel, last: hello[hello.length - 1] }));
  dcLoop().catch((e) => log('discord stopped: ' + e.message));
  return view();
}

module.exports = {
  init, view,
  handlers: {
    'chatapps:status': () => { start(); return view(); },
    'chatapps:connect': (_e, app, o) => (app === 'telegram' ? connectTelegram(o) : app === 'discord' ? connectDiscord(o) : { error: 'Unknown app' }),
    'chatapps:disconnect': (_e, app) => {
      if (app === 'telegram') { live.tg.gen++; live.tg.code = ''; live.tg.error = ''; save('telegram', () => null); }
      if (app === 'discord') { live.dc.gen++; live.dc.error = ''; save('discord', () => null); }
      return view();
    },
    // text to his linked chat → {ids} (a long answer is several messages) or {error}
    'chatapps:send': async (_e, app, text, replyTo) => {
      const s = saved(app); const body = String(text || '').slice(0, 12000);
      if (!s || !s.botToken || !body.trim()) return { error: 'not_linked' };
      try {
        if (app === 'telegram' && s.chat) return { ids: await api.tgSend(s.botToken, s.chat, body, replyTo || null) };
        if (app === 'discord' && s.channel) return { ids: await api.dcSend(s.botToken, s.channel, body, replyTo || null) };
      } catch (e) { log(app + ': send failed: ' + e.message); return { error: e.message }; }
      return { error: 'not_linked' };
    },
  },
};
