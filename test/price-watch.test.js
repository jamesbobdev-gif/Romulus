// Price watches: reading a product page's price, deciding what counts as a drop, and the trigger that holds one.
const test = require('node:test');
const assert = require('node:assert');
const pw = require('../agent/price-watch');
const triggers = require('../agent/triggers');

test('prices in the ways pages write them', () => {
  assert.strictEqual(pw.parsePrice('$1,299.99'), 1299.99);
  assert.strictEqual(pw.parsePrice('1.299,99 €'), 1299.99);
  assert.strictEqual(pw.parsePrice(12.5), 12.5);
  assert.strictEqual(pw.parsePrice('39'), 39);
  for (const bad of ['', 'free', 0, -3, null, 'N/A']) assert.strictEqual(pw.parsePrice(bad), null, String(bad));
});

test('the price comes off what the page states for machines', () => {
  const ld = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Mug","offers":{"@type":"Offer","price":"14.99","priceCurrency":"USD"}}</script>';
  assert.deepStrictEqual(pw.readPrice(ld, 'https://shop.example.com/mug'), { price: 14.99, currency: 'USD', how: 'page' });
  const graph = '<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":"Product","offers":[{"@type":"AggregateOffer","lowPrice":22,"priceCurrency":"USD"}]}]}</script>';
  assert.strictEqual(pw.readPrice(graph, 'https://shop.example.com/x').price, 22);
  const meta = '<meta property="product:price:amount" content="49.50"><meta property="product:price:currency" content="CAD">';
  assert.deepStrictEqual(pw.readPrice(meta, 'https://shop.example.com/x'), { price: 49.5, currency: 'CAD', how: 'page' });
  assert.strictEqual(pw.readPrice('<span itemprop="price" content="8.00">$8</span>', 'https://a.example.com/').price, 8);
  assert.strictEqual(pw.readPrice('<script>{"currentPrice":{"price":27.88,"priceString":"$27.88"}}</script>', 'https://www.walmart.com/ip/1').price, 27.88);
  assert.strictEqual(pw.readPrice('<script>{"price":{"current_retail":19.99}}</script>', 'https://www.target.com/p/x').price, 19.99);
});

test('on Amazon, the buy box price, not another item on the page', () => {
  const h = '<span class="a-offscreen">$5.00</span><div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">$129.00</span></span></div>';
  assert.strictEqual(pw.readPrice(h, 'https://www.amazon.com/dp/B000000000').price, 129);
});

test('a bot check or a page with no price says so, and is never a price', () => {
  assert.deepStrictEqual(pw.readPrice('<form action="/errors/validateCaptcha">', 'https://www.amazon.com/dp/B000000000'), { blocked: true });
  assert.strictEqual(pw.readPrice('<p>About us</p>', 'https://a.example.com/'), null);
  assert.strictEqual(pw.readPrice('<script type="application/ld+json">{broken</script>', 'https://a.example.com/'), null);
});

test('any drop: a new low under the first price, by 1% or more', () => {
  const tr = { url: 'https://shop.example.com/mug', what: 'Mug' };
  let r = pw.step(tr, undefined, 50, 1);
  assert.strictEqual(r.hit, null, 'the first look only sets where it started');
  r = pw.step(tr, r.watch, 49.9, 2); assert.strictEqual(r.hit, null, 'a cent-level wobble is not a drop');
  r = pw.step(tr, r.watch, 45, 3); assert.deepStrictEqual(r.hit, { price: 45, was: 50, low: 49.9 });
  r = pw.step(tr, r.watch, 45, 4); assert.strictEqual(r.hit, null, 'the same low again is not news');
  r = pw.step(tr, r.watch, 48, 5); assert.strictEqual(r.hit, null);
  r = pw.step(tr, r.watch, 46, 6); assert.strictEqual(r.hit, null, 'lower than last time but not a new low');
  r = pw.step(tr, r.watch, 40, 7); assert.strictEqual(r.hit.price, 40);
  assert.strictEqual(r.watch.low, 40); assert.strictEqual(r.watch.first, 50);
  assert.ok(r.watch.hist.length >= 5 && r.watch.hist.length <= pw.HIST_MAX);
});

test('his price: at or under it, again only after it went back over or dropped further', () => {
  const tr = { url: 'https://shop.example.com/mug', below: 40 };
  let r = pw.step(tr, undefined, 39, 1); assert.strictEqual(r.hit.price, 39, 'already under it when the watch starts');
  r = pw.step(tr, r.watch, 39, 2); assert.strictEqual(r.hit, null);
  r = pw.step(tr, r.watch, 35, 3); assert.strictEqual(r.hit.price, 35, 'dropped further');
  r = pw.step(tr, r.watch, 45, 4); assert.strictEqual(r.hit, null);
  r = pw.step(tr, r.watch, 40, 5); assert.strictEqual(r.hit.price, 40, 'back under after going over');
});

test('what the task hears about a drop', () => {
  const s = pw.hitText({ url: 'https://www.target.com/p/mug', what: 'Mug', below: 40 }, { price: 35, was: 50, low: 45 });
  assert.match(s, /target\.com: Mug is now \$35\.00/);
  assert.match(s, /was \$50\.00 when the watch started, lowest before \$45\.00/);
  assert.match(s, /you wanted it at \$40\.00 or less/);
  assert.deepStrictEqual(pw.cleanAnswer({ price: 12.5, currency: 'USD' }), { price: 12.5, currency: 'USD', how: 'ai' });
  assert.strictEqual(pw.cleanAnswer({ price: 0 }), null);
});

test('a price trigger needs a public page; its price to wait for is a number', () => {
  assert.deepStrictEqual(triggers.clean({ kind: 'price', url: 'https://shop.example.com/mug', what: '', below: '39.999', since: 5 }),
    { kind: 'price', what: '', since: 5, url: 'https://shop.example.com/mug', below: 40 });
  assert.strictEqual(triggers.clean({ kind: 'price', url: 'http://192.168.1.4/x' }), null);
  assert.strictEqual(triggers.clean({ kind: 'price', url: 'https://shop.example.com/x', below: 'cheap' }).below, undefined);
  assert.ok(triggers.armed({ ws: 'agent', status: 'done', trigger: { kind: 'price', url: 'https://shop.example.com/x' } }));
  const w = triggers.watchPrice({ url: 'https://shop.example.com/mug', item: 'Mug', below: 40 }, 9);
  assert.deepStrictEqual(w, { kind: 'price', what: 'Mug', since: 9, url: 'https://shop.example.com/mug', below: 40 });
  assert.strictEqual(triggers.watchPrice('yes'), null);
  assert.match(triggers.describe(w), /when the price drops to \$40\.00 or less on shop\.example\.com\/mug: Mug/);
});
