'use strict';
// Finds the local Steam install, reads every library folder and returns the
// installed games with paths to Steam's own cached artwork.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');

/** Minimal parser for Valve's KeyValues (.vdf / .acf) text format. Keys are lower-cased. */
function parseVdf(text) {
  const tokens = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let s = '';
      i++;
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const nx = text[i + 1];
          s += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
          i += 2;
        } else s += text[i++];
      }
      i++;
      tokens.push({ t: 's', v: s });
    } else if (c === '{' || c === '}') {
      tokens.push({ t: c });
      i++;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (/\s/.test(c)) {
      i++;
    } else {
      let s = '';
      while (i < n && !/[\s{}"]/.test(text[i])) s += text[i++];
      tokens.push({ t: 's', v: s });
    }
  }
  let p = 0;
  function obj() {
    const o = {};
    while (p < tokens.length) {
      const k = tokens[p++];
      if (k.t === '}') return o;
      if (k.t !== 's') continue;
      const v = tokens[p++];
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
const cleanNumber = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const cleanTime = (v) => { const n = cleanNumber(v); return n <= Date.now() / 1000 + 86400 ? Math.floor(n) : 0; };

const exists = (f) => fsp.access(f).then(() => true, () => false);

function windowsSteamPath() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const m = String(out).match(/SteamPath\s+REG_SZ\s+(.+)/);
      resolve(m ? path.normalize(m[1].trim()) : null);
    });
  });
}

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

async function libraryFolders(root) {
  const folders = new Set([root]);
  try {
    const vdf = parseVdf(await fsp.readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8'));
    const lf = vdf.libraryfolders || {};
    for (const [key, val] of Object.entries(lf)) {
      if (!/^\d+$/.test(key)) continue;
      const p = typeof val === 'string' ? val : val && val.path; // old & new formats
      if (p) folders.add(path.normalize(p));
    }
  } catch { /* single-library install */ }
  return [...folders];
}

// Tools, runtimes and redistributables that show up as "apps" but are not games.
const NOT_GAMES = new Set([228980, 1070560, 1391110, 1628350, 1493710, 2180100, 1826330, 961940, 1161040, 1580130, 1887720, 250820]);
const NOT_GAMES_RE = /^(Proton|Steam Linux Runtime|Steamworks Common|SteamVR|Steam Audio)/i;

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
  const kinds = { portrait: 'library_600x900', hero: 'library_hero', header: 'header', logo: 'logo' };
  const art = {};
  for (const [kind, base] of Object.entries(kinds)) {
    const names = [`${base}.jpg`, `${base}.png`];
    let file = null;
    for (const ext of ['jpg', 'png']) {
      const flat = path.join(cache, `${appid}_${base}.${ext}`);
      if (await exists(flat)) { file = flat; break; }
    }
    if (!file) file = await findFile(path.join(cache, String(appid)), names);
    if (file) art[kind] = pathToFileURL(file).href;
  }
  return art;
}

async function scanSteamLibrary() {
  const root = await findSteamRoot();
  if (!root) return { steamPath: null, games: [], error: 'Steam installation not found. Set the STEAM_PATH environment variable to your Steam folder.' };

  const games = new Map();
  for (const lib of await libraryFolders(root)) {
    const steamapps = path.join(lib, 'steamapps');
    let files;
    try { files = await fsp.readdir(steamapps); } catch { continue; }
    for (const f of files) {
      if (!/^appmanifest_\d+\.acf$/.test(f)) continue;
      try {
        const st = parseVdf(await fsp.readFile(path.join(steamapps, f), 'utf8')).appstate || {};
        const appid = Number(st.appid);
        const name = st.name;
        if (!appid || !name || NOT_GAMES.has(appid) || NOT_GAMES_RE.test(name)) continue;
        const flags = Number(st.stateflags || 0);
        games.set(appid, {
          appid,
          name,
          installed: (flags & 4) === 4,
          size: cleanNumber(st.sizeondisk),
          lastPlayed: cleanTime(st.lastplayed),
          lastUpdated: cleanTime(st.lastupdated),
          library: lib,
        });
      } catch { /* unreadable manifest */ }
    }
  }

  const list = [...games.values()];
  await Promise.all(list.map(async (g) => { g.art = await findArt(root, g.appid); }));
  return { steamPath: root, games: list };
}

module.exports = { parseVdf, scanSteamLibrary, findSteamRoot, cleanNumber, cleanTime };
