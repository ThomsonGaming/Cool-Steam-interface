'use strict';
const { app, BrowserWindow, ipcMain, shell, safeStorage, clipboard, protocol, nativeImage, Notification } = require('electron');
const { fileURLToPath } = require('url');
const path = require('path');
const { scanSteamLibrary, findSteamRoot } = require('./src/steam');
const account = require('./src/account');
const updater = require('./src/updater');
const { fetchAppDetails, fetchStoreFront, searchStore } = require('./src/store');

// csi-thumb:// serves small copies of game art for tiles, so the UI doesn't keep hundreds of
// full-size (600x900) covers decoded in memory. Must be registered before the app is ready.
protocol.registerSchemesAsPrivileged([{ scheme: 'csi-thumb', privileges: { standard: true, secure: true } }]);

// Only steam:// links are allowed out of the UI.
const STEAM_URL = /^steam:\/\/[\w\-/.:?=&%]+$/i;

function createWindow() {
  const windowed = process.argv.includes('--windowed');
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    fullscreen: !windowed,
    backgroundColor: '#05070d',
    autoHideMenuBar: true,
    title: 'Cool Steam Interface',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  // Never let the UI navigate away or open new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// appid -> { portrait, header, hero } file paths from Steam's own art cache (set by the last scan)
let artIndex = new Map();
ipcMain.handle('steam:library', async () => {
  const result = await scanSteamLibrary();
  artIndex = new Map(result.games.map((g) => [g.appid,
    Object.fromEntries(Object.entries(g.art || {}).map(([k, v]) => [k, fileURLToPath(v)]))]));
  return result;
});

// ---------- tile thumbnails (memory use, see the LowLevelFatalError report) ----------
const THUMB_KINDS = { portrait: 'library_600x900.jpg', header: 'header.jpg' };
const CDN = [
  (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`,
  (id) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/`,
];
const thumbs = new Map(); // key -> JPEG Buffer, oldest evicted first
const MAX_THUMBS = 1500;
async function makeThumb(source, appid, kind, width) {
  let img = null;
  if (source === 'local') {
    const file = (artIndex.get(appid) || {})[kind];
    if (file) img = nativeImage.createFromPath(file);
  } else {
    for (const base of CDN) {
      try {
        const res = await fetch(base(appid) + THUMB_KINDS[kind], { signal: AbortSignal.timeout(10000) });
        if (res.ok) { img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer())); if (!img.isEmpty()) break; }
      } catch { /* try the next host */ }
    }
  }
  if (!img || img.isEmpty()) return null;
  const { width: w } = img.getSize();
  return (w > width ? img.resize({ width, quality: 'good' }) : img).toJPEG(82);
}
function registerThumbProtocol() {
  // csi-thumb://local/<appid>/<portrait|header>?w=360  (or csi-thumb://cdn/...)
  protocol.handle('csi-thumb', async (req) => {
    const u = new URL(req.url);
    const [, idStr, kind] = u.pathname.split('/');
    const appid = Number(idStr);
    const width = Math.min(Math.max(parseInt(u.searchParams.get('w'), 10) || 360, 64), 1200);
    if (!['local', 'cdn'].includes(u.hostname) || !Number.isInteger(appid) || appid <= 0 || !THUMB_KINDS[kind]) return new Response(null, { status: 400 });
    const key = `${u.hostname}:${appid}:${kind}:${width}`;
    let buf = thumbs.get(key);
    if (buf === undefined) {
      buf = await makeThumb(u.hostname, appid, kind, width);
      if (u.hostname === 'local' || buf) { // don't remember network failures
        thumbs.set(key, buf);
        if (thumbs.size > MAX_THUMBS) thumbs.delete(thumbs.keys().next().value);
      }
    }
    if (!buf) return new Response(null, { status: 404 });
    return new Response(buf, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=604800' } });
  });
}

ipcMain.handle('steam:details', (_e, appid) => fetchAppDetails(appid));

// The Store tab: featured lists and store search (buying happens in Steam itself).
ipcMain.handle('store:front', () => fetchStoreFront());
ipcMain.handle('store:search', (_e, term) => searchStore(term));

ipcMain.handle('steam:open', async (_e, url) => {
  if (typeof url !== 'string' || !STEAM_URL.test(url)) throw new Error('Blocked URL');
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('app:quit', () => app.quit());

// ---------- Steam account (#8) ----------
let store = null;
const accountStore = () => store || (store = account.createAccountStore(path.join(app.getPath('userData'), 'account.json'), safeStorage));
let signIn = null; // the sign-in in progress, if any
let dataCache = null; // { steamid, data } for 5 minutes
const achievementsCache = new Map();
// The only web pages the UI may open, all on Steam's own site.
const WEB_PAGES = {
  apikey: 'https://steamcommunity.com/dev/apikey',
  privacy: 'https://steamcommunity.com/my/edit/settings',
};

async function accountState() {
  const s = accountStore();
  return {
    local: await account.localAccount(await findSteamRoot()),
    steamid: s.steamid,
    hasKey: !!s.getKey(),
    keyStorage: s.keyStorage,
    firstRunDone: s.firstRunDone,
  };
}

ipcMain.handle('account:get', () => accountState());

ipcMain.handle('account:signIn', async (e) => {
  if (signIn) signIn.cancel();
  signIn = account.startSteamSignIn({ openExternal: (url) => shell.openExternal(url) });
  const current = signIn;
  try {
    const steamid = await current.promise;
    accountStore().setSteamId(steamid);
    dataCache = null;
    achievementsCache.clear();
    return accountState();
  } finally {
    if (signIn === current) signIn = null;
    // bring the launcher back in front of the browser
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  }
});

ipcMain.handle('account:cancelSignIn', () => { if (signIn) signIn.cancel(); });

ipcMain.handle('account:setKey', async (_e, key) => {
  const s = accountStore();
  const clean = String(key || '').trim();
  if (!s.steamid) throw new Error('Sign in with Steam first.');
  await account.validateKey(clean, s.steamid);
  const storage = s.setKey(clean);
  dataCache = null;
  return { storage };
});

ipcMain.handle('account:clearKey', () => { accountStore().clearKey(); dataCache = null; return accountState(); });
ipcMain.handle('account:signOut', () => { accountStore().signOut(); dataCache = null; achievementsCache.clear(); return accountState(); });
ipcMain.handle('account:dismissFirstRun', () => { accountStore().dismissFirstRun(); });

ipcMain.handle('account:data', async (_e, force) => {
  const s = accountStore();
  const key = s.getKey();
  if (!s.steamid) return { status: 'signed-out' };
  if (!key) return { status: 'no-key' };
  if (!force && dataCache && dataCache.steamid === s.steamid && Date.now() - dataCache.data.fetchedAt < 5 * 60 * 1000) return dataCache.data;
  const data = { status: 'ok', ...(await account.loadAccountData(s.steamid, key)) };
  dataCache = { steamid: s.steamid, data };
  return data;
});

ipcMain.handle('account:achievements', async (_e, appid) => {
  const s = accountStore();
  const key = s.getKey();
  const id = Number(appid);
  if (!s.steamid || !key || !Number.isInteger(id) || id <= 0) return { status: 'unavailable' };
  const ck = `${s.steamid}:${id}`;
  const hit = achievementsCache.get(ck);
  if (!hit || Date.now() - hit.at > 10 * 60 * 1000) achievementsCache.set(ck, { at: Date.now(), data: await account.loadAchievements(s.steamid, id, key) });
  return achievementsCache.get(ck).data;
});

// Friends' status for the once-a-minute friend check. Calls closer than 30 s apart reuse the last
// answer, to stay well inside Steam's Web API limits.
let friendsCache = null;
ipcMain.handle('account:friends', async () => {
  const s = accountStore();
  const key = s.getKey();
  if (!s.steamid || !key) return { friends: [], friendsStatus: 'signed-out' };
  if (friendsCache && friendsCache.steamid === s.steamid && Date.now() - friendsCache.at < 30000) return friendsCache.data;
  const data = await account.loadFriends(s.steamid, key);
  friendsCache = { steamid: s.steamid, at: Date.now(), data };
  return data;
});

// Windows notifications for friend alerts while the launcher is in the background.
ipcMain.handle('app:notify', (_e, title, body) => {
  if (!Notification.isSupported()) return false;
  new Notification({ title: String(title || '').slice(0, 80), body: String(body || '').slice(0, 200), silent: false,
    icon: path.join(__dirname, 'build', 'icon.png') }).show();
  return true;
});

ipcMain.handle('account:openWeb', async (_e, page) => {
  if (!Object.prototype.hasOwnProperty.call(WEB_PAGES, page)) throw new Error('Blocked URL');
  await shell.openExternal(WEB_PAGES[page]);
});

// ---------- updates ----------
let lastUpdate = null; // result of the last successful check
let downloadedInstaller = null;
// Installing replaces the Windows install, so it's only offered in the installed Windows app.
const canInstallUpdates = () => app.isPackaged && process.platform === 'win32';

ipcMain.handle('update:check', async () => {
  try {
    lastUpdate = await updater.checkForUpdate(app.getVersion());
    return { ...lastUpdate, canInstall: canInstallUpdates() };
  } catch (e) {
    return { current: app.getVersion(), error: e.message, canInstall: canInstallUpdates() };
  }
});

ipcMain.handle('update:download', async (e) => {
  if (!lastUpdate || !lastUpdate.available) throw new Error('There is no update to download.');
  if (!canInstallUpdates()) throw new Error('Updates can only be installed in the installed Windows app.');
  downloadedInstaller = await updater.downloadUpdate(lastUpdate, path.join(app.getPath('temp'), 'cool-steam-interface-update'), {
    onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('update:progress', p); },
  });
  return { ready: true };
});

ipcMain.handle('update:install', () => {
  if (!downloadedInstaller || !canInstallUpdates()) throw new Error('No downloaded update to install.');
  // The installer closes this app itself if it's still running, then offers to launch the new version.
  const { spawn } = require('child_process');
  spawn(downloadedInstaller, [], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 300);
});

// Reads clipboard text for the "Paste" button (controller users can't press Ctrl+V).
ipcMain.handle('app:clipboardText', () => clipboard.readText().slice(0, 200));

// Minimize after a game is launched so the game gets focus. Steam opens games in their own
// window; the launcher comes back when the player switches to it (Alt+Tab, taskbar, Steam button).
ipcMain.handle('app:minimize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win && !win.isMinimized()) win.minimize();
});

app.whenReady().then(() => { registerThumbProtocol(); createWindow(); });
app.on('window-all-closed', () => app.quit());
