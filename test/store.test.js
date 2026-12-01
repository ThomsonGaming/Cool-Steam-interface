'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseAppDetails, stripHtml, parseStoreFront, parseStoreSearch } = require('../src/store');

test('stripHtml removes tags and decodes entities', () => {
  assert.strictEqual(stripHtml('Fight &amp; explore<br/>the <b>Lands Between</b> &quot;now&quot;'), 'Fight & explore the Lands Between "now"');
});

test('parseAppDetails keeps the fields the details page uses', () => {
  const json = { 1245620: { success: true, data: {
    short_description: 'An <i>action</i> RPG.',
    developers: ['FromSoftware Inc.'], publishers: ['Bandai Namco'],
    genres: [{ id: '1', description: 'Action' }, { id: '3', description: 'RPG' }],
    release_date: { coming_soon: false, date: '24 Feb, 2022' },
    metacritic: { score: 94 },
    screenshots: [{ id: 99, path_thumbnail: 'javascript:alert(1)', path_full: 'https://x/f.jpg' }, ...Array.from({ length: 12 }, (_, i) => ({ id: i, path_thumbnail: `https://cdn.example/t${i}.jpg`, path_full: `https://cdn.example/f${i}.jpg` }))],
  } } };
  const d = parseAppDetails(json, 1245620);
  assert.strictEqual(d.description, 'An action RPG.');
  assert.deepStrictEqual(d.genres, ['Action', 'RPG']);
  assert.strictEqual(d.releaseDate, '24 Feb, 2022');
  assert.strictEqual(d.metacritic, 94);
  assert.strictEqual(d.screenshots.length, 8);
  assert.deepStrictEqual(d.screenshots[0], { thumb: 'https://cdn.example/t0.jpg', full: 'https://cdn.example/f0.jpg' }); // non-https entry dropped
});

test('parseAppDetails returns null for unknown or failed apps', () => {
  assert.strictEqual(parseAppDetails({ 5: { success: false } }, 5), null);
  assert.strictEqual(parseAppDetails({}, 5), null);
  assert.strictEqual(parseAppDetails(null, 5), null);
});

test('parseStoreFront keeps valid apps, prices and https images', () => {
  const json = {
    specials: { items: [
      { id: 1091500, type: 0, name: 'Cyberpunk 2077', discounted: true, discount_percent: 50, original_price: 5999, final_price: 2999, currency: 'USD', header_image: 'https://cdn/h.jpg' },
      { id: 1091500, type: 0, name: 'Duplicate', final_price: 1, currency: 'USD' },
      { id: 'abc', name: 'Bad id' }, { id: 5, name: '' }, { id: 6, type: 1, name: 'A bundle', final_price: 1, currency: 'USD' },
      { id: 7, type: 0, name: 'Weird image', final_price: 999, currency: 'EUR', header_image: 'javascript:alert(1)' },
    ] },
    top_sellers: { items: [{ id: 730, type: 0, name: 'Counter-Strike 2', final_price: 0, discount_percent: 0, currency: 'USD', header_image: 'https://cdn/cs.jpg' }] },
    new_releases: { items: [] },
  };
  const r = parseStoreFront(json);
  assert.deepStrictEqual(r.sections.map((s) => s.id), ['specials', 'top_sellers']);
  const [cp, weird] = r.sections[0].items;
  assert.strictEqual(r.sections[0].items.length, 2);
  assert.deepStrictEqual(cp.price, { currency: 'USD', final: 2999, initial: 5999, discount: 50 });
  assert.strictEqual(weird.image, null);
  assert.strictEqual(r.sections[1].items[0].free, true);
});

test('parseStoreSearch reads the search shape', () => {
  const r = parseStoreSearch({ total: 2, items: [{ type: 'app', name: 'Hades', id: 1145360, price: { currency: 'GBP', initial: 1999, final: 999, discount_percent: 50 }, tiny_image: 'https://cdn/t.jpg' }, { type: 'sub', name: 'Pack', id: 2 }] });
  assert.strictEqual(r.items.length, 1);
  assert.deepStrictEqual(r.items[0].price, { currency: 'GBP', final: 999, initial: 1999, discount: 50 });
});

test('parseAppDetails adds price, free and coming-soon info', () => {
  const d = parseAppDetails({ 9: { success: true, data: { short_description: 'x', is_free: false, release_date: { coming_soon: true, date: 'Q3 2027' }, price_overview: { currency: 'CAD', initial: 7999, final: 5999, discount_percent: 25 }, header_image: 'https://cdn/h.jpg' } } }, 9);
  assert.deepStrictEqual([d.isFree, d.comingSoon, d.price.final, d.price.discount, d.header], [false, true, 5999, 25, 'https://cdn/h.jpg']);
});
