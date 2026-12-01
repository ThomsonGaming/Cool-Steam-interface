'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const U = require('../src/updater');

const DATA = Buffer.from('fake installer bytes '.repeat(5000));
const SHA = crypto.createHash('sha256').update(DATA).digest('hex');
const URL_OK = 'https://raw.githubusercontent.com/ThomsonGaming/Cool-Steam-interface/main/downloads/Setup.exe';
const manifest = (o = {}) => ({ version: '0.1.0-beta.3', url: URL_OK, sha256: SHA, size: DATA.length, notes: 'Fixes', ...o });
const res = (o) => ({ ok: (o.status || 200) < 400, status: o.status || 200, json: async () => o.json, headers: new Map(), body: o.body });
const stream = (buf, chunk = 7000) => (async function* () { for (let i = 0; i < buf.length; i += chunk) yield buf.subarray(i, i + chunk); })();

test('compareVersions orders releases and pre-releases', () => {
  const ordered = ['0.1.0-beta.1', '0.1.0-beta.2', '0.1.0-beta.10', '0.1.0-rc.1', '0.1.0', '0.1.1', '0.2.0', '1.0.0'];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.strictEqual(U.compareVersions(ordered[i], ordered[i + 1]), -1, `${ordered[i]} < ${ordered[i + 1]}`);
    assert.strictEqual(U.compareVersions(ordered[i + 1], ordered[i]), 1);
  }
  assert.strictEqual(U.compareVersions('v0.1.0-beta.2', '0.1.0-beta.2'), 0);
  assert.throws(() => U.compareVersions('soon', '0.1.0'), /Not a version/);
});

test('validateManifest only accepts https downloads from GitHub with a checksum', () => {
  assert.strictEqual(U.validateManifest(manifest()).version, '0.1.0-beta.3');
  assert.throws(() => U.validateManifest(manifest({ url: 'http://raw.githubusercontent.com/x.exe' })), /not allowed/);
  assert.throws(() => U.validateManifest(manifest({ url: 'https://evil.example/x.exe' })), /not allowed/);
  assert.throws(() => U.validateManifest(manifest({ sha256: 'abc' })), /checksum/);
  assert.throws(() => U.validateManifest(manifest({ version: 'latest' })), /version/);
});

test('checkForUpdate reports newer, same and older versions', async () => {
  const f = async () => res({ json: manifest() });
  assert.strictEqual((await U.checkForUpdate('0.1.0-beta.2', { fetchImpl: f })).available, true);
  assert.strictEqual((await U.checkForUpdate('0.1.0-beta.3', { fetchImpl: f })).available, false);
  assert.strictEqual((await U.checkForUpdate('0.2.0', { fetchImpl: f })).available, false);
});

test('checkForUpdate explains a missing manifest or no connection', async () => {
  await assert.rejects(U.checkForUpdate('0.1.0', { fetchImpl: async () => res({ status: 404 }) }), /may be private/);
  await assert.rejects(U.checkForUpdate('0.1.0', { fetchImpl: async () => { throw new Error('ENOTFOUND'); } }), /internet connection/);
});

test('downloadUpdate verifies the checksum and reports progress', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const progress = [];
  const file = await U.downloadUpdate(manifest(), dir, { fetchImpl: async () => res({ body: stream(DATA) }), onProgress: (p) => progress.push(p) });
  assert.ok(fs.readFileSync(file).equals(DATA));
  assert.ok(progress.length > 3 && progress[progress.length - 1] === 1);

  const tampered = Buffer.from(DATA); tampered[10] ^= 1;
  await assert.rejects(U.downloadUpdate(manifest(), dir, { fetchImpl: async () => res({ body: stream(tampered) }) }), /checksum/);
  await assert.rejects(U.downloadUpdate(manifest(), dir, { fetchImpl: async () => res({ body: stream(DATA.subarray(0, 100)) }) }), /incomplete/);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.part')), []);
});

test('buildManifest records version, size and SHA-256', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'man-'));
  const file = path.join(dir, 'Setup.exe');
  fs.writeFileSync(file, DATA);
  const m = U.buildManifest({ version: '0.1.0-beta.3', file, url: URL_OK, notes: 'x' });
  assert.deepStrictEqual([m.sha256, m.size, m.version], [SHA, DATA.length, '0.1.0-beta.3']);
  U.validateManifest(m);
});
