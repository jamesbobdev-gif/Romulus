const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('tasks:load'),
  loadRestored: () => ipcRenderer.invoke('tasks:restored'),
  hostName: () => ipcRenderer.invoke('app:host'),
  save: (raw) => ipcRenderer.invoke('tasks:save', raw),

  syncGetCfg: () => ipcRenderer.invoke('sync:get-cfg'),
  syncSaveCfg: (cfg) => ipcRenderer.invoke('sync:save-cfg', cfg),
  syncQr: (code) => ipcRenderer.invoke('sync:qr', code),
  syncDeviceInfo: () => ipcRenderer.invoke('sync:device-info'),

  gcalGetCfg: () => ipcRenderer.invoke('gcal:get-cfg'),
  gcalSaveCfg: (cfg) => ipcRenderer.invoke('gcal:save-cfg', cfg),
  gcalSyncNow: () => ipcRenderer.invoke('gcal:sync-now'),
  gcalDeleteEvent: (id, calRef) => ipcRenderer.invoke('gcal:delete-event', id, calRef),
  // calendar accounts (Google, Microsoft, calendar links): where tasks go, which calendars become to-dos
  calOverview: (fresh) => ipcRenderer.invoke('cal:overview', fresh),
  calConnect: (provider, own) => ipcRenderer.invoke('cal:connect', provider, own),
  calAddLink: (url, name) => ipcRenderer.invoke('cal:add-link', url, name),
  calAddCaldav: (opts) => ipcRenderer.invoke('cal:add-caldav', opts),
  calRemove: (id) => ipcRenderer.invoke('cal:remove', id),
  calSetPrefs: (change) => ipcRenderer.invoke('cal:set-prefs', change),
  calSetReceipts: (id, on) => ipcRenderer.invoke('cal:set-receipts', id, on),
  calPull: () => ipcRenderer.invoke('cal:pull'),
  // the Calendar tab: events in a span of days, and the events he makes, moves, changes or deletes there
  calRange: (from, to, view, fresh) => ipcRenderer.invoke('cal:range', from, to, view, fresh),
  calAddEvent: (ref, ev) => ipcRenderer.invoke('cal:add-event', ref, ev),
  calEditEvent: (ref, id, change) => ipcRenderer.invoke('cal:edit-event', ref, id, change),
  calDeleteEvent: (ref, id) => ipcRenderer.invoke('cal:delete-event', ref, id),
  gcalOpenUrl: (url) => ipcRenderer.invoke('gcal:open-url', url),
  onSyncDone: (cb) => ipcRenderer.on('gcal:sync-done', (_event, tasks) => cb(tasks)),
  onAgentWorking: (cb) => ipcRenderer.on('agent:working', (_event, ids) => cb(ids)),
  onAgentResults: (cb) => ipcRenderer.on('agent:results', (_event, updates) => cb(updates)),
  onTasksCompressed: (cb) => ipcRenderer.on('agent:compressed', (_event, items) => cb(items)), // agent/task-compress.js
  onAgentWaiting: (cb) => ipcRenderer.on('agent:waiting', (_event, info) => cb(info)),
  // the mini PC lane: what his own model is doing right now on a task, and whether it's reachable
  onAgentLive: (cb) => ipcRenderer.on('agent:live', (_event, info) => cb(info)),
  // an AI's key expired / sign-in ran out (and when it works again)
  onAgentReconnect: (cb) => ipcRenderer.on('agent:reconnect', (_event, info) => cb(info)),
  onAgentReconnected: (cb) => ipcRenderer.on('agent:reconnected', (_event, info) => cb(info)),
  localStatus: () => ipcRenderer.invoke('local:status'),
  // the local lane's sites: the ones a run reached (remembered as allowed) and the ones it was refused (a to-do asks him)
  onLocalSitesSeen: (cb) => ipcRenderer.on('local:sites-seen', (_event, p) => cb(p)),
  onLocalSiteAsk: (cb) => ipcRenderer.on('local:site-ask', (_event, p) => cb(p)),
  // Local model: any Ollama (this computer by default)
  localGet: () => ipcRenderer.invoke('local:get'),
  localProbe: (url) => ipcRenderer.invoke('local:probe', url),
  localSave: (change) => ipcRenderer.invoke('local:save', change),
  localWorker: (on) => ipcRenderer.invoke('local:worker', on),
  // Set it up for me (agent/ollama-setup.js): start or install Ollama, download a model with progress
  localSetupInfo: () => ipcRenderer.invoke('local:setup-info'),
  localInstall: () => ipcRenderer.invoke('local:install'),
  localPull: (model) => ipcRenderer.invoke('local:pull', model),
  onLocalPullProgress: (cb) => ipcRenderer.on('local:pull-progress', (_event, p) => cb(p)),
  // start at login (main/tray.js), for Settings' setup list
  loginGet: () => ipcRenderer.invoke('app:login-get'),
  loginSet: (on) => ipcRenderer.invoke('app:login-set', !!on),
  // routing: the user's rules changed (reload them), and tasks no rule matched (he picks the lane)
  routingChanged: () => ipcRenderer.invoke('routing:changed'),
  // AI connections: Claude / Gemini / OpenRouter for the Agent lane, in his order
  aiStatus: () => ipcRenderer.invoke('ai:status'),
  aiSave: (change) => ipcRenderer.invoke('ai:save', change),
  aiPasteKey: (text) => ipcRenderer.invoke('ai:paste-key', text), // any AI's key: it works out whose
  aiGeminiInstall: () => ipcRenderer.invoke('ai:gemini-install'),
  aiCodexInstall: () => ipcRenderer.invoke('ai:codex-install'),
  // acct: an extra account's id (claude~2, agent/ai-accounts.js); none = the main account
  aiCodexLogin: (acct) => ipcRenderer.invoke('ai:codex-login', typeof acct === 'string' ? acct : undefined),
  aiOpenRouterCheck: (acct) => ipcRenderer.invoke('ai:openrouter-check', typeof acct === 'string' ? acct : undefined),
  aiOpenRouterConnect: (acct) => ipcRenderer.invoke('ai:openrouter-connect', typeof acct === 'string' ? acct : undefined),
  // more than one account per AI: add one (base: 'claude', 'openai'...) or take one away
  aiAccountAdd: (base, label) => ipcRenderer.invoke('ai:account-add', String(base || ''), String(label || '')),
  aiAccountRemove: (acct) => ipcRenderer.invoke('ai:account-remove', String(acct || '')),
  // the Apps page: the apps the Agent may use (agent/apps.js). Only names and on/off come back, never a token
  appsStatus: () => ipcRenderer.invoke('apps:status'),
  appsConnect: (id) => ipcRenderer.invoke('apps:connect', String(id || '')),
  appsAdd: (url, name, token) => ipcRenderer.invoke('apps:add', String(url || ''), String(name || ''), String(token || '')),
  appsToken: (id, token) => ipcRenderer.invoke('apps:token', String(id || ''), String(token || '')),
  appsShopify: (shop, clientId, secret) => ipcRenderer.invoke('apps:shopify', String(shop || ''), String(clientId || ''), String(secret || '')),
  appsSpotify: (clientId) => ipcRenderer.invoke('apps:spotify', String(clientId || '')),
  appsDisconnect: (id) => ipcRenderer.invoke('apps:disconnect', String(id || '')),
  appsChanges: (id, on) => ipcRenderer.invoke('apps:changes', String(id || ''), !!on),
  appsCode: (id, on) => ipcRenderer.invoke('apps:code', String(id || ''), !!on),
  appsTest: (id) => ipcRenderer.invoke('apps:test', String(id || '')),
  // Claude Code on this computer: install it, sign in, look again, prove it works
  aiClaudeInstall: () => ipcRenderer.invoke('ai:claude-install'),
  aiClaudeLogin: (acct) => ipcRenderer.invoke('ai:claude-login', typeof acct === 'string' ? acct : undefined),
  aiClaudeRefresh: (acct) => ipcRenderer.invoke('ai:claude-refresh', typeof acct === 'string' ? acct : undefined),
  aiClaudeCheck: (acct) => ipcRenderer.invoke('ai:claude-check', typeof acct === 'string' ? acct : undefined),
  aiCompatCheck: (id) => ipcRenderer.invoke('ai:compat-check', id),
  aiModels: (id) => ipcRenderer.invoke('ai:models', id),
  aiUsage: (refresh) => ipcRenderer.invoke('ai:usage', !!refresh),
  aiUsagePeek: () => ipcRenderer.invoke('ai:usage-peek'),
  agentRetry: (ids) => ipcRenderer.invoke('agent:retry', ids),
  // documents from the Agent tab: an answer as a Word file, and files the mini PC's browser downloaded
  saveDoc: (title, text) => ipcRenderer.invoke('doc:save', title, text),
  saveSheet: (title, csv) => ipcRenderer.invoke('sheet:save', title, csv),
  lupaFiles: () => ipcRenderer.invoke('lupa:files'),
  lupaFetch: (name) => ipcRenderer.invoke('lupa:fetch', name),
  lupaRemove: (names) => ipcRenderer.invoke('lupa:remove', names),
  // his files for forms (the resume a job site asks for), on this computer: Settings → About you
  formFiles: () => ipcRenderer.invoke('forms:files'),
  formFileAdd: () => ipcRenderer.invoke('forms:add'),
  formFileRemove: (name) => ipcRenderer.invoke('forms:remove', name),
  // his Link wallet (Stripe): a one-time card for stores where he has none saved (agent/link-wallet.js)
  linkStatus: (opts) => ipcRenderer.invoke('link:status', opts),
  linkConnect: () => ipcRenderer.invoke('link:connect'),
  linkDisconnect: () => ipcRenderer.invoke('link:disconnect'),
  linkSave: (change) => ipcRenderer.invoke('link:save', change),
  linkOpen: (url) => ipcRenderer.invoke('link:open', url),
  onRouteAsk: (cb) => ipcRenderer.on('agent:route-ask', (_event, ids) => cb(ids)),
  openAgentBrowser: () => ipcRenderer.invoke('agent:open-browser'),
  // live view: the agent browser's tabs (each with its localhost socket), and starting it
  livePages: (taskId, where) => ipcRenderer.invoke('live:pages', taskId, where), // where 'lupa': the local model's browser
  liveOpen: (url, taskId) => ipcRenderer.invoke('live:open', url, taskId),
  liveStart: (where) => ipcRenderer.invoke('live:start', where),
  liveRelay: () => ipcRenderer.invoke('live:relay'), // the mini PC's browser over Supabase: which side this is, and the channel
  // course calendar feeds (Blackboard / D2L iCal links) → School list
  // what worked on earlier Agent tasks, for similar ones (Settings: see and delete)
  howtosList: () => ipcRenderer.invoke('howtos:list'),
  howtosDelete: (id) => ipcRenderer.invoke('howtos:delete', id),
  howtosCompact: () => ipcRenderer.invoke('howtos:compact'),
  // what the Agent did in its browser (orders placed, applications sent, mail opened, files uploaded): Settings
  agentActions: () => ipcRenderer.invoke('agent:actions'),
  agentLogTail: () => ipcRenderer.invoke('agent:log'), // the runner's own log, for Settings → What the Agent did
  feedsGet: () => ipcRenderer.invoke('feeds:get'),
  feedsSave: (urls) => ipcRenderer.invoke('feeds:save', urls),
  feedsFetch: () => ipcRenderer.invoke('feeds:fetch'),
  // dates from Gmail → tasks (and so the calendar)
  mailStatus: () => ipcRenderer.invoke('mail:status'),
  mailSetEnabled: (on) => ipcRenderer.invoke('mail:set-enabled', on),
  mailCheck: () => ipcRenderer.invoke('mail:check'),
  // an email the Agent wrote, sent only when he presses Send (agent/mail-send.js)
  mailSendAccounts: () => ipcRenderer.invoke('mail:send-accounts'),
  mailSend: (req) => ipcRenderer.invoke('mail:send', req),
  // has Gemini written back about a call he asked it to make (agent/call-reply.js)
  mailCallReply: (req) => ipcRenderer.invoke('mail:call-reply', req),
  // morning look-ahead: what's coming up that needs doing → Agent tasks waiting on him
  lookAheadStatus: () => ipcRenderer.invoke('lookahead:status'),
  lookAheadSetEnabled: (on) => ipcRenderer.invoke('lookahead:set-enabled', on),
  lookAheadTick: (force) => ipcRenderer.invoke('lookahead:tick', force),
  // triggers: what the armed Agent tasks wait for (an email, a calendar event, a web page) — did any happen?
  triggersTick: () => ipcRenderer.invoke('triggers:tick'),
  // Finance tab (main/finance.js): his bank data through SimpleFIN, read-only, locked behind his passphrase
  financeStatus: () => ipcRenderer.invoke('finance:status'),
  financeSetup: (token, passphrase) => ipcRenderer.invoke('finance:setup', token, passphrase),
  financeUnlock: (passphrase) => ipcRenderer.invoke('finance:unlock', passphrase),
  financeHelloUnlock: () => ipcRenderer.invoke('finance:helloUnlock'),
  financeSetHello: (on) => ipcRenderer.invoke('finance:setHello', on),
  financeLock: () => ipcRenderer.invoke('finance:lock'),
  financeScreen: (on) => ipcRenderer.invoke('finance:screen', on),
  financeData: () => ipcRenderer.invoke('finance:data'),
  financeRefresh: () => ipcRenderer.invoke('finance:refresh'),
  financeForget: () => ipcRenderer.invoke('finance:forget'),
  financeSetKind: (payee, kind) => ipcRenderer.invoke('finance:setKind', payee, kind),
  financeSetEbt: (ebt) => ipcRenderer.invoke('finance:setEbt', ebt),
  financeEbtNow: () => ipcRenderer.invoke('finance:ebtNow'),
  financeSetEbtOn: (on) => ipcRenderer.invoke('finance:setEbtOn', !!on),
  financeEbtReceipt: (pic) => ipcRenderer.invoke('finance:ebtReceipt', pic),
  // the Kitchen tab's Suggest meals (main/kitchen-ai.js): {pantry, recipes, aim} → {meals, via} or {why};
  // {pantry, follow: {meal, talk, said}} → {reply, meal|null, via}, a question or change on one idea
  kitchenIdeas: (req) => ipcRenderer.invoke('kitchen:ideas', req),
  // Home's quick answers (main/home-ask.js): {question, tasks, history} → {text, via}, {task: true} or {why}
  homeAsk: (req) => ipcRenderer.invoke('home:ask', req),
  // while it's asking: the name of the AI it's waiting on now (Lupa, Groq...)
  onKitchenAsking: (cb) => ipcRenderer.on('kitchen:asking', (_event, who) => cb(who)),
  // pantry photos (main/kitchen-ai.js): {mode: 'food'|'meal', image: {mime, b64}, pantry} → {items|meal, used, via} or {why}
  kitchenPhoto: (req) => ipcRenderer.invoke('kitchen:photo', req),
  // Settings: copy AI keys to the phone by QR code (main/phone-ai-code.js)
  aiPhoneChoices: () => ipcRenderer.invoke('ai:phoneChoices'),
  aiPhoneCode: (ids) => ipcRenderer.invoke('ai:phoneCode', ids),
  // a pantry item's picture from its product page (agent/previews.js): url → image url or null
  kitchenPicture: (url) => ipcRenderer.invoke('kitchen:picture', url),
  // the Kitchen tab's Plan your week (main/kitchen-ai.js): {pantry, recipes, aim, plan, slots} → {week, via} or {why}
  kitchenWeek: (req) => ipcRenderer.invoke('kitchen:week', req),
  // a pantry item's picture looked up on Instacart by its name (agent/previews.js): name → image url or null
  kitchenPictureFor: (name) => ipcRenderer.invoke('kitchen:pictureFor', name),
  financeStocks: (force) => ipcRenderer.invoke('finance:stocks', force),
  financePairCode: () => ipcRenderer.invoke('finance:pairCode'),
  financeSharePayload: () => ipcRenderer.invoke('finance:sharePayload'),
  financeSetupFromPair: (text, passphrase) => ipcRenderer.invoke('finance:setupFromPair', text, passphrase),
  financeShareBox: () => ipcRenderer.invoke('finance:shareBox'),
  financeSetupShared: (box, passphrase) => ipcRenderer.invoke('finance:setupShared', box, passphrase),
  financeSync: (rowBox, remote) => ipcRenderer.invoke('finance:sync', rowBox, remote),
  financeAdoptShare: (box, passphrase) => ipcRenderer.invoke('finance:adoptShare', box, passphrase),
  financeBills: () => ipcRenderer.invoke('finance:bills'),
  onFinanceLocked: (cb) => ipcRenderer.on('finance:locked', (_event, why) => cb(why)),
  onFinanceUpdated: (cb) => ipcRenderer.on('finance:updated', (_event, what) => cb(what)),
  // a new version: asks before updating, unless Settings says automatically (main/updater.js)
  updateState: () => ipcRenderer.invoke('update:state'),
  updateAccept: () => ipcRenderer.invoke('update:accept'),
  updateSkip: () => ipcRenderer.invoke('update:skip'),
  updateShared: (doc) => ipcRenderer.invoke('update:shared', doc),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateGetMode: () => ipcRenderer.invoke('update:get-mode'),
  updateSetMode: (m) => ipcRenderer.invoke('update:set-mode', m),
  updateGetEarly: () => ipcRenderer.invoke('update:get-early'),
  updateSetEarly: (on) => ipcRenderer.invoke('update:set-early', !!on),
  onUpdateState: (cb) => ipcRenderer.on('update:state', (_event, s) => cb(s)),
  // Chat apps (main/chat-apps.js): message Romulus from Telegram or Discord; the tokens stay in the main process
  chatAppsStatus: () => ipcRenderer.invoke('chatapps:status'),
  chatAppsConnect: (app, o) => ipcRenderer.invoke('chatapps:connect', app, o),
  chatAppsWaOpen: (rows) => ipcRenderer.invoke('chatapps:waOpen', rows),
  chatAppsSlackManifest: () => ipcRenderer.invoke('chatapps:slackManifest'),
  chatAppsDisconnect: (app) => ipcRenderer.invoke('chatapps:disconnect', app),
  chatAppsSend: (app, text, replyTo) => ipcRenderer.invoke('chatapps:send', app, text, replyTo),
  onChatAppsMessage: (cb) => ipcRenderer.on('chatapps:message', (_event, msg) => cb(msg)),
  onChatAppsChanged: (cb) => ipcRenderer.on('chatapps:changed', () => cb()),
  // Screen time (main/screen-time.js): what he chose on this computer → its status; the minutes recorded since the last ask
  screenTimeSet: (o) => ipcRenderer.invoke('screen:set', o),
  screenTimePause: (v) => ipcRenderer.invoke('screen:pause', !!v),
  screenTimeTake: () => ipcRenderer.invoke('screen:take'),
  onScreenTimeChanged: (cb) => ipcRenderer.on('screen:changed', (_event, s) => cb(s)),
  // Speak on desktop: Windows dictation; partials stream in while listening
  voiceListen: () => ipcRenderer.invoke('voice:listen'),
  voiceStop: () => ipcRenderer.invoke('voice:stop'),
  onVoicePartial: (cb) => { const h = (_event, text) => cb(text); ipcRenderer.on('voice:partial', h); return () => ipcRenderer.removeListener('voice:partial', h); }
});
