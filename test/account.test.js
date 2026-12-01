'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const A = require('../src/account');

const ID = '76561198000000001';
const OP = 'https://steamcommunity.com/openid/login';

function openIdParams(returnTo, overrides = {}) {
  const claimed = `https://steamcommunity.com/openid/id/${ID}`;
  return new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': OP,
    'openid.claimed_id': claimed,
    'openid.identity': claimed,
    'openid.return_to': returnTo,
    'openid.response_nonce': '2026-12-01T00:00:00Zabc',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2ln',
    ...overrides,
  });
}
const fakeFetch = (routes) => async (url, opts = {}) => {
  const u = String(url);
  for (const [match, reply] of routes) {
    if (u.includes(match)) {
      const r = typeof reply === 'function' ? reply(u, opts) : reply;
      const status = r.status || 200;
      return { ok: status < 400, status, json: async () => r.json, text: async () => r.text || '' };
    }
  }
  throw new Error('unexpected fetch ' + u);
};

test('parseLoginUsers picks the MostRecent account', () => {
  const vdf = `"users" { "76561198000000002" { "AccountName" "old" "PersonaName" "Old" "MostRecent" "0" "Timestamp" "1800000000" }
    "${ID}" { "AccountName" "me" "PersonaName" "Me!" "MostRecent" "1" "Timestamp" "1700000000" } }`;
  const u = A.parseLoginUsers(vdf);
  assert.strictEqual(u.steamid, ID);
  assert.strictEqual(u.personaName, 'Me!');
});

test('localAccount reads name and cached avatar from the Steam folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'steam-acct-'));
  fs.mkdirSync(path.join(root, 'config', 'avatarcache'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config', 'loginusers.vdf'), `"users" { "${ID}" { "AccountName" "me" "PersonaName" "Me" "MostRecent" "1" } }`);
  fs.writeFileSync(path.join(root, 'config', 'avatarcache', `${ID}.png`), '');
  const a = await A.localAccount(root);
  assert.strictEqual(a.steamid, ID);
  assert.strictEqual(a.name, 'Me');
  assert.match(a.avatar, /^file:.*avatarcache.*\.png$/);
  assert.strictEqual(await A.localAccount(path.join(root, 'missing')), null);
});

test('openIdLoginUrl asks Steam for identifier_select with our return address', () => {
  const u = new URL(A.openIdLoginUrl('http://127.0.0.1:5000/openid/callback?csi=x', 'http://127.0.0.1:5000/'));
  assert.strictEqual(u.origin + u.pathname, OP);
  assert.strictEqual(u.searchParams.get('openid.mode'), 'checkid_setup');
  assert.strictEqual(u.searchParams.get('openid.return_to'), 'http://127.0.0.1:5000/openid/callback?csi=x');
  assert.strictEqual(u.searchParams.get('openid.claimed_id'), 'http://specs.openid.net/auth/2.0/identifier_select');
});

test('steamIdFromOpenId accepts a valid response and rejects tampered ones', () => {
  const rt = 'http://127.0.0.1:5000/openid/callback?csi=x';
  assert.strictEqual(A.steamIdFromOpenId(openIdParams(rt), rt), ID);
  const bad = [
    [{ 'openid.mode': 'cancel' }, /cancelled/],
    [{ 'openid.op_endpoint': 'https://evil.example/openid/login' }, /did not come from Steam/],
    [{ 'openid.return_to': 'http://127.0.0.1:5000/other' }, /different sign-in/],
    [{ 'openid.signed': 'op_endpoint,return_to' }, /not fully signed/],
    [{ 'openid.claimed_id': 'https://evil.example/openid/id/76561198000000001' }, /No Steam ID/],
    [{ 'openid.identity': 'https://steamcommunity.com/openid/id/76561198000000999' }, /No Steam ID/],
  ];
  for (const [o, re] of bad) assert.throws(() => A.steamIdFromOpenId(openIdParams(rt, o), rt), re);
});

test('verifyOpenId posts check_authentication with only openid.* fields', async () => {
  let sent;
  const f = fakeFetch([[OP, (_u, opts) => { sent = new URLSearchParams(opts.body); return { text: 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n' }; }]]);
  const p = openIdParams('http://x/cb'); p.set('csi', 'nonce');
  assert.strictEqual(await A.verifyOpenId(p, f), true);
  assert.strictEqual(sent.get('openid.mode'), 'check_authentication');
  assert.strictEqual(sent.get('csi'), null);
  assert.strictEqual(await A.verifyOpenId(p, fakeFetch([[OP, { text: 'is_valid:false\n' }]])), false);
});

// Plays Steam's part: reads the login URL and sends the browser back to return_to.
function simulateSteam(overrides = {}) {
  return (loginUrl) => {
    const rt = new URL(loginUrl).searchParams.get('openid.return_to');
    const cb = new URL(rt);
    for (const [k, v] of openIdParams(rt, overrides)) cb.searchParams.set(k, v);
    setTimeout(() => http.get(cb, (res) => res.resume()), 10);
  };
}

test('startSteamSignIn resolves the verified SteamID', async () => {
  const { promise } = A.startSteamSignIn({ openExternal: simulateSteam(), fetchImpl: fakeFetch([[OP, { text: 'is_valid:true\n' }]]) });
  assert.strictEqual(await promise, ID);
});

test('startSteamSignIn rejects a response Steam does not confirm', async () => {
  const { promise } = A.startSteamSignIn({ openExternal: simulateSteam(), fetchImpl: fakeFetch([[OP, { text: 'is_valid:false\n' }]]) });
  await assert.rejects(promise, /could not confirm/);
});

test('startSteamSignIn ignores callbacks with the wrong nonce, and can be cancelled', async () => {
  const s = A.startSteamSignIn({
    openExternal: (loginUrl) => {
      const rt = new URL(new URL(loginUrl).searchParams.get('openid.return_to'));
      rt.searchParams.set('csi', 'forged');
      setTimeout(() => http.get(rt, (res) => res.resume()), 10);
    },
    fetchImpl: fakeFetch([[OP, { text: 'is_valid:true\n' }]]),
  });
  setTimeout(() => s.cancel(), 300);
  await assert.rejects(s.promise, /cancelled/);
});

test('account store encrypts the key and never writes it in plain text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-store-'));
  const file = path.join(dir, 'account.json');
  const KEY = 'ABCDEF0123456789ABCDEF0123456789';
  const enc = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s.split('').reverse().join('')), decryptString: (b) => b.toString().split('').reverse().join('') };
  const s = A.createAccountStore(file, enc);
  s.setSteamId(ID);
  assert.strictEqual(s.setKey(KEY), 'encrypted');
  assert.ok(!fs.readFileSync(file, 'utf8').includes(KEY));
  assert.strictEqual(A.createAccountStore(file, enc).getKey(), KEY);
  s.signOut();
  const after = A.createAccountStore(file, enc);
  assert.strictEqual(after.steamid, null);
  assert.strictEqual(after.getKey(), null);

  const noEnc = A.createAccountStore(file, { isEncryptionAvailable: () => false });
  assert.strictEqual(noEnc.setKey(KEY), 'memory');
  assert.strictEqual(noEnc.getKey(), KEY);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(KEY));
  assert.strictEqual(A.createAccountStore(file, { isEncryptionAvailable: () => false }).getKey(), null);
});

const KEY = '0123456789ABCDEF0123456789ABCDEF';
const player = (id, extra = {}) => ({ steamid: id, personaname: `P${id.slice(-2)}`, avatarfull: `https://a/${id}.jpg`, personastate: 1, communityvisibilitystate: 3, ...extra });

test('validateKey checks the format, then asks Steam', async () => {
  await assert.rejects(A.validateKey('nope', ID), /32 letters/);
  await assert.rejects(A.validateKey(KEY, ID, fakeFetch([['GetPlayerSummaries', { status: 403 }]])), /rejected the Web API key/);
  await A.validateKey(KEY, ID, fakeFetch([['GetPlayerSummaries', { json: { response: { players: [player(ID)] } } }]]));
});

test('loadAccountData returns profile, owned games and friends (online and playing first)', async () => {
  const f = fakeFetch([
    ['GetOwnedGames', { json: { response: { game_count: 2, games: [
      { appid: 730, name: 'Counter-Strike 2', playtime_forever: 600, rtime_last_played: 1764000000 },
      { appid: 570, name: 'Dota 2', playtime_forever: 0, rtime_last_played: 0 },
    ] } } }],
    ['GetFriendList', { json: { friendslist: { friends: [{ steamid: '76561198000000011' }, { steamid: '76561198000000012' }, { steamid: '76561198000000013' }] } } }],
    ['GetPlayerSummaries', (u) => {
      const ids = new URL(u).searchParams.get('steamids').split(',');
      return { json: { response: { players: ids.map((id) => player(id, {
        ...(id.endsWith('11') ? { personastate: 0 } : {}),
        ...(id.endsWith('13') ? { gameextrainfo: 'Hades', gameid: '1145360' } : {}),
      })) } } };
    }],
  ]);
  const d = await A.loadAccountData(ID, KEY, f);
  assert.strictEqual(d.profile.steamid, ID);
  assert.strictEqual(d.profile.status, 'Online');
  assert.deepStrictEqual(d.owned.map((g) => [g.appid, g.playtime]), [[730, 600], [570, 0]]);
  assert.deepStrictEqual(d.friends.map((p) => p.status), ['Playing Hades', 'Online', 'Offline']);
  assert.strictEqual(d.ownedStatus, 'ok');
  assert.strictEqual(d.friendsStatus, 'ok');
});

test('loadAccountData reports private game details and friends instead of failing', async () => {
  const f = fakeFetch([
    ['GetOwnedGames', { json: { response: {} } }],
    ['GetFriendList', { status: 401 }],
    ['GetPlayerSummaries', { json: { response: { players: [player(ID, { personastate: 0, communityvisibilitystate: 1 })] } } }],
  ]);
  const d = await A.loadAccountData(ID, KEY, f);
  assert.strictEqual(d.ownedStatus, 'private');
  assert.strictEqual(d.friendsStatus, 'private');
  assert.strictEqual(d.profile.status, 'Offline');
  assert.strictEqual(d.profile.isPublic, false);
});

test('loadAchievements counts unlocked achievements and handles games without any', async () => {
  const ok = await A.loadAchievements(ID, 730, KEY, fakeFetch([['GetPlayerAchievements', { json: { playerstats: { success: true, achievements: [
    { apiname: 'a', name: 'First', achieved: 1, unlocktime: 100 },
    { apiname: 'b', name: 'Second', achieved: 1, unlocktime: 300 },
    { apiname: 'c', name: 'Third', achieved: 0, unlocktime: 0 },
  ] } } }]]));
  assert.deepStrictEqual([ok.unlocked, ok.total, ok.recent[0].name], [2, 3, 'Second']);
  assert.strictEqual((await A.loadAchievements(ID, 1, KEY, fakeFetch([['GetPlayerAchievements', { status: 400 }]]))).status, 'none');
  assert.strictEqual((await A.loadAchievements(ID, 1, KEY, fakeFetch([['GetPlayerAchievements', { status: 403 }]]))).status, 'private');
});

test('Steam being unreachable or sending HTML gives a friendly message (stress-test finding)', async () => {
  await assert.rejects(A.loadAccountData(ID, KEY, async () => { throw new TypeError('fetch failed'); }), /Couldn’t reach Steam/);
  await assert.rejects(A.loadAccountData(ID, KEY, async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token '<'"); } })), /unexpected response/);
  await assert.rejects(A.verifyOpenId(new URLSearchParams(), async () => { throw new TypeError('fetch failed'); }), /Couldn’t reach Steam to confirm/);
});

test('only https avatars are passed to the UI (stress-test finding)', () => {
  assert.strictEqual(A.toProfile({ steamid: '1', avatarfull: 'javascript:alert(1)' }).avatar, null);
  assert.strictEqual(A.toProfile({ steamid: '1', avatarfull: 'https://avatars.steamstatic.com/a.jpg' }).avatar, 'https://avatars.steamstatic.com/a.jpg');
});

test('toProfile and joinUrl: lobbies and servers can be joined, nothing else', () => {
  const lobby = A.toProfile({ steamid: '76561198000000011', personastate: 1, gameid: '730', gameextrainfo: 'CS2', lobbysteamid: '109775241000000001' });
  assert.strictEqual(A.joinUrl(lobby), 'steam://joinlobby/730/109775241000000001/76561198000000011');
  const server = A.toProfile({ steamid: '1', personastate: 1, gameid: '440', gameextrainfo: 'TF2', gameserverip: '203.0.113.5:27015' });
  assert.strictEqual(A.joinUrl(server), 'steam://connect/203.0.113.5:27015');
  assert.strictEqual(A.joinUrl(A.toProfile({ steamid: '1', personastate: 1, gameid: '440', gameextrainfo: 'TF2' })), null);
  assert.strictEqual(A.joinUrl(A.toProfile({ steamid: '1', personastate: 1, gameid: '730', lobbysteamid: '0' })), null);
  assert.strictEqual(A.joinUrl(A.toProfile({ steamid: '1', personastate: 1, gameid: '730', gameserverip: '0.0.0.0:0' })), null);
  assert.strictEqual(A.joinUrl(A.toProfile({ steamid: '1', personastate: 1, gameid: 'x/../../', lobbysteamid: '109775241000000001' })), null); // no injection into the link
  assert.strictEqual(A.joinUrl(A.toProfile({ steamid: '1', personastate: 1, gameid: '730', gameserverip: 'evil.com:1;rm' })), null);
});

test('loadFriends reports private and error states', async () => {
  assert.strictEqual((await A.loadFriends(ID, KEY, fakeFetch([['GetFriendList', { status: 401 }]]))).friendsStatus, 'private');
  assert.strictEqual((await A.loadFriends(ID, KEY, async () => { throw new TypeError('fetch failed'); })).friendsStatus, 'error');
});

test('loadAchievements returns the full list with schema details and rarity', async () => {
  const f = fakeFetch([
    ['GetPlayerAchievements', { json: { playerstats: { success: true, achievements: [
      { apiname: 'A', achieved: 1, unlocktime: 1700000000 }, { apiname: 'B', achieved: 0, unlocktime: 0 }, { apiname: 'C', achieved: 0, unlocktime: 0 },
    ] } } }],
    ['GetSchemaForGame', { json: { game: { availableGameStats: { achievements: [
      { name: 'A', displayName: 'First Blood', description: 'Win a round', icon: 'https://cdn/a.jpg', icongray: 'https://cdn/a_g.jpg', hidden: 0 },
      { name: 'B', displayName: 'Secret Ending', description: 'Spoiler!', icon: 'https://cdn/b.jpg', icongray: 'javascript:x', hidden: 1 },
    ] } } } }],
    ['GetGlobalAchievementPercentagesForApp', { json: { achievementpercentages: { achievements: [{ name: 'A', percent: '72.5' }, { name: 'B', percent: 1.3 }, { name: 'C', percent: 'oops' }] } } }],
  ]);
  const r = await A.loadAchievements(ID, 730, KEY, f);
  const byId = Object.fromEntries(r.list.map((a) => [a.id, a]));
  assert.deepStrictEqual([r.total, r.unlocked], [3, 1]);
  assert.deepStrictEqual([byId.A.name, byId.A.percent, byId.A.rarity, byId.A.icon], ['First Blood', 72.5, 'Common', 'https://cdn/a.jpg']);
  assert.strictEqual(byId.B.description, 'Hidden achievement'); // not spoiled while locked
  assert.strictEqual(byId.B.rarity, 'Ultra rare');
  assert.strictEqual(byId.B.iconLocked, null); // non-https dropped
  assert.strictEqual(byId.C.percent, null);
  assert.strictEqual(byId.C.name, 'C'); // falls back to the API name
});

test('loadAchievements still works when schema and rarity are unavailable', async () => {
  const f = fakeFetch([
    ['GetPlayerAchievements', { json: { playerstats: { success: true, achievements: [{ apiname: 'A', name: 'Alpha', achieved: 1, unlocktime: 5 }] } } }],
    ['GetSchemaForGame', { status: 500 }],
    ['GetGlobalAchievementPercentagesForApp', { status: 500 }],
  ]);
  const r = await A.loadAchievements(ID, 730, KEY, f);
  assert.deepStrictEqual([r.list[0].name, r.list[0].rarity], ['Alpha', null]);
});

test('rarityLabel buckets', () => {
  assert.deepStrictEqual([2, 10, 20, 50, 90, null].map(A.rarityLabel), ['Ultra rare', 'Very rare', 'Rare', 'Uncommon', 'Common', null]);
});
