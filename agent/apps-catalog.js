/* The apps someone can connect for the Agent (the Apps page): each is that company's own hosted MCP server,
   signed in to from the browser (agent/apps-auth.js) and handed to a run as tools (agent/apps-mcp.js).
   An entry: { id, name, url, group, about, match, final?, auth?, tokenHint? }
     id      short, lower case letters and digits: it is the front of every tool name (notion__search)
     match   the words in a task that mean this app (kept tight: a run with app tools has no web)
     final   every change in it waits for his yes (money, databases, and Zapier, which can reach anything)
     auth    'token': this one has no browser sign-in for new clients, he pastes a token made in the app
   Every url here answered with a browser sign-in a new client can register for (checked again 2026-12-01), bar the
   'token' ones. VIA_ZAPIER are apps with no such server yet: they are reached through Zapier once that is connected.
   No Electron here, so the tests can load it. */

const word = (w) => new RegExp('\\b' + w + '\\b', 'i');
const APPS = [
  // notes and documents
  { id: 'notion', name: 'Notion', url: 'https://mcp.notion.com/mcp', group: 'Notes and files', about: 'Pages and databases', match: word('notion') },
  { id: 'evernote', name: 'Evernote', url: 'https://mcp.evernote.com/mcp', group: 'Notes and files', about: 'Notes and notebooks', match: word('evernote') },
  { id: 'dropbox', name: 'Dropbox', url: 'https://mcp.dropbox.com/mcp', group: 'Notes and files', about: 'Files and folders', match: word('dropbox') },
  { id: 'egnyte', name: 'Egnyte', url: 'https://mcp-server.egnyte.com/mcp', group: 'Notes and files', about: 'Company files', match: word('egnyte') },
  { id: 'airtable', name: 'Airtable', url: 'https://mcp.airtable.com/mcp', group: 'Notes and files', about: 'Bases and records', match: word('airtable') },
  // tasks and projects
  { id: 'todoist', name: 'Todoist', url: 'https://ai.todoist.net/mcp', group: 'Tasks and projects', about: 'Tasks and projects', match: word('todoist') },
  { id: 'ticktick', name: 'TickTick', url: 'https://mcp.ticktick.com', group: 'Tasks and projects', about: 'Tasks and lists', match: /\btick ?tick\b/i },
  { id: 'linear', name: 'Linear', url: 'https://mcp.linear.app/mcp', group: 'Tasks and projects', about: 'Issues and projects', match: /\blinear\b(?! (algebra|regression|equations?|functions?|programming))/i },
  { id: 'clickup', name: 'ClickUp', url: 'https://mcp.clickup.com/mcp', group: 'Tasks and projects', about: 'Tasks and docs', match: /\bclick ?up\b/i },
  { id: 'monday', name: 'monday.com', url: 'https://mcp.monday.com/mcp', group: 'Tasks and projects', about: 'Boards and items', match: /\bmonday\.com\b|\bmonday board/i },
  { id: 'atlassian', name: 'Jira and Confluence', url: 'https://mcp.atlassian.com/v1/mcp', group: 'Tasks and projects', about: 'Issues and pages', match: /\b(jira|confluence|atlassian)\b/i },
  // meetings and time
  { id: 'calendly', name: 'Calendly', url: 'https://mcp.calendly.com', group: 'Meetings', about: 'Booking links and meetings', match: word('calendly') },
  { id: 'granola', name: 'Granola', url: 'https://mcp.granola.ai/mcp', group: 'Meetings', about: 'Meeting notes', match: /\bgranola (notes?|meetings?|transcripts?)\b|\bin granola\b/i },
  { id: 'fireflies', name: 'Fireflies', url: 'https://api.fireflies.ai/mcp', group: 'Meetings', about: 'Meeting transcripts', match: /\bfireflies(\.ai)?\b/i },
  // design and sites
  { id: 'canva', name: 'Canva', url: 'https://mcp.canva.com/mcp', group: 'Design and sites', about: 'Designs', match: word('canva') },
  { id: 'miro', name: 'Miro', url: 'https://mcp.miro.com/', group: 'Design and sites', about: 'Boards', match: word('miro') },
  { id: 'gamma', name: 'Gamma', url: 'https://mcp.gamma.app/mcp', group: 'Design and sites', about: 'Decks and documents', match: /\bgamma\.app\b|\bgamma (deck|presentation|doc)|\bin gamma\b/i },
  { id: 'webflow', name: 'Webflow', url: 'https://mcp.webflow.com/mcp', group: 'Design and sites', about: 'Sites and their content', match: word('webflow') },
  { id: 'wix', name: 'Wix', url: 'https://mcp.wix.com/mcp', group: 'Design and sites', about: 'Sites and stores', match: word('wix') },
  { id: 'wordpress', name: 'WordPress.com', url: 'https://public-api.wordpress.com/wpcom/v2/mcp/v1', group: 'Design and sites', about: 'Posts and pages', match: /\bword ?press\b/i },
  // customers and money
  { id: 'attio', name: 'Attio', url: 'https://mcp.attio.com/mcp', group: 'Customers and money', about: 'Contacts and deals', match: word('attio') },
  { id: 'close', name: 'Close', url: 'https://mcp.close.com/mcp', group: 'Customers and money', about: 'Leads and calls', match: /\bclose\.com\b|\bclose crm\b|\bin close\b/i },
  { id: 'intercom', name: 'Intercom', url: 'https://mcp.intercom.com/mcp', group: 'Customers and money', about: 'Customer conversations', match: word('intercom') },
  { id: 'mailchimp', name: 'Mailchimp', url: 'https://mcp.mailchimp.com/mcp', group: 'Customers and money', about: 'Audiences and campaigns', match: /\bmail ?chimp\b/i, final: true },
  { id: 'stripe', name: 'Stripe', url: 'https://mcp.stripe.com', group: 'Customers and money', about: 'Payments and customers', match: word('stripe'), final: true },
  { id: 'paypal', name: 'PayPal', url: 'https://mcp.paypal.com/mcp', group: 'Customers and money', about: 'Invoices and payments', match: /\bpay ?pal\b/i, final: true },
  // building things
  { id: 'github', name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', group: 'Building', about: 'Code, issues and pull requests', match: /\bgit ?hub\b/i,
    auth: 'token', tokenHint: 'A personal access token from github.com → Settings → Developer settings' },
  { id: 'gitlab', name: 'GitLab', url: 'https://gitlab.com/api/v4/mcp', group: 'Building', about: 'Code, issues and merge requests', match: /\bgit ?lab\b/i },
  { id: 'supabase', name: 'Supabase', url: 'https://mcp.supabase.com/mcp', group: 'Building', about: 'Projects and databases', match: word('supabase'), final: true },
  { id: 'neon', name: 'Neon', url: 'https://mcp.neon.tech/mcp', group: 'Building', about: 'Postgres databases', match: /\bneon\.tech\b|\bneon (database|db|postgres|project)/i, final: true },
  { id: 'vercel', name: 'Vercel', url: 'https://mcp.vercel.com', group: 'Building', about: 'Projects and deployments', match: word('vercel'), final: true },
  { id: 'netlify', name: 'Netlify', url: 'https://netlify-mcp.netlify.app/mcp', group: 'Building', about: 'Sites and deploys', match: word('netlify'), final: true },
  { id: 'cloudflare', name: 'Cloudflare', url: 'https://bindings.mcp.cloudflare.com/mcp', group: 'Building', about: 'Workers and storage', match: word('cloudflare'), final: true },
  { id: 'sentry', name: 'Sentry', url: 'https://mcp.sentry.dev/mcp', group: 'Building', about: 'Errors and issues', match: word('sentry') },
  { id: 'posthog', name: 'PostHog', url: 'https://mcp.posthog.com/mcp', group: 'Building', about: 'Product numbers', match: /\bpost ?hog\b/i },
  { id: 'huggingface', name: 'Hugging Face', url: 'https://huggingface.co/mcp', group: 'Building', about: 'Models and datasets', match: /\bhugging ?face\b/i },
  // other
  { id: 'bitly', name: 'Bitly', url: 'https://api-ssl.bitly.com/v4/mcp', group: 'Other', about: 'Short links', match: /\bbit\.?ly\b/i },
  { id: 'zapier', name: 'Zapier', url: 'https://mcp.zapier.com/api/mcp/mcp', group: 'Other', about: 'Reaches thousands of other apps you turn on at zapier.com', match: word('zapier'), final: true },
];

/* Not a company's server: one folder on this computer that he picks (agent/folder-tools.js does the work, inside
   agent/apps-mcp.js). A task gets it when it says "my folder", "the folder", "my files", #folder, or the folder's
   own name followed by "folder" ("the School folder"). */
const FOLDER = { id: 'folder', name: 'Folder on this computer', local: true, group: 'Notes and files',
  about: 'One folder you pick. The Agent can read, sort and write files in it, and nowhere else on this computer. What it reads there goes to the AI doing the task',
  match: /#folder\b|\b(my|the|this|that|work|agent) folder\b|\bmy files\b/i };
/* Not an MCP server either: his Shopify store, through its own Admin API with an app he made at dev.shopify.com
   (agent/shopify-tools.js does the work, inside agent/apps-mcp.js). Kept tight, so a task about buying from
   some Shopify store (Shop Pay, the shopping skill) keeps its web: it has to say it is his store, or name it. */
const SHOP = { id: 'shopify', name: 'Shopify', store: true, auth: 'shopify', group: 'Customers and money',
  about: 'Your own store: products, prices, stock, orders and customers',
  match: /#shopify\b|\b(my|our) (shopify|online) (store|shop)\b|\b(my|our) shopify\b|\bshopify (admin|orders?|products?|inventory|stock|customers?|sales|collections?)\b|\bin shopify\b/i };
/* Nor this: his Spotify, through Spotify's own Web API with an app he made at developer.spotify.com
   (agent/spotify-tools.js does the work, inside agent/apps-mcp.js). Named, or asked to play, skip or queue music. */
const SPOTIFY = { id: 'spotify', name: 'Spotify', music: true, auth: 'spotify', group: 'Music',
  about: 'Play, pause, skip and queue songs, search, and your playlists',
  match: /#spotify\b|#music\b|\bspotify\b|\b(play|put on|queue( up)?|listen to)\b.{0,40}\b(songs?|music|playlists?|album|tracks?|podcast)\b|\b(skip|next|previous|last)( this| the)? (song|track)\b|\b(pause|stop|resume) (the )?(music|song|track)\b|\bwhat('s| is) (this song|playing)\b/i };
// the store's own name or address in a task ("Acme Goods orders", "acme-goods.myshopify.com")
function storeNamed(s, saved) {
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = String((saved && saved.storeName) || '').trim(), handle = String((saved && saved.shop) || '').trim().replace(/\.myshopify\.com$/i, '');
  if (handle && new RegExp('\\b' + esc(handle) + '\\.myshopify\\.com\\b', 'i').test(s)) return true;
  return name.length >= 3 && new RegExp('\\b' + esc(name) + '(\'s|’s)?\\s+(store|shop|orders?|products?|inventory|stock|customers?|sales)\\b', 'i').test(s);
}
// the folder's own name in a task: "<name> folder" or "folder <name>"
function folderNamed(dir, s) {
  const name = String(dir || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop().trim();
  if (name.length < 2) return false;
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^A-Za-z0-9])(' + n + '\\s+folder|folder\\s+' + n + ')(?![A-Za-z0-9])', 'i').test(s);
}

/* No sign-in of their own for a new client yet: with Zapier connected (and the app turned on there), a task that
   names one gets the Zapier tools */
const VIA_ZAPIER = [
  { name: 'Slack', match: word('slack') },
  { name: 'Google Drive', match: /\bgoogle drive\b|\bmy drive\b/i },
  { name: 'Google Docs and Sheets', match: /\bgoogle (docs?|sheets?|slides)\b/i },
  { name: 'Google Tasks', match: /\bgoogle tasks\b/i },
  { name: 'OneDrive', match: /\bone ?drive\b/i },
  { name: 'Microsoft Teams', match: /\b(ms|microsoft) teams\b|\bin teams\b/i },
  { name: 'Microsoft To Do', match: /\bmicrosoft to ?do\b/i },
  { name: 'Discord', match: word('discord') },
  { name: 'Trello', match: word('trello') },
  { name: 'Asana', match: word('asana') },
  { name: 'HubSpot', match: /\bhub ?spot\b/i },
  { name: 'Box', match: /\bbox\.com\b/i },
  { name: 'Shopify', match: word('shopify') },
  { name: 'QuickBooks', match: /\bquick ?books\b/i },
  { name: 'Zoom', match: /\bzoom (meeting|call|link|recording)s?\b/i },
  { name: 'Spotify', match: word('spotify') },
  { name: 'YouTube', match: /\bmy youtube\b|\byoutube (channel|playlist)\b/i },
  { name: 'Telegram', match: word('telegram') },
  { name: 'WhatsApp', match: /\bwhats ?app\b/i },
  { name: 'Figma', match: word('figma') },
  // these two have a server, but it turns away new apps (checked 2026-12-01)
  { name: 'Salesforce', match: word('salesforce') },
  { name: 'Strava', match: word('strava') },
];

const byId = (id) => id === FOLDER.id ? FOLDER : id === SHOP.id ? SHOP : id === SPOTIFY.id ? SPOTIFY : APPS.find((a) => a.id === id) || null;

/* One he added himself by its address (the Apps page → Another app): https only, never this computer or the
   home network. → { id, name, url } or { error } */
function customApp(rawUrl, rawName) {
  let u;
  try { u = new URL(String(rawUrl || '').trim()); } catch (e) { return { error: 'Paste the whole address. It starts with https://' }; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:') return { error: 'The address has to start with https://' };
  if (u.username || u.password) return { error: 'Leave the name and password out of the address' };
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost') || !host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':'))
    return { error: 'That address is on this computer or your own network. Only an app\'s own web address works here' };
  u.hash = '';
  const known = APPS.find((a) => a.url.replace(/\/$/, '') === u.href.replace(/\/$/, ''));
  if (known) return { error: known.name + ' is already in the list above' };
  const id = 'x' + require('crypto').createHash('sha256').update(u.href).digest('hex').slice(0, 8);
  const name = String(rawName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40) || host.replace(/^(www|mcp|api)\./, '');
  return { id, name, url: u.href };
}

// his words on a task: the title and what he last wrote
const textOf = (t) => String((t && t.title) || '') + '\n' + String((t && t.reply) || '');
/* Which connected apps a task names → their ids. connected: { id: {name?} } (config.apps).
   A custom app is named by the name he gave it. An app only Zapier reaches counts as Zapier. */
function wanted(t, connected) {
  const have = connected || {}, s = textOf(t), out = [];
  for (const id of Object.keys(have)) {
    const a = byId(id);
    if (a) { if (a.match.test(s) || (a.local && folderNamed((have[id] || {}).dir, s)) || (a.store && storeNamed(s, have[id]))) out.push(id); continue; }
    const name = String((have[id] || {}).name || '').trim();
    if (name.length >= 3 && new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(s)) out.push(id);
  }
  // Shopify or Spotify connected on its own: it doesn't go through Zapier as well
  if (have.zapier && !out.includes('zapier') && VIA_ZAPIER.some((v) => !(v.name === 'Shopify' && have.shopify) && !(v.name === 'Spotify' && have.spotify) && v.match.test(s))) out.push('zapier');
  return out;
}

module.exports = { APPS, VIA_ZAPIER, FOLDER, SHOP, SPOTIFY, byId, customApp, wanted, folderNamed, storeNamed };
