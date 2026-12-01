'use strict';
// Steam account support (issue #8):
//  - the account signed in to Steam on this PC (no sign-in needed)
//  - "Sign in with Steam" (OpenID 2.0) in the player's own web browser: the app never sees a password
//  - the player's own Steam Web API key, stored encrypted with Electron's safeStorage
//  - Steam Web API calls: profile, owned games, friends, achievements
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { parseVdf, cleanNumber, cleanTime } = require('./steam');

// Only https images from Steam are passed on to the UI.
const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);

// Steam's OpenID sign-in address. Responses must name exactly this address as their source.
const STEAM_OPENID = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
// Steam Web API.
const API_BASE = 'https://api.steampowered.com';
// A Web API key: 32 hexadecimal characters.
const KEY_RE = /^[0-9A-F]{32}$/i;
// A SteamID64 for a person always starts with 7656 and has 17 digits.
const STEAMID_RE = /^7656\d{13}$/;
// Steam's personastate numbers 0-6, as words.
const PERSONA = ['Offline', 'Online', 'Busy', 'Away', 'Snooze', 'Looking to trade', 'Looking to play'];

// ---------- account signed in on this PC ----------

/** Picks the most recent account from Steam's config/loginusers.vdf. */
// loginusers.vdf lists every account that has signed in to Steam on this PC; MostRecent=1 marks the current one.
function parseLoginUsers(text) {
  const users = parseVdf(text).users || {};
  const list = Object.entries(users)
    .filter(([id, u]) => STEAMID_RE.test(id) && u && typeof u === 'object')
    .map(([steamid, u]) => ({
      steamid,
      accountName: u.accountname || null,
      personaName: u.personaname || null,
      mostRecent: u.mostrecent === '1',
      timestamp: Number(u.timestamp || 0),
    }));
  list.sort((a, b) => (b.mostRecent - a.mostRecent) || (b.timestamp - a.timestamp));
  return list[0] || null;
}

// Name and cached avatar of the account signed in to Steam on this PC (no sign-in needed). Null if none.
async function localAccount(steamRoot) {
  if (!steamRoot) return null;
  try {
    const user = parseLoginUsers(await fsp.readFile(path.join(steamRoot, 'config', 'loginusers.vdf'), 'utf8'));
    if (!user) return null;
    let avatar = null;
    for (const ext of ['png', 'jpg']) {
      const file = path.join(steamRoot, 'config', 'avatarcache', `${user.steamid}.${ext}`);
      try { await fsp.access(file); avatar = pathToFileURL(file).href; break; } catch { /* no cached avatar */ }
    }
    return { steamid: user.steamid, name: user.personaName || user.accountName, avatar };
  } catch {
    return null;
  }
}

// ---------- Sign in with Steam (OpenID 2.0) ----------

// Steam's sign-in page address. identifier_select asks Steam to work out who the player is.
// `returnTo` is where Steam sends the browser afterwards (our one-off local server).
function openIdLoginUrl(returnTo, realm) {
  const p = new URLSearchParams({
    'openid.ns': OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': realm,
    'openid.identity': `${OPENID_NS}/identifier_select`,
    'openid.claimed_id': `${OPENID_NS}/identifier_select`,
  });
  return `${STEAM_OPENID}?${p}`;
}

/** Checks the shape of Steam's OpenID response and returns the SteamID64. Throws on anything unexpected. */
// First check of Steam's answer, before asking Steam to confirm it: it must be a successful sign-in, from
// Steam's own address, for this exact sign-in, with the important fields signed, and name a valid SteamID64.
function steamIdFromOpenId(params, expectedReturnTo) {
  const mode = params.get('openid.mode');
  if (mode === 'cancel') throw new Error('Sign-in was cancelled.');
  if (mode !== 'id_res') throw new Error('Unexpected response from Steam.');
  if (params.get('openid.op_endpoint') !== STEAM_OPENID) throw new Error('The response did not come from Steam.');
  if ((params.get('openid.return_to') || '') !== expectedReturnTo) throw new Error('The response was for a different sign-in.');
  const signed = (params.get('openid.signed') || '').split(',');
  for (const f of ['claimed_id', 'identity', 'return_to', 'op_endpoint']) {
    if (!signed.includes(f)) throw new Error('The response from Steam was not fully signed.');
  }
  const claimed = params.get('openid.claimed_id') || '';
  const m = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656\d{13})$/.exec(claimed);
  if (!m || params.get('openid.identity') !== claimed) throw new Error('No Steam ID in the response.');
  return m[1];
}

/** Asks Steam to confirm the signature (check_authentication). */
// Second check: send the answer back to Steam (check_authentication) and ask whether it really issued it.
// This is what stops a forged or replayed answer.
async function verifyOpenId(params, fetchImpl = fetch) {
  const body = new URLSearchParams();
  for (const [k, v] of params) if (k.startsWith('openid.')) body.set(k, v);
  body.set('openid.mode', 'check_authentication');
  try {
    const res = await fetchImpl(STEAM_OPENID, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(15000),
    });
    return /(^|\n)is_valid\s*:\s*true\s*($|\n)/.test(await res.text());
  } catch {
    throw new Error('Couldn’t reach Steam to confirm the sign-in. Check your internet connection and try again.');
  }
}

// Makes text safe to put inside the small result page shown in the browser.
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Runs "Sign in with Steam" in the player's web browser. A one-off server on 127.0.0.1
 * receives Steam's redirect. Resolves with the verified SteamID64.
 * Returns { promise, cancel }.
 */
// How it works: start a tiny web server on 127.0.0.1 (this PC only) on a free port, open Steam's
// sign-in page in the player's browser, and wait for Steam to send the browser back to that server.
// Gives up after 5 minutes. `done` makes sure the sign-in finishes only once.
function startSteamSignIn({ openExternal, fetchImpl = fetch, timeoutMs = 5 * 60 * 1000 }) {
  let done = false;
  let finish;
  // Random value in the return address, so only the answer to *this* sign-in is accepted.
  const nonce = crypto.randomBytes(16).toString('hex');
  let returnTo = '';
  // Handles the browser being sent back by Steam.
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname !== '/openid/callback') { res.writeHead(404); res.end(); return; }
    // The small 'Signed in' / 'Sign-in failed' page the player sees in their browser.
    const page = (title, msg, ok) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0b1230;color:#fff;font-family:system-ui,sans-serif">
<div style="text-align:center;max-width:520px;padding:24px"><div style="font-size:56px">${ok ? '✓' : '✕'}</div>
<h1 style="font-weight:400">${escapeHtml(title)}</h1><p style="opacity:.8">${escapeHtml(msg)}</p></div></body>`);
    };
    try {
      if (done) throw new Error('This sign-in has already finished. Start again from Cool Steam Interface.');
      if (url.searchParams.get('csi') !== nonce) throw new Error('This sign-in link is not valid any more.');
      const steamid = steamIdFromOpenId(url.searchParams, returnTo);
      if (!(await verifyOpenId(url.searchParams, fetchImpl))) throw new Error('Steam could not confirm this sign-in.');
      page('Signed in', 'You can close this tab and go back to Cool Steam Interface.', true);
      finish(null, steamid);
    } catch (e) {
      page('Sign-in failed', e.message, false);
      if (!done && e.message !== 'This sign-in link is not valid any more.') finish(e);
    }
  });
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Sign-in timed out. Please try again.')), timeoutMs);
    finish = (err, id) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setTimeout(() => server.close(), 1000); // let the browser receive the result page
      if (err) reject(err); else resolve(id);
    };
    server.on('error', (e) => finish(e));
    // Port 0 = let the OS pick a free port; 127.0.0.1 = only reachable from this PC.
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      returnTo = `http://127.0.0.1:${port}/openid/callback?csi=${nonce}`;
      Promise.resolve(openExternal(openIdLoginUrl(returnTo, `http://127.0.0.1:${port}/`))).catch((e) => finish(e));
    });
  });
  return { promise, cancel: () => finish && finish(new Error('Sign-in was cancelled.')) };
}

// ---------- key storage ----------

/** Keeps the SteamID and the player's API key in <userData>/account.json; the key is encrypted with safeStorage. */
// The saved account: { steamid, apiKeyEnc, firstRunDone } in account.json.
// The key is encrypted with the OS (Windows DPAPI via Electron safeStorage) before it is written.
// If the OS has no encryption, the key is only kept in memory for this session.
function createAccountStore(file, safeStorage) {
  let data = {};
  let memoryKey = null; // used only when the OS offers no encryption
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { data = {}; }
  // mode 0o600: on Linux/macOS only this user can read the file.
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  };
  return {
    get steamid() { return STEAMID_RE.test(data.steamid || '') ? data.steamid : null; },
    get firstRunDone() { return !!data.firstRunDone; },
    get keyStorage() { return data.apiKeyEnc ? 'encrypted' : memoryKey ? 'memory' : 'none'; },
    getKey() {
      if (memoryKey) return memoryKey;
      if (!data.apiKeyEnc) return null;
      try { return safeStorage.decryptString(Buffer.from(data.apiKeyEnc, 'base64')); } catch { return null; }
    },
    setSteamId(id) { data.steamid = id; data.firstRunDone = true; save(); },
    setKey(key) {
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        data.apiKeyEnc = safeStorage.encryptString(key).toString('base64');
        memoryKey = null;
        save();
        return 'encrypted';
      }
      // Never write the key in plain text: keep it for this session only.
      memoryKey = key;
      delete data.apiKeyEnc;
      save();
      return 'memory';
    },
    clearKey() { memoryKey = null; delete data.apiKeyEnc; save(); },
    signOut() { memoryKey = null; data = { firstRunDone: true }; save(); },
    dismissFirstRun() { data.firstRunDone = true; save(); },
  };
}

// ---------- Steam Web API ----------

// Calls one Steam Web API method and returns its JSON. Errors carry a `status` (401 private,
// 403 bad key or private, 0 no connection, 502 odd reply) and a message a player can understand.
async function callApi(pathname, params, key, fetchImpl = fetch) {
  const u = new URL(API_BASE + pathname);
  for (const [k, v] of Object.entries({ ...params, key, format: 'json' })) u.searchParams.set(k, String(v));
  let res;
  try {
    res = await fetchImpl(u.toString(), { signal: AbortSignal.timeout(15000) });
  } catch {
    const e = new Error('Couldn’t reach Steam. Check your internet connection and try again.');
    e.status = 0;
    throw e;
  }
  if (!res.ok) {
    const e = new Error(res.status === 403 ? 'Steam rejected the Web API key.' : res.status === 401 ? 'This information is private.' : `Steam Web API returned ${res.status}.`);
    e.status = res.status;
    throw e;
  }
  try {
    return await res.json();
  } catch {
    const e = new Error('Steam sent an unexpected response. Please try again later.');
    e.status = 502;
    throw e;
  }
}

// A player or friend from GetPlayerSummaries, in the shape the interface uses. Every field is checked.
function toProfile(p) {
  const gameId = /^\d{1,10}$/.test(String(p.gameid || '')) ? Number(p.gameid) : null;
  // A joinable lobby (lobbysteamid) or game server (gameserverip) is only reported while the friend's game allows it.
  const lobby = /^\d{15,20}$/.test(String(p.lobbysteamid || '')) && p.lobbysteamid !== '0' ? String(p.lobbysteamid) : null;
  const server = /^\d{1,3}(\.\d{1,3}){3}:\d{2,5}$/.test(String(p.gameserverip || '')) && !String(p.gameserverip).startsWith('0.0.0.0') ? String(p.gameserverip) : null;
  return {
    steamid: p.steamid,
    name: p.personaname || 'Steam user',
    avatar: httpsUrl(p.avatarfull) || httpsUrl(p.avatarmedium) || httpsUrl(p.avatar),
    state: Number(p.personastate || 0),
    status: p.gameextrainfo ? `Playing ${p.gameextrainfo}` : PERSONA[Number(p.personastate) || 0] || 'Online',
    playing: p.gameextrainfo || null,
    gameId,
    lobby: gameId ? lobby : null,
    server: gameId ? server : null,
    isPublic: p.communityvisibilitystate === 3,
  };
}

/** Steam link that joins a friend's game, or null if there's nothing to join. */
function joinUrl(friend) {
  if (!friend || !friend.gameId) return null;
  if (friend.lobby) return `steam://joinlobby/${friend.gameId}/${friend.lobby}/${friend.steamid}`;
  if (friend.server) return `steam://connect/${friend.server}`;
  return null;
}

const sortFriends = (list) => list.sort((a, b) => (!!b.playing - !!a.playing) || ((b.state > 0) - (a.state > 0)) || a.name.localeCompare(b.name));

/** Friends and their current status (also used for the once-a-minute friend check). */
async function loadFriends(steamid, key, fetchImpl = fetch) {
  let ids;
  try {
    const j = await callApi('/ISteamUser/GetFriendList/v1/', { steamid, relationship: 'friend' }, key, fetchImpl);
    ids = ((j.friendslist && j.friendslist.friends) || []).map((f) => f.steamid);
  } catch (e) {
    if (e.status === 401 || e.status === 403) return { friends: [], friendsStatus: 'private' };
    return { friends: [], friendsStatus: 'error' };
  }
  try {
    return { friends: sortFriends(await getSummaries(ids, key, fetchImpl)), friendsStatus: 'ok' };
  } catch {
    return { friends: [], friendsStatus: 'error' };
  }
}

// Profiles for many Steam IDs. Steam accepts at most 100 per call, so they're fetched in batches.
async function getSummaries(ids, key, fetchImpl) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const j = await callApi('/ISteamUser/GetPlayerSummaries/v2/', { steamids: ids.slice(i, i + 100).join(',') }, key, fetchImpl);
    out.push(...((j.response && j.response.players) || []).map(toProfile));
  }
  return out;
}

/** Throws if Steam rejects the key. */
// Checks a key's format, then asks Steam for the player's own profile with it. Throws if Steam says no.
async function validateKey(key, steamid, fetchImpl = fetch) {
  if (!KEY_RE.test(key || '')) throw new Error('A Steam Web API key is 32 letters and numbers (0-9, A-F).');
  await getSummaries([steamid], key, fetchImpl);
}

/** Profile, owned games and friends. Private parts come back with status 'private' instead of failing. */
// Everything for the signed-in player at once: profile, owned games and friends.
// Parts that are private come back with status 'private' instead of failing the whole thing.
async function loadAccountData(steamid, key, fetchImpl = fetch) {
  const [profiles, owned, friends] = await Promise.allSettled([
    getSummaries([steamid], key, fetchImpl),
    callApi('/IPlayerService/GetOwnedGames/v1/', { steamid, include_appinfo: 1, include_played_free_games: 1 }, key, fetchImpl),
    loadFriends(steamid, key, fetchImpl),
  ]);
  if (profiles.status === 'rejected') throw profiles.reason; // bad key or Steam down: nothing else will work
  const profile = profiles.value[0] || null;

  const result = { profile, owned: [], ownedStatus: 'ok', friends: [], friendsStatus: 'ok', fetchedAt: Date.now() };

  if (owned.status === 'fulfilled') {
    const games = owned.value.response && owned.value.response.games;
    if (!games) result.ownedStatus = 'private'; // Steam returns an empty response for private game details
    else {
      result.owned = games.map((g) => ({
        appid: Number(g.appid),
        name: g.name || `App ${g.appid}`,
        playtime: cleanNumber(g.playtime_forever),
        lastPlayed: cleanTime(g.rtime_last_played),
      }));
    }
  } else result.ownedStatus = owned.reason.status === 401 || owned.reason.status === 403 ? 'private' : 'error';

  if (friends.status === 'fulfilled') Object.assign(result, friends.value);
  else result.friendsStatus = 'error';

  return result;
}

/** Rarity label from the share of all players who have an achievement. */
function rarityLabel(percent) {
  if (percent == null) return null;
  if (percent < 5) return 'Ultra rare';
  if (percent < 15) return 'Very rare';
  if (percent < 35) return 'Rare';
  if (percent < 60) return 'Uncommon';
  return 'Common';
}

/**
 * Every achievement for a game: the player's progress, plus names, icons and descriptions from the
 * game's schema and how many players worldwide have each one. Schema and rarity are optional extras.
 */
async function loadAchievements(steamid, appid, key, fetchImpl = fetch) {
  try {
    const [player, schema, global] = await Promise.allSettled([
      callApi('/ISteamUserStats/GetPlayerAchievements/v1/', { steamid, appid, l: 'english' }, key, fetchImpl),
      callApi('/ISteamUserStats/GetSchemaForGame/v2/', { appid, l: 'english' }, key, fetchImpl),
      callApi('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/', { gameid: appid }, key, fetchImpl),
    ]);
    if (player.status === 'rejected') throw player.reason;
    const ps = player.value.playerstats || {};
    if (!ps.success || !Array.isArray(ps.achievements) || !ps.achievements.length) return { status: 'none' };

    const info = new Map();
    if (schema.status === 'fulfilled') {
      const list = (((schema.value.game || {}).availableGameStats || {}).achievements) || [];
      for (const a of list) info.set(a.name, a);
    }
    const rarity = new Map();
    if (global.status === 'fulfilled') {
      const list = ((global.value.achievementpercentages || {}).achievements) || [];
      for (const a of list) {
        const pct = Number(a.percent);
        if (Number.isFinite(pct)) rarity.set(a.name, Math.max(0, Math.min(100, pct)));
      }
    }

    const list = ps.achievements.map((a) => {
      const meta = info.get(a.apiname) || {};
      const achieved = Number(a.achieved) === 1;
      const hidden = Number(meta.hidden) === 1;
      const percent = rarity.has(a.apiname) ? rarity.get(a.apiname) : null;
      return {
        id: a.apiname,
        name: meta.displayName || a.name || a.apiname,
        // Hidden achievements keep their secret until unlocked, like in Steam.
        description: hidden && !achieved ? 'Hidden achievement' : (meta.description || a.description || ''),
        hidden,
        icon: httpsUrl(meta.icon),
        iconLocked: httpsUrl(meta.icongray),
        achieved,
        unlockedAt: achieved ? cleanTime(a.unlocktime) : 0,
        percent,
        rarity: rarityLabel(percent),
      };
    });
    const got = list.filter((a) => a.achieved);
    return {
      status: 'ok',
      total: list.length,
      unlocked: got.length,
      recent: got.slice().sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 3),
      list,
    };
  } catch (e) {
    if (e.status === 400) return { status: 'none' }; // game has no achievements/stats
    if (e.status === 401 || e.status === 403) return { status: 'private' };
    throw e;
  }
}

module.exports = {
  KEY_RE,
  parseLoginUsers,
  localAccount,
  openIdLoginUrl,
  steamIdFromOpenId,
  verifyOpenId,
  startSteamSignIn,
  createAccountStore,
  validateKey,
  loadAccountData,
  loadAchievements,
  loadFriends,
  joinUrl,
  rarityLabel,
  toProfile,
};
