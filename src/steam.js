'use strict';
// Finds the local Steam install, reads every library folder and returns the
// installed games with paths to Steam's own cached artwork.
// Steam keeps one small text file per installed game (steamapps/appmanifest_<appid>.acf) in each
// library folder, plus a list of library folders (steamapps/libraryfolders.vdf). This file only reads them.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');

/** Minimal parser for Valve's KeyValues (.vdf / .acf) text format. Keys are lower-cased. */
// Example input:  "AppState" { "appid" "730" "name" "Counter-Strike 2" }
// Example output: { appstate: { appid: '730', name: 'Counter-Strike 2' } }
// Written to never throw: broken or truncated files just give a partial result.
function parseVdf(text) {
  // Step 1: split the text into tokens: quoted strings, bare words, and braces.
  const tokens = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    // A quoted string: read up to the closing quote (the loop below also skips it).
    if (c === '"') {
      let s = '';
      i++;
      while (i < n && text[i] !== '"') {
        // Backslash escapes: \n, \t, or a literal next character (\" or \\).
        if (text[i] === '\\' && i + 1 < n) {
          const nx = text[i + 1];
          s += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
          i += 2;
        } else s += text[i++];
      }
      i++;
      tokens.push({ t: 's', v: s });
    // Braces open and close a nested block.
    } else if (c === '{' || c === '}') {
      tokens.push({ t: c });
      i++;
    // // comments run to the end of the line.
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    // Whitespace between tokens is ignored.
    } else if (/\s/.test(c)) {
      i++;
    } else {
      let s = '';
      while (i < n && !/[\s{}"]/.test(text[i])) s += text[i++];
      tokens.push({ t: 's', v: s });
    }
  }
  // Step 2: turn the tokens into nested objects. `p` is the position in the token list.
  let p = 0;
  // Reads key/value pairs until the closing brace; a value is either a string or a nested block.
  function obj() {
    const o = {};
    while (p < tokens.length) {
      const k = tokens[p++];
      if (k.t === '}') return o;
      // A stray brace where a key should be: skip it.
      if (k.t !== 's') continue;
      const v = tokens[p++];
      // The file ended after a key (truncated file).
      if (!v) break;
      if (v.t === '{') o[k.v.toLowerCase()] = obj();
      else if (v.t === 's') o[k.v.toLowerCase()] = v.v;
    }
    return o;
  }
  return obj();
}

// Steam's files are only trusted for sensible values: negative sizes and dates in the future
// (corrupt or edited manifests) become 0 instead of reaching the screen.
// A positive number, otherwise 0.
const cleanNumber = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
// A Unix time (seconds) no later than tomorrow, otherwise 0.
const cleanTime = (v) => { const n = cleanNumber(v); return n <= Date.now() / 1000 + 86400 ? Math.floor(n) : 0; };

// True if a file or folder exists.
const exists = (f) => fsp.access(f).then(() => true, () => false);

// Asks the Windows registry where Steam is installed (Steam writes SteamPath there).
function windowsSteamPath() {
  return new Promise((resolve) => {
    // `reg query` prints e.g.  SteamPath    REG_SZ    c:/program files (x86)/steam
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const m = String(out).match(/SteamPath\s+REG_SZ\s+(.+)/);
      resolve(m ? path.normalize(m[1].trim()) : null);
    });
  });
}

// Finds the Steam folder: the STEAM_PATH environment variable first, then the usual places for
// each OS. A folder counts as Steam only if it contains a steamapps folder.
async function findSteamRoot() {
  if (process.env.STEAM_PATH) return process.env.STEAM_PATH;
  const home = os.homedir();
  const candidates = [];
  if (process.platform === 'win32') {
    candidates.push(await windowsSteamPath(), 'C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(home, 'Library', 'Application Support', 'Steam'));
  } else {
    candidates.push(
      path.join(home, '.steam', 'steam'),
      path.join(home, '.local', 'share', 'Steam'),
      path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
    );
  }
  for (const c of candidates) {
    if (c && (await exists(path.join(c, 'steamapps')))) return c;
  }
  return null;
}

// Every Steam library folder (one per drive), always including the main Steam folder.
// Old Steam versions wrote  "1" "D:\\SteamLibrary" ; newer ones write  "1" { "path" "D:\\SteamLibrary" ... }.
async function libraryFolders(root) {
  const folders = new Set([root]);
  try {
    const vdf = parseVdf(await fsp.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    const lf = vdf.libraryfolders || {};
    for (const [key, val] of Object.entries(lf)) {
      // Library entries are numbered "0", "1", ...; other keys are settings.
      if (!/^\d+$/.test(key)) continue;
      const p = typeof val === 'string' ? val : val && val.path; // old & new formats
      if (p) folders.add(path.normalize(p));
    }
  } catch { /* single-library install */ }
  return [...folders];
}

// Tools, runtimes and redistributables that show up as "apps" but are not games.
// App IDs of Steamworks redistributables, Steam Linux Runtimes, Proton versions and SteamVR.
const NOT_GAMES = new Set([228980, 1070560, 1391110, 1628350, 1493710, 2180100, 1826330, 961940, 1161040, 1580130, 1887720, 250820]);
const NOT_GAMES_RE = /^(Proton|Steam Linux Runtime|Steamworks Common|SteamVR|Steam Audio)/i;

// Looks for a file with one of `names` in `dir` and up to `depth` levels of subfolders. Null if not found.
async function findFile(dir, names, depth = 2) {
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && names.includes(e.name)) return path.join(dir, e.name);
  if (depth > 0) {
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const hit = await findFile(path.join(dir, e.name), names, depth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

/** Looks for artwork Steam already downloaded (old flat layout and new per-app folders). */
async function findArt(root, appid) {
  const cache = path.join(root, 'appcache', 'librarycache');
  // The art the interface uses and Steam's file names for it:
  // portrait = tall cover, hero = wide background, header = wide banner, logo = transparent title.
  const kinds = { portrait: 'library_600x900', hero: 'library_hero', header: 'header', logo: 'logo' };
  const art = {};
  for (const [kind, base] of Object.entries(kinds)) {
    const names = [`${base}.jpg`, `${base}.png`];
    let file = null;
    // Older Steam: flat files named <appid>_<kind>.jpg
    for (const ext of ['jpg', 'png']) {
      const flat = path.join(cache, `${appid}_${base}.${ext}`);
      if (await exists(flat)) { file = flat; break; }
    }
    // Newer Steam: a folder per game, sometimes with an extra hashed subfolder.
    if (!file) file = await findFile(path.join(cache, String(appid)), names);
    // file:// URL, which the page can load directly.
    if (file) art[kind] = pathToFileURL(file).href;
  }
  return art;
}

// The main entry point: every game found in every library folder, with its art.
// Returns { steamPath, games: [{ appid, name, installed, size, lastPlayed, lastUpdated, library, art }] }.
async function scanSteamLibrary() {
  const root = await findSteamRoot();
  if (!root) return { steamPath: null, games: [], error: 'Steam installation not found. Set the STEAM_PATH environment variable to your Steam folder.' };

  // Keyed by app ID, so a game that appears in two folders is only listed once.
  const games = new Map();
  for (const lib of await libraryFolders(root)) {
    const steamapps = path.join(lib, 'steamapps');
    let files;
    try { files = await fsp.readdir(steamapps); } catch { continue; }
    for (const f of files) {
      // Only game manifests (this also skips folders and other files).
      if (!/^appmanifest_\d+\.acf$/.test(f)) continue;
      try {
        const st = parseVdf(await fsp.readFile(path.join(steamapps, f), 'utf8')).appstate || {};
        const appid = Number(st.appid);
        const name = st.name;
        // Skip broken manifests and Steam's own tools.
        if (!appid || !name || NOT_GAMES.has(appid) || NOT_GAMES_RE.test(name)) continue;
        const flags = Number(st.stateflags || 0);
        games.set(appid, {
          appid,
          name,
          // Bit 4 of StateFlags means 'fully installed' (other bits mean updating, downloading, ...).
          installed: (flags & 4) === 4,
          size: cleanNumber(st.sizeondisk),
          lastPlayed: cleanTime(st.lastplayed),
          lastUpdated: cleanTime(st.lastupdated),
          library: lib,
        });
      // A file we can't read is skipped rather than failing the whole scan.
      } catch { /* unreadable manifest */ }
    }
  }

  const list = [...games.values()];
  // Look up art for all games in parallel.
  await Promise.all(list.map(async (g) => { g.art = await findArt(root, g.appid); }));
  return { steamPath: root, games: list };
}

module.exports = { parseVdf, scanSteamLibrary, findSteamRoot, cleanNumber, cleanTime };
