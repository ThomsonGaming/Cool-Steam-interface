'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseAppDetails, stripHtml } = require('../src/store');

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
