/* Message Romulus from Telegram, Discord, Slack, WhatsApp or iMessage (Settings → Agent → Chat apps). This keeps each bot's token (in
   config.json, encrypted like the other keys, never synced), listens for his messages while the app is open or
   in the tray, and hands them to the page (renderer/js/chat-apps.js), which makes the task and sends the answer
   back through here. The calls themselves are in agent/chat-apps.js.
   Only one chat is ever listened or written to: on Telegram the private chat that sent the 6-digit code shown
   in Settings, on Discord and Slack the direct messages of the user id he typed in. Anyone else who finds the bot gets
   no task and no answer. WhatsApp is the odd one: Meta only delivers to a public web address, so its messages
   come in through the sync server, sealed to a key pair made here (agent/chat-apps.js, the WhatsApp part); the
   page takes the sealed rows and 'chatapps:waOpen' opens them. Sending goes straight to Meta. iMessage has no token at all: on a Mac it reads the Messages
   app's database and sends through the Messages app, for the one address he names. Listening starts when the page first asks for the status, so no message arrives
   before there is a page to take it. */
const api = require('../agent/chat-apps');

let ctx = null; // { readConfig, writeConfig, sendToRenderer, agentLog }
function init(c) { ctx = c; }
const log = (m) => { try { ctx.agentLog('chat apps: ' + m); } catch (e) {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const live = { started: false, tg: { gen: 0, code: '', wrong: 0, error: '' }, dc: { gen: 0, error: '' }, sl: { gen: 0, error: '' }, wa: { error: '' }, im: { gen: 0, error: '', sent: [] } };
const isMac = () => process.platform === 'darwin';
const IM_ACCESS = 'Romulus can’t read your messages yet. Open System Settings, Privacy & Security, Full Disk Access, switch on Romulus, then quit and open Romulus again.';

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
  const t = saved('telegram'), d = saved('discord'), k = saved('slack'), w = saved('whatsapp');
  const i = saved('imessage');
  return {
    mac: isMac(), // iMessage is offered on a Mac only
    imessage: isMac() && i && i.handle ? { bot: 'Messages on this Mac', name: i.handle, linked: true, error: live.im.error } : null,
    telegram: t && t.botToken ? { bot: t.bot || '', linked: !!t.chat, name: t.name || '', code: t.chat ? '' : live.tg.code, error: live.tg.error } : null,
    discord: d && d.botToken ? { bot: d.bot || '', linked: !!d.channel, error: live.dc.error } : null,
    slack: k && k.botToken ? { bot: k.bot || '', name: k.team || '', linked: !!k.channel, error: live.sl.error } : null,
    // for WhatsApp the page registers the address with the sync server and takes the sealed messages, so it
    // gets the hook id, the public key and the two tokens (never Meta's access token or the private key)
    whatsapp: w && w.botToken && w.hookSecret ? Object.assign({ bot: w.bot || '', linked: !!w.linked, signed: !!w.appSecret, error: live.wa.error, hook: w.hook, pub: w.pub }, api.waTokens(w.hookSecret)) : null,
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

/* ── Discord and Slack: his direct messages, read every few seconds ── */
const POLLED = {
  discord: { st: live.dc, name: 'Discord', read: api.dcMessages },
  slack: { st: live.sl, name: 'Slack', read: api.slMessages },
};
async function pollLoop(app) {
  const p = POLLED[app], gen = ++p.st.gen; p.st.error = '';
  while (gen === p.st.gen) {
    const s = saved(app); if (!s || !s.botToken || !s.channel) return;
    let wait = 5000;
    try {
      const got = await p.read(s.botToken, s.channel, s.userId, s.last || null);
      if (gen !== p.st.gen) return;
      got.messages.forEach((m) => toPage(app, m));
      if (got.last && got.last !== s.last) save(app, (x) => (x.botToken ? Object.assign(x, { last: got.last }) : null));
    } catch (e) {
      if (gen !== p.st.gen) return;
      if (e.status === 401) { p.st.error = p.name + ' no longer accepts this bot’s token. Disconnect and paste a new one.'; log(app + ': token refused'); return; }
      wait = e.status === 429 ? Math.min(60000, Math.ceil((Number(e.retryAfter) || 5) * 1000) + 500) : 15000;
    }
    await sleep(wait);
  }
}
const dcLoop = () => pollLoop('discord'), slLoop = () => pollLoop('slack');

/* ── iMessage: the Messages database on this Mac, read every few seconds ── */
async function imLoop() {
  const gen = ++live.im.gen; live.im.error = '';
  while (isMac() && gen === live.im.gen) {
    const s = saved('imessage'); if (!s || !s.handle) return;
    let wait = 4000;
    try {
      const got = await api.imMessages(s.handle, s.last || 0, live.im.sent);
      if (gen !== live.im.gen) return;
      live.im.sent.splice(0, live.im.sent.length, ...got.sent.slice(-30)); live.im.error = ''; // the same list: an answer may be going out right now
      got.messages.forEach((m) => toPage('imessage', m));
      if (got.last !== (s.last || 0)) save('imessage', (x) => (x.handle ? Object.assign(x, { last: got.last }) : null));
    } catch (e) {
      if (gen !== live.im.gen) return;
      const was = live.im.error; live.im.error = e.denied ? IM_ACCESS : '';
      if (live.im.error !== was) { log('imessage: ' + e.message); ctx.sendToRenderer('chatapps:changed'); }
      wait = 30000;
    }
    await sleep(wait);
  }
}

function start() {
  if (live.started) return; live.started = true;
  imLoop().catch((e) => log('imessage stopped: ' + e.message));
  tgLoop().catch((e) => log('telegram stopped: ' + e.message));
  dcLoop().catch((e) => log('discord stopped: ' + e.message));
  slLoop().catch((e) => log('slack stopped: ' + e.message));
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
async function connectSlack(o) {
  const token = String((o && o.token) || '').trim(), userId = String((o && o.userId) || '').trim().toUpperCase();
  if (!api.SL_TOKEN.test(token)) return { error: 'That doesn’t look like the bot token. It starts with xoxb- and is on the app’s Install App page.' };
  if (!api.SL_ID.test(userId)) return { error: 'Your member ID starts with U and looks like U012AB3CD.' };
  let me, channel, hello;
  try { me = await api.slMe(token); } catch (e) { return { error: e.status === 401 ? 'Slack doesn’t know that token. Copy the Bot User OAuth Token again.' : 'Couldn’t reach Slack. Check the connection and try again.' }; }
  try {
    channel = await api.slDm(token, userId);
    hello = await api.slSend(token, channel, 'Connected. Message me here the way you would on Home: I’ll put it on your list, or do it and answer here.');
  } catch (e) {
    return { error: e.code === 'missing_scope' ? 'The Slack app is missing a permission. Make it again from the setup text, install it, and paste the new token.'
      : e.code === 'user_not_found' || e.code === 'users_not_found' ? 'Slack doesn’t know that member ID in this workspace. Copy it again from your profile.'
      : 'Slack wouldn’t let the bot message you (' + (e.code || e.message) + ').' };
  }
  save('slack', () => ({ botToken: token, bot: me.bot, team: me.team, userId, channel, last: hello[hello.length - 1] }));
  slLoop().catch((e) => log('slack stopped: ' + e.message));
  return view();
}
async function connectWhatsApp(o) {
  // his Meta app's secret (App settings, Basic): with it saved, only messages Meta signed are taken as his
  const appSecret = String((o && o.appSecret) || '').trim();
  if (appSecret && !/^[0-9a-f]{32}$/i.test(appSecret)) return { error: 'The app secret is 32 letters and digits, under App settings, Basic, in your Meta app.' };
  if (o && o.secretOnly) {
    if (!appSecret) return { error: 'Paste the app secret first.' };
    save('whatsapp', (x) => (x.botToken ? Object.assign(x, { appSecret }) : null));
    return view();
  }
  const was = (o && o.again && saved('whatsapp')) || {}; // again: only a new access token, the rest as it was
  const token = String((o && o.token) || '').trim(), phoneId = String((o && o.phoneId) || was.phoneId || '').trim(), number = api.waDigits((o && o.number) || was.number);
  if (token.length < 50 || /\s/.test(token)) return { error: 'That doesn’t look like the access token. It is the long line on the API Setup page.' };
  if (!/^\d{8,20}$/.test(phoneId)) return { error: 'The phone number ID is a long number on the API Setup page (not the phone number itself).' };
  if (number.length < 8 || number.length > 15) return { error: 'Type your own WhatsApp number with its country code, like 1 555 123 4567.' };
  let me;
  try { me = await api.waMe(token, phoneId); }
  catch (e) { return { error: e.status === 401 ? 'Meta doesn’t accept that access token. Copy it again from the API Setup page.' : e.status ? 'Meta doesn’t know that phone number ID with this token.' : 'Couldn’t reach Meta. Check the connection and try again.' }; }
  live.wa.error = '';
  // a new token for the same setup (Meta's first one lasts a day) keeps the address he already gave Meta
  save('whatsapp', (x) => Object.assign(x.hook && x.hookSecret && x.key ? x : Object.assign(x, api.waHookNew(), api.waKeys()),
    { botToken: token, phoneId, number, bot: me.number || me.name || 'your WhatsApp number' }, appSecret ? { appSecret } : {}));
  return view();
}
async function connectIMessage(o) {
  if (!isMac()) return { error: 'iMessage only works when Romulus runs on a Mac.' };
  const handle = api.imAddress(o && o.address);
  if (!handle) return { error: 'Type the phone number (with its country code) or the email address you send iMessages from.' };
  let newest;
  try { newest = await api.imNewest(); } catch (e) { return { error: e.denied ? IM_ACCESS : 'Couldn’t read the Messages app’s messages on this Mac (' + e.message + ').' }; }
  try { await api.imSend(handle, 'Connected. Message me here the way you would on Home: I’ll put it on your list, or do it and answer here.', live.im.sent); }
  catch (e) { return { error: 'Messages couldn’t send to that address. Check that Messages is signed in on this Mac, that the address uses iMessage, and that you let Romulus control Messages when macOS asked.' }; }
  save('imessage', () => ({ handle, last: newest }));
  imLoop().catch((e) => log('imessage stopped: ' + e.message));
  return view();
}

module.exports = {
  init, view,
  handlers: {
    'chatapps:status': () => { start(); return view(); },
    'chatapps:connect': (_e, app, o) => (app === 'telegram' ? connectTelegram(o) : app === 'discord' ? connectDiscord(o) : app === 'slack' ? connectSlack(o) : app === 'whatsapp' ? connectWhatsApp(o) : app === 'imessage' ? connectIMessage(o) : { error: 'Unknown app' }),
    // sealed rows the page took from the sync server (wa_take) → opened, and his own messages handed back to the page
    'chatapps:waOpen': (_e, rows) => {
      const s = saved('whatsapp'); if (!s || !s.key) return 0;
      const opened = [];
      (Array.isArray(rows) ? rows : []).slice(0, 200).forEach((env) => { try { opened.push(api.waOpen(s.key, env)); } catch (e) {} }); // sealed to another key: not ours
      const got = api.waRead(opened, s.number, s.seen, s.appSecret || '');
      if (got.messages.length) save('whatsapp', (x) => (x.botToken ? Object.assign(x, { seen: got.seen, linked: true }) : null));
      got.messages.forEach((m) => toPage('whatsapp', m));
      if (got.messages.length && !s.linked) ctx.sendToRenderer('chatapps:changed');
      return got.messages.length;
    },
    // the setup text he pastes into Slack when he makes the app
    'chatapps:slackManifest': () => api.SLACK_MANIFEST,
    'chatapps:disconnect': (_e, app) => {
      if (app === 'telegram') { live.tg.gen++; live.tg.code = ''; live.tg.error = ''; save('telegram', () => null); }
      if (app === 'discord') { live.dc.gen++; live.dc.error = ''; save('discord', () => null); }
      if (app === 'slack') { live.sl.gen++; live.sl.error = ''; save('slack', () => null); }
      if (app === 'whatsapp') { live.wa.error = ''; save('whatsapp', () => null); }
      if (app === 'imessage') { live.im.gen++; live.im.error = ''; live.im.sent = []; save('imessage', () => null); }
      return view();
    },
    // text to his linked chat → {ids} (a long answer is several messages) or {error}
    'chatapps:send': async (_e, app, text, replyTo) => {
      const s = saved(app); const body = String(text || '').slice(0, 12000);
      if (app === 'imessage') {
        if (!isMac() || !s || !s.handle || !body.trim()) return { error: 'not_linked' };
        try { await api.imSend(s.handle, body, live.im.sent); return { ids: [] }; }
        catch (e) { log('imessage: send failed: ' + e.message); return { error: e.message }; }
      }
      if (!s || !s.botToken || !body.trim()) return { error: 'not_linked' };
      try {
        if (app === 'telegram' && s.chat) return { ids: await api.tgSend(s.botToken, s.chat, body, replyTo || null) };
        if (app === 'discord' && s.channel) return { ids: await api.dcSend(s.botToken, s.channel, body, replyTo || null) };
        if (app === 'slack' && s.channel) return { ids: await api.slSend(s.botToken, s.channel, body) };
        if (app === 'whatsapp' && s.linked) return { ids: await api.waSend(s.botToken, s.phoneId, s.number, body, replyTo || null) };
      } catch (e) {
        log(app + ': send failed: ' + e.message);
        if (app === 'whatsapp' && e.status === 401) { live.wa.error = 'Meta no longer accepts the access token (the first one it gives lasts a day). Paste a new one below.'; ctx.sendToRenderer('chatapps:changed'); }
        // gone: WhatsApp only lets a business number write within 24 hours of his last message, so trying again won't help
        return { error: e.message, gone: !!e.closed };
      }
      return { error: 'not_linked' };
    },
  },
};
