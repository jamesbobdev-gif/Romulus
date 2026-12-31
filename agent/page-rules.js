/* Which pages, and which addresses, wait for his yes whatever the button on them is called. The word lists in
   browser-proxy.js know "Place order" and "Delete"; they can't know that "Continue" on a permission page lets an app
   into his account, that a button with no name at a checkout may be the order button, or that opening an address can
   delete something by itself. No state and no page access here: addresses and names in, a reason out.
   agent/agent-browser.js copies this file next to browser-proxy.js. The page patterns are also in
   renderer/js/phone-browser.js and supabase/functions/cloud-agent/server-browser.mjs (test/browser-guards-same.test.js). */
const { hostOf } = require('./util');

// the last step of buying or applying, by the page's address (its path; the host is anyone's)
const CHECKOUT = /check-?out|\/buy\b|payment|\/pay\b|place-?order|\/orders?\b|purchase|\/apply\b|application|\/submit\b|\/(cart|bag|basket)\b|\/contact|\/compose\b|reserv|\/booking|\/donate|\/transfer/i;
const CART = /\/(cart|bag|basket)\b/i; // here Remove and Apply (a coupon) change only the cart; elsewhere Remove takes something away, and Apply sends the form it is on (on a posting it opens it)
const pathOf = (url) => { try { return new URL(String(url || '')).pathname; } catch (e) { return ''; } };
const checkoutPage = (url) => CHECKOUT.test(pathOf(url));
// where he signs in, and where his Google, Microsoft and Apple accounts are kept
const GRANT_HOSTS = ['accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'login.yahoo.com', 'account.proton.me',
  'myaccount.google.com', 'account.microsoft.com', 'account.live.com', 'account.apple.com', 'appleid.apple.com'];
// an app or a device asks to be let into his account: by the address (its path, or the names every such request carries)
const GRANT_PAGE = /\/((\w+[-_])?(oauth\d*|authori[sz](e|ation))|((app|user|oauth|scope|grant)[-_])?consent)([-_.]\w+)?(?=\/|$)|\/(device|devicelogin|deviceauth|activate|pair)\/?$|\/app\/grant(?=\/|$)/i;
const GRANT_QUERY = /[?&]client_id=.*[?&](redirect_uri|response_type|scope)=|[?&](redirect_uri|response_type|scope)=.*[?&]client_id=/i;
// how he signs in, which keys and apps get in, and what he is billed
const SECURITY_PAGE = /\/((\w+[-_])?settings|accounts?|my-?account|profile|preferences|users?|me|admin|console)\/([^/]+\/){0,3}(security|passwords?|passkeys?|([a-z0-9]+[-_]){0,4}(keys?|tokens?)|ssh|gpg|billing|applications|installations|connections|connected-?(apps|accounts)|third-?party|sessions|devices|two-?factor|2fa|mfa|recovery|emails?|phone|credentials|secrets?|webhooks|access|delete|close|deactivate)([-_.][a-z0-9]+)*(?=\/|$)|\/((change|reset|update|forgot|new)[-_]?password|password[-_]?(reset|change|edit)|(api|ssh|deploy)[-_]?keys?|(personal[-_])?(access|api|app)[-_]?tokens?|two[-_]?factor([-_][a-z0-9]+)*|2fa|mfa|passkeys?|app[-_]?passwords?)(?=\/|$)|\/(billing|password|keys|tokens)\/?$/i;
const SETTINGS_PAGE = /\/(\w+[-_])?settings(?=\/|$)/i;
const SAVES = /^(apply|save|update|ok(ay)?|done|enable|disable|turn (on|off))\b/i; // on any settings page these change something
// what stays free to press on those pages: getting out, looking around, a cookie choice
const HARMLESS = /^((go )?back|cancel|close( (dialog|menu|banner|window|pop-?up))?|edit|change|show|view|help|learn more|not now|no|no,? thanks|deny|decline|dismiss|skip|menu|more|search|(next|previous) page|previous|load more|(show|see|view) (more|less|all|details)|expand|collapse|continue reading|read more|filters?|sort( by)?|got it|copy|add to (my )?(cart|bag|basket|list)|use another account|cookie (settings|preferences)|manage cookies|(accept|allow|reject|decline)( all)?( \w+)? cookies|(accept|reject) all)$/i;
// a link there opens another page, so it passes, unless it reads like the button itself
const GO_LINK = /^(allow|accept|i? ?agree|approve|continue|confirm|connect|yes|ok(ay)?|finish|done|enable|disable|turn (on|off)|revoke|remove|disconnect|grant|trust|verify|save|apply)\b/i;

const inHosts = (url, hosts) => { const h = hostOf(url); return !!h && hosts.some((a) => h === a || h.endsWith('.' + a)); };
const decoded = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; /* a stray %: as it stands */ } };
// the path as a site reads it, with the page a one-page app keeps after its # ("#/settings/keys")
function placeOf(url) {
  let u = null; try { u = new URL(String(url || '')); } catch (e) { return ''; /* no address */ }
  return (decoded(u.pathname) + (/^#!?\//.test(u.hash) ? decoded(u.hash.replace(/^#!?/, '')) : '')).replace(/\/{2,}/g, '/');
}
function guardedPage(url) {
  const at = placeOf(url);
  return !!at && (inHosts(url, GRANT_HOSTS) || GRANT_PAGE.test(at) || SECURITY_PAGE.test(at) || GRANT_QUERY.test(String(url)));
}

/* Addresses that act by being opened: a one-click unsubscribe, /account/delete, ?confirm=1. A whole word of the path, never
   one inside a title ("how-to-cancel-a-flight"), and never what was searched for ("?q=cancel subscription"). */
const VERB = '(?:unsubscribe|opt-?out|delete|remove|destroy|deactivate|cancel|confirm|revoke|disconnect|approve)';
const THING = '(?:account|subscription|membership|order|plan|booking|reservation|e-?mail|profile|card|payment|address|access|app|user|member|key|token|item|post|message|file|transfer|all|me|now)s?';
const ACT_WORD = new RegExp('/(?:one-?click(?:[-_]\\w+)?|(?:one-?click[-_])?' + VERB + '|place[-_]?order)(?:\\.\\w+)?(?=/|$)', 'i');
const ACT_PHRASE = new RegExp('/(?:' + VERB + '[-_](?:(?:my|your|the|this)[-_])?' + THING + '|' + THING + '[-_]' + VERB + ')(?:\\.\\w+)?(?=/|$)', 'i');
const ABOUT = /\/(help|support|faqs?|docs|blog|news|articles?|guides?|learn|kb|hc)(?=\/|$)/i; // there a phrase is a page's title
const ACT_KEY = /^(unsubscribe|opt[-_]?out|delete|remove|destroy|deactivate|revoke)$/i;
const ACT_FLAG = /^(confirm(ed)?|cancel|approve)$/i;
const ACT_TOKEN = /^(confirm(ation)?|verif(y|ication)|unsubscribe|opt[-_]?out)[-_]?(token|code|key)$/i;
const DO_KEY = /^(action|act|do|op|cmd|command|_?method|mode|task|event)$/i;
function actsByItself(url, base) {
  let u = null; try { u = new URL(String(url || ''), base || undefined); } catch (e) { return false; /* no address to open */ }
  if (!/^https?:$/.test(u.protocol)) return false;
  const at = placeOf(u.href).replace(/([a-z])([A-Z])/g, '$1-$2');
  // taking something out of the cart changes only the cart: a word that comes after the cart's own part of the address
  // ("/cart/remove/3"), or any address the site itself keeps under its cart. Not one that only ends in "#/cart".
  const acts = (re) => { const i = at.search(re), cart = at.search(CART); return i >= 0 && !(cart >= 0 && cart < i); };
  if (acts(ACT_WORD) || (!ABOUT.test(at) && acts(ACT_PHRASE))) return true;
  if (CART.test(decoded(u.pathname))) return false;
  if (/^(unsubscribe|unsub|opt-?out)\./i.test(u.hostname)) return true;
  for (const [k, v] of u.searchParams)
    if (ACT_KEY.test(k) || ACT_TOKEN.test(k) || (ACT_FLAG.test(k) && /^(1|true|yes|y|on|ok|now|)$/i.test(v)) || (DO_KEY.test(k) && new RegExp('(^|[^a-z])' + VERB, 'i').test(v))) return true;
  return false;
}

const FIELDS = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox', 'listbox', 'slider', 'option']);
const TICKS = new Set(['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio']);
const PRESSES = new Set(['button', 'menuitem', 'tab', 'link']);
const named = (name) => /[\p{L}\p{N}+×−–-]/u.test(name); // an icon font's letter is no name; + and - on an amount are
/* Pressing the thing the page calls `label` ("button Continue") on the page `here`. to: where it leads, for a link;
   checkout: the last pages of an order. → 'acts', 'nameless', 'page', or '' (nothing here waits) */
function pressWaits({ label, here, to, checkout }) {
  if (to && actsByItself(to, here)) return 'acts';
  if (!label) return '';
  const cut = label.indexOf(' '), role = cut < 0 ? label : label.slice(0, cut), name = cut < 0 ? '' : label.slice(cut + 1).trim();
  if (FIELDS.has(role)) return '';
  const link = role === 'link', leads = link && !!to && !/^(#|javascript:)/i.test(to);
  if (checkout && !named(name) && !leads && !TICKS.has(role)) return 'nameless';
  if (guardedPage(here) && !(link ? named(name) && !GO_LINK.test(name) : role === 'tab' || (PRESSES.has(role) && HARMLESS.test(name)))) return 'page';
  return SETTINGS_PAGE.test(placeOf(here)) && SAVES.test(name) ? 'page' : '';
}
/* A whole call. at: {labels, urls} by ref (page-refs.js), here (null: the address could not be read, so it counts as the
   checkout) → {why, what, to} or null */
function callWaits(name, a, at) {
  const label = (ref) => (Object.prototype.hasOwnProperty.call(at.labels, ref) ? at.labels[ref] : '');
  if ((name === 'browser_navigate' || name === 'browser_tabs') && a.url && actsByItself(a.url)) return { why: 'acts', what: String(a.url).slice(0, 80), to: String(a.url) };
  if (name === 'browser_click') {
    const ref = a.target || a.ref, why = pressWaits({ label: label(ref), here: at.here, to: at.urls[ref], checkout: at.here == null || (checkoutPage(at.here) && !CART.test(pathOf(at.here))) });
    return why ? { why, what: label(ref) } : null;
  }
  // a form filled in one go ticks boxes too, and on these pages a tick can be the change itself
  if (name === 'browser_fill_form') for (const f of Array.isArray(a.fields) ? a.fields : []) {
    const l = label(f && (f.target || f.ref));
    if (f && (/^(checkbox|radio)$/.test(f.type) || TICKS.has(l.split(' ')[0])) && guardedPage(at.here)) return { why: 'page', what: l };
  }
  return null;
}
// the words the AI gets
function sayWaits(w, here) {
  const what = '"' + String(w.what).trim().slice(0, 80) + '"';
  if (w.why === 'acts') return 'Not without a yes: ' + what + ' leads to an address that acts by being opened (unsubscribing, cancelling, confirming, deleting). ' + (w.to ? 'Open the site\'s own page for it instead, stop there, and say in your note what it would do.' : 'Say in your note exactly what it would do and ask the user to reply yes.');
  if (w.why === 'nameless') return 'Not without a yes: this button has no name on the page, and this is a checkout or a form\'s last page, so it may be the final step. Use a button the page names, or say in your note where it is and what you expect from it, and ask the user to reply yes.';
  return 'Not without a yes: ' + what + ' is on a page that lets an app in, or changes his account, its security or its billing (' + String(here || '').slice(0, 60) + '). Say in your note exactly what it would do and ask the user to reply yes.';
}

module.exports = { CHECKOUT, CART, pathOf, checkoutPage, GRANT_HOSTS, GRANT_PAGE, GRANT_QUERY, SECURITY_PAGE, SETTINGS_PAGE, SAVES, HARMLESS, GO_LINK, guardedPage, actsByItself, pressWaits, callWaits, sayWaits };
