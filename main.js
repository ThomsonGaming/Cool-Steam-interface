'use strict';
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { scanSteamLibrary } = require('./src/steam');
const { fetchAppDetails } = require('./src/store');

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

ipcMain.handle('steam:library', () => scanSteamLibrary());

ipcMain.handle('steam:details', (_e, appid) => fetchAppDetails(appid));

ipcMain.handle('steam:open', async (_e, url) => {
  if (typeof url !== 'string' || !STEAM_URL.test(url)) throw new Error('Blocked URL');
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('app:quit', () => app.quit());

// Minimize after a game is launched so the game gets focus. Steam opens games in their own
// window; the launcher comes back when the player switches to it (Alt+Tab, taskbar, Steam button).
ipcMain.handle('app:minimize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (win && !win.isMinimized()) win.minimize();
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
