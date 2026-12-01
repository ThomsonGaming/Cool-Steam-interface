// main.js: the Electron main process.
//
// This is the part of the app with full access to the PC. It:
//   - creates the full-screen window that shows the interface (renderer/),
//   - reads the Steam library and art from disk (src/steam.js),
//   - talks to Steam's store and Web API (src/store.js, src/account.js),
//   - checks for and installs updates (src/updater.js),
//   - and answers the interface's requests over IPC (see preload.js for the list).
// The interface itself has no Node.js access; everything it needs goes through the handlers below.
'use strict';
// Electron building blocks: app lifecycle, windows, IPC, opening links, encrypted storage, clipboard, custom protocol, images and notifications.
const { app, BrowserWindow, ipcMain, shell, safeStorage, clipboard, protocol, nativeImage, Notification } = require('electron');
// Turns file:// URLs (how the scanner reports art) back into file paths.
const { fileURLToPath } = require('url');
// Builds file paths that work on every OS.
const path = require('path');
// Our own modules:
const { scanSteamLibrary, findSteamRoot } = require('./src/steam');
const account = require('./src/account');
const updater = require('./src/updater');
const { fetchAppDetails, fetchStoreFront, searchStore } = require('./src/store');

// csi-thumb:// serves small copies of game art for tiles, so the UI doesn't keep hundreds of
// full-size (600x900) covers decoded in memory. Must be registered before the app is ready.
// 'standard' gives the scheme normal URL parsing; 'secure' lets the page treat it like https.
protocol.registerSchemesAsPrivileged([{ scheme: 'csi-thumb', privileges: { standard: true, secure: true } }]);

// Only steam:// links are allowed out of the UI.
// Letters, digits and a few URL characters only, so no spaces, quotes or shell tricks can get through.
const STEAM_URL = /^steam:\/\/[\w\-/.:?=&%]+$/i;

// Creates the one and only window and loads the interface into it.
function createWindow() {
  // `npm run start:windowed` passes --windowed; otherwise the launcher starts full screen like a console.
  const windowed = process.argv.includes('--windowed');
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    fullscreen: !windowed,
    // Dark background shown for the split second before the page paints (avoids a white flash).
    backgroundColor: '#05070d',
    // No File/Edit menu bar.
    autoHideMenuBar: true,
    title: 'Cool Steam Interface',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      // preload.js is the only bridge between the page and this process.
      preload: path.join(__dirname, 'preload.js'),
      // Security: the page can't reach Node.js or Electron directly.
      contextIsolation: true,
      nodeIntegration: false,
      // Lets the menu sounds play before the first click or key press.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  // Load the interface from disk (never from the internet).
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // F11 toggles full screen, like a browser.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  // Never let the UI navigate away or open new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// appid -> { portrait, header, hero } file paths from Steam's own art cache (set by the last scan)
// Filled after each library scan; the thumbnail handler only serves files listed here.
let artIndex = new Map();
// Scan Steam's folders for installed games (called once when the interface starts).
ipcMain.handle('steam:library', async () => {
  const result = await scanSteamLibrary();
  // Remember where each game's art lives on disk, as plain paths, for the thumbnail protocol.
  artIndex = new Map(result.games.map((g) => [g.appid,
    Object.fromEntries(Object.entries(g.art || {}).map(([k, v]) => [k, fileURLToPath(v)]))]));
  return result;
});

// ---------- tile thumbnails (memory use, see the LowLevelFatalError report) ----------
// Art kinds that can be thumbnailed, and their file names on Steam's image servers.
const THUMB_KINDS = { portrait: 'library_600x900.jpg', header: 'header.jpg' };
// Steam's image servers, tried in this order when a game has no local art.
const CDN = [
  (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`,
  (id) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/`,
];
// Thumbnails made so far (a Map keeps insertion order, so the first key is the oldest).
const thumbs = new Map(); // key -> JPEG Buffer, oldest evicted first
// About 1500 x 30 KB = 45 MB at most.
const MAX_THUMBS = 1500;
// Makes one thumbnail: loads the art (from Steam's cache on disk, or the CDN),
// shrinks it to `width` pixels wide and returns JPEG bytes, or null if there's no usable image.
async function makeThumb(source, appid, kind, width) {
  let img = null;
  if (source === 'local') {
    const file = (artIndex.get(appid) || {})[kind];
    if (file) img = nativeImage.createFromPath(file);
  } else {
    for (const base of CDN) {
      try {
        // Give up on a slow server after 10 seconds.
        const res = await fetch(base(appid) + THUMB_KINDS[kind], { signal: AbortSignal.timeout(10000) });
        if (res.ok) { img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer())); if (!img.isEmpty()) break; }
      } catch { /* try the next host */ }
    }
  }
  // Missing, corrupt or truncated images end up empty here.
  if (!img || img.isEmpty()) return null;
  const { width: w } = img.getSize();
  // Only shrink, never enlarge; JPEG quality 82 looks the same at tile size and stays small.
  return (w > width ? img.resize({ width, quality: 'good' }) : img).toJPEG(82);
}
// Answers csi-thumb:// requests from the page with thumbnails.
function registerThumbProtocol() {
  // csi-thumb://local/<appid>/<portrait|header>?w=360  (or csi-thumb://cdn/...)
  protocol.handle('csi-thumb', async (req) => {
    const u = new URL(req.url);
    const [, idStr, kind] = u.pathname.split('/');
    const appid = Number(idStr);
    // Requested width, clamped to 64-1200 px (default 360).
    const width = Math.min(Math.max(parseInt(u.searchParams.get('w'), 10) || 360, 64), 1200);
    // Refuse anything unexpected: unknown source, bad app ID or art kind (this also blocks path tricks like ../).
    if (!['local', 'cdn'].includes(u.hostname) || !Number.isInteger(appid) || appid <= 0 || !THUMB_KINDS[kind]) return new Response(null, { status: 400 });
    const key = `${u.hostname}:${appid}:${kind}:${width}`;
    // undefined = never tried; null = tried and there was no image.
    let buf = thumbs.get(key);
    if (buf === undefined) {
      buf = await makeThumb(u.hostname, appid, kind, width);
      if (u.hostname === 'local' || buf) { // don't remember network failures
        thumbs.set(key, buf);
        if (thumbs.size > MAX_THUMBS) thumbs.delete(thumbs.keys().next().value);
      }
    }
    if (!buf) return new Response(null, { status: 404 });
    // Let Chromium cache the thumbnail for a week.
    return new Response(buf, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=604800' } });
  });
}

// Store details (description, screenshots, price) for a game page.
ipcMain.handle('steam:details', (_e, appid) => fetchAppDetails(appid));

// The Store tab: featured lists and store search (buying happens in Steam itself).
ipcMain.handle('store:front', () => fetchStoreFront());
ipcMain.handle('store:search', (_e, term) => searchStore(term));

// Opens a steam:// link (play, install, store page, chat...) in the Steam client. Anything else is refused.
ipcMain.handle('steam:open', async (_e, url) => {
  if (typeof url !== 'string' || !STEAM_URL.test(url)) throw new Error('Blocked URL');
  await shell.openExternal(url);
  return true;
});

// 'Exit to desktop' in the Guide.
ipcMain.handle('app:quit', () => app.quit());

// ---------- Steam account (#8) ----------
// The account store (Steam ID + encrypted key), created on first use because it needs app paths.
let store = null;
const accountStore = () => store || (store = account.createAccountStore(path.join(app.getPath('userData'), 'account.json'), safeStorage));
let signIn = null; // the sign-in in progress, if any
let dataCache = null; // { steamid, data } for 5 minutes
// "steamid:appid" -> { at, data }: a game's achievements, reused for 10 minutes.
const achievementsCache = new Map();
// The only web pages the UI may open, all on Steam's own site.
const WEB_PAGES = {
  apikey: 'https://steamcommunity.com/dev/apikey',
  privacy: 'https://steamcommunity.com/my/edit/settings',
};

// Everything the interface needs to know about the account, without the key itself.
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

// The interface asks for the account state at start-up and after changes.
ipcMain.handle('account:get', () => accountState());

// Sign in with Steam: opens Steam's sign-in page in the player's browser and waits for the verified Steam ID.
// Starting a new sign-in cancels one that's still waiting.
ipcMain.handle('account:signIn', async (e) => {
  if (signIn) signIn.cancel();
  signIn = account.startSteamSignIn({ openExternal: (url) => shell.openExternal(url) });
  const current = signIn;
  try {
    const steamid = await current.promise;
    // Save the verified Steam ID, and forget data cached for any previous account.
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

// The Cancel button in the 'Finish signing in' dialog.
ipcMain.handle('account:cancelSignIn', () => { if (signIn) signIn.cancel(); });

// Saves the player's Web API key after checking it with Steam.
ipcMain.handle('account:setKey', async (_e, key) => {
  const s = accountStore();
  const clean = String(key || '').trim();
  if (!s.steamid) throw new Error('Sign in with Steam first.');
  await account.validateKey(clean, s.steamid);
  // 'encrypted' normally; 'memory' if the OS offers no encryption (then it's never written to disk).
  const storage = s.setKey(clean);
  dataCache = null;
  return { storage };
});

// Remove the key, sign out, or skip the first-run sign-in screen.
ipcMain.handle('account:clearKey', () => { accountStore().clearKey(); dataCache = null; return accountState(); });
ipcMain.handle('account:signOut', () => { accountStore().signOut(); dataCache = null; achievementsCache.clear(); return accountState(); });
ipcMain.handle('account:dismissFirstRun', () => { accountStore().dismissFirstRun(); });

// Profile, owned games and friends from the Steam Web API, reused for 5 minutes unless `force` (the Refresh button).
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

// Every achievement for one game: progress, names, icons and rarity.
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
// Just the friends list with current status (lighter than account:data).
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

// Opens one of the two allowed Steam web pages in the player's browser; any other value is refused.
ipcMain.handle('account:openWeb', async (_e, page) => {
  if (!Object.prototype.hasOwnProperty.call(WEB_PAGES, page)) throw new Error('Blocked URL');
  await shell.openExternal(WEB_PAGES[page]);
});

// ---------- updates ----------
// The update the interface was told about; downloads are only allowed for this one.
let lastUpdate = null; // result of the last successful check
// Path of the downloaded, checksum-verified installer.
let downloadedInstaller = null;
// Installing replaces the Windows install, so it's only offered in the installed Windows app.
const canInstallUpdates = () => app.isPackaged && process.platform === 'win32';

// Checks downloads/latest.json on GitHub. Errors become a message for the interface, not a crash.
ipcMain.handle('update:check', async () => {
  try {
    lastUpdate = await updater.checkForUpdate(app.getVersion());
    return { ...lastUpdate, canInstall: canInstallUpdates() };
  } catch (e) {
    return { current: app.getVersion(), error: e.message, canInstall: canInstallUpdates() };
  }
});

// Downloads the new installer into the temp folder, reporting progress to the interface as it goes.
ipcMain.handle('update:download', async (e) => {
  if (!lastUpdate || !lastUpdate.available) throw new Error('There is no update to download.');
  if (!canInstallUpdates()) throw new Error('Updates can only be installed in the installed Windows app.');
  downloadedInstaller = await updater.downloadUpdate(lastUpdate, path.join(app.getPath('temp'), 'cool-steam-interface-update'), {
    // p is 0..1; skip if the window was closed meanwhile.
    onProgress: (p) => { if (!e.sender.isDestroyed()) e.sender.send('update:progress', p); },
  });
  return { ready: true };
});

// Runs the downloaded installer and closes the launcher so its files can be replaced.
ipcMain.handle('update:install', () => {
  if (!downloadedInstaller || !canInstallUpdates()) throw new Error('No downloaded update to install.');
  // The installer closes this app itself if it's still running, then offers to launch the new version.
  const { spawn } = require('child_process');
  // detached + unref: the installer keeps running after this app quits.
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

// Start-up: protocols can only be handled once Electron is ready.
app.whenReady().then(() => { registerThumbProtocol(); createWindow(); });
// Closing the window quits the app (no hidden background process).
app.on('window-all-closed', () => app.quit());
