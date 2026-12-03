/* Home: "what's in my pantry" answered at once from the Kitchen tab, no AI asked, and drawn as picture tiles like
   the Kitchen tab's own (a picture, the name, the amount), grouped by fridge, freezer and cupboard. A question about
   the fridge or freezer alone shows only that. Tapping a tile opens the Kitchen tab.
   home.js homeSend asks homePantryAsk after the calendar; the entry it saves keeps a copy of what was listed
   (entry.pantry: {place, items: [{id, name, amt, where}]}) and a plain-text answer (entry.text) for the chat so far,
   reading it aloud, and copying. Pictures are looked up by id when drawn, so one found later shows up.
   Anything more than a plain listing ("what can I cook", "am I out of milk") goes on to the quick answer as before.
   Every top-level name starts with homePantry or HOME_PANTRY. */
'use strict';

const HOME_PANTRY_PLACE = /\b(pantry|kitchen|fridge|refrigerator|freezer|cupboards?)\b/i;
const HOME_PANTRY_FOOD = /\b(?:food|groceries)\b/i;
const HOME_PANTRY_OPEN = /^(?:what(?:'s|s| is| are)?|wat|show(?: me)?|list|tell me|which|whats)\b/i;
// more than a listing: the AI answers these
const HOME_PANTRY_NOT = /\b(?:recipes?|cook\w*|make|meals?|dinner|lunch|breakfast|eat|snacks?|expir\w*|low|out of|need|buy|shop\w*|order\w*|old\w*|bad|spoil\w*|healthy|calories|protein|add|remove|put|how (?:much|many)|should|can i|could|missing|left over|leftovers?)\b/i;

/* his words → the place asked about ('all', 'fridge', 'freezer', 'cupboard'), or '' when it is not a plain
   "what food do I have" */
function homePantryAsk(said) {
  const s = String(said || '').trim().replace(/^(?:(?:hey|hi|ok|okay|so|romulus|please)[\s,]+)+/i, '').replace(/[?.!\s]+$/, '');
  if (!s || s.length > 90 || !HOME_PANTRY_OPEN.test(s) || HOME_PANTRY_NOT.test(s)) return '';
  const place = HOME_PANTRY_PLACE.exec(s);
  if (!place && !(HOME_PANTRY_FOOD.test(s) && /\b(?:i|we)\b.*\b(?:have|got)\b/i.test(s))) return '';
  const p = place ? place[1].toLowerCase() : '';
  return p === 'fridge' || p === 'refrigerator' ? 'fridge' : p === 'freezer' ? 'freezer' : /^cupboard/.test(p) ? 'cupboard' : 'all';
}

const HOME_PANTRY_WHERE = { all: 'your pantry', fridge: 'your fridge', freezer: 'your freezer', cupboard: 'your cupboard' };

/* the pantry items for a place → {items: [{id, name, amt, where}], text}. placeOf(item): kitchen.js kPlaceOf;
   amount(item): the amount as words ('' for none) */
function homePantryList(kitchenItems, place, placeOf, amount) {
  const all = (Array.isArray(kitchenItems) ? kitchenItems : []).filter((i) => i && i.name);
  const items = all.map((i) => ({ id: i.id, name: String(i.name).slice(0, 80), amt: amount ? amount(i) : '', where: placeOf ? placeOf(i) : 'cupboard' }))
    .filter((i) => place === 'all' || i.where === place).slice(0, 150);
  const where = HOME_PANTRY_WHERE[place] || HOME_PANTRY_WHERE.all;
  if (!items.length) return { items, text: all.length ? 'Nothing in ' + where + ' right now.' : 'Your pantry is empty. Add food on the Kitchen tab.' };
  const text = 'You have ' + items.length + (items.length === 1 ? ' thing' : ' things') + ' in ' + where + ':\n' +
    items.map((i) => i.name + (i.amt ? ' (' + i.amt + ')' : '')).join(', ');
  return { items, text };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { homePantryAsk, homePantryList };

if (typeof document !== 'undefined') {
  // → the entry fields for his question, or null when it isn't one (or there is no kitchen on this device)
  window.homePantryAnswer = function (said) {
    const place = homePantryAsk(said);
    if (!place || typeof state === 'undefined' || !state.kitchen || typeof kPlaceOf !== 'function') return null;
    const amt = (i) => (i.qty == null ? '' : typeof kFmtQty === 'function' ? kFmtQty(i.qty, i.unit) : String(i.qty) + (i.unit ? ' ' + i.unit : ''));
    const got = homePantryList(state.kitchen.items, place, kPlaceOf, amt);
    return { text: got.text, pantry: { place, items: got.items } };
  };

  // the answer as Romulus's message: a line, then a grid of tiles under each place
  window.homePantryDraw = function (entry) {
    const p = entry.pantry || {}, items = Array.isArray(p.items) ? p.items : [];
    const f = el('div', 'home-from home-answer home-pantry'); f.appendChild(el('span', 'mono', 'Romulus'));
    f.appendChild(el('div', 'home-answer-text', String(entry.text || '').split('\n')[0]));
    const live = {};
    ((state.kitchen && state.kitchen.items) || []).forEach((i) => { if (i && i.id) live[i.id] = i; });
    const places = typeof KITCHEN_PLACES !== 'undefined' ? KITCHEN_PLACES : ['fridge', 'freezer', 'cupboard'];
    const names = typeof KITCHEN_PLACE_NAMES !== 'undefined' ? KITCHEN_PLACE_NAMES : {};
    places.forEach((place) => {
      const group = items.filter((i) => i.where === place);
      if (!group.length) return;
      if (p.place === 'all') f.appendChild(el('div', 'home-pantry-sec', (names[place] || place) + ' · ' + group.length));
      const grid = el('div', 'home-pantry-grid'); f.appendChild(grid);
      group.forEach((i) => {
        const tile = el('button', 'home-pantry-tile'); tile.type = 'button'; tile.title = 'Open the Kitchen tab';
        tile.addEventListener('click', () => { if (typeof switchTab === 'function') switchTab('kitchen'); });
        const pic = el('div', 'home-pantry-pic'), now = live[i.id], src = now && now.image && /^https:\/\//i.test(String(now.image)) ? String(now.image) : '';
        const letter = () => { pic.textContent = i.name.charAt(0).toUpperCase(); };
        if (src) {
          const im = document.createElement('img'); im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer';
          if (typeof attSrc === 'function') attSrc(im, src); else im.src = src; // one he took is encrypted in his storage (att-seal.js)
          im.addEventListener('error', () => { im.remove(); letter(); });
          pic.appendChild(im);
        } else letter();
        tile.appendChild(pic);
        tile.appendChild(el('div', 'home-pantry-name', (now && now.name) || i.name));
        if (i.amt) tile.appendChild(el('div', 'home-pantry-amt', i.amt));
        grid.appendChild(tile);
      });
    });
    return f;
  };
}
