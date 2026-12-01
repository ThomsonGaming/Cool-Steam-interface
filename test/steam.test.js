'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseVdf, scanSteamLibrary } = require('../src/steam');

test('parseVdf reads nested keys case-insensitively', () => {
  const v = parseVdf('"AppState"\n{\n "appid" "730"\n "Name" "Counter-Strike 2"\n // c\n "UserConfig" { "lang" "english" }\n}');
  assert.strictEqual(v.appstate.appid, '730');
  assert.strictEqual(v.appstate.name, 'Counter-Strike 2');
  assert.strictEqual(v.appstate.userconfig.lang, 'english');
});

test('scanSteamLibrary finds games across library folders and skips tools', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'steam-'));
  const lib2 = fs.mkdtempSync(path.join(os.tmpdir(), 'lib2-'));
  fs.mkdirSync(path.join(root, 'steamapps'), { recursive: true });
  fs.mkdirSync(path.join(lib2, 'steamapps'), { recursive: true });
  fs.writeFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders" { "0" { "path" "${root.replace(/\\/g, '\\\\')}" } "1" { "path" "${lib2.replace(/\\/g, '\\\\')}" } }`);
  const acf = (id, name, extra = '') => `"AppState" { "appid" "${id}" "name" "${name}" "StateFlags" "4" "SizeOnDisk" "1000" "LastPlayed" "1700000000" ${extra} }`;
  fs.writeFileSync(path.join(root, 'steamapps', 'appmanifest_730.acf'), acf(730, 'Counter-Strike 2'));
  fs.writeFileSync(path.join(root, 'steamapps', 'appmanifest_228980.acf'), acf(228980, 'Steamworks Common Redistributables'));
  fs.writeFileSync(path.join(lib2, 'steamapps', 'appmanifest_1091500.acf'), acf(1091500, 'Cyberpunk 2077'));
  const cache = path.join(root, 'appcache', 'librarycache', '1091500', 'abc123');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'library_600x900.jpg'), '');
  fs.writeFileSync(path.join(root, 'appcache', 'librarycache', '730_header.jpg'), '');

  process.env.STEAM_PATH = root;
  const { games, steamPath } = await scanSteamLibrary();
  delete process.env.STEAM_PATH;

  assert.strictEqual(steamPath, root);
  const byId = Object.fromEntries(games.map((g) => [g.appid, g]));
  assert.deepStrictEqual(Object.keys(byId).sort(), ['1091500', '730']);
  assert.strictEqual(byId[730].installed, true);
  assert.strictEqual(byId[730].lastPlayed, 1700000000);
  assert.match(byId[730].art.header, /^file:.*730_header\.jpg$/);
  assert.match(byId[1091500].art.portrait, /library_600x900\.jpg$/);
});

test('impossible numbers from Steam files become 0 (stress-test finding)', () => {
  const { cleanNumber, cleanTime } = require('../src/steam');
  assert.strictEqual(cleanNumber('-5'), 0);
  assert.strictEqual(cleanNumber('abc'), 0);
  assert.strictEqual(cleanNumber('1234'), 1234);
  assert.strictEqual(cleanTime('99999999999999999999'), 0); // far future
  assert.strictEqual(cleanTime('1700000000'), 1700000000);
});
