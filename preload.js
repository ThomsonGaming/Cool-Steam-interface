// preload.js: the bridge between the interface (renderer/) and the main process (main.js).
//
// With contextIsolation on, the page can't touch Electron or Node.js. This file runs before the page loads
// and exposes exactly one object, window.steamApi, with a fixed list of functions. Each one sends a named
// request to main.js (ipcRenderer.invoke) and returns a Promise with the answer. Nothing else is reachable.
'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

// window.steamApi in the page. When the page runs in a normal browser (demo mode) this object doesn't exist.
contextBridge.exposeInMainWorld('steamApi', {
  // Installed games found on this PC.
  library: () => ipcRenderer.invoke('steam:library'),
  // Store details for a game page.
  details: (appid) => ipcRenderer.invoke('steam:details', appid),
  // The Store tab: featured lists and store search.
  store: {
    front: () => ipcRenderer.invoke('store:front'),
    search: (term) => ipcRenderer.invoke('store:search', term),
  },
  // Open a steam:// link (play, install, store, chat...).
  open: (url) => ipcRenderer.invoke('steam:open', url),
  // Window control: exit, and minimize after starting a game.
  quit: () => ipcRenderer.invoke('app:quit'),
  minimize: () => ipcRenderer.invoke('app:minimize'),
  // Drops decoded images and other caches the page no longer shows.
  freeMemory: () => webFrame.clearCache(),
  // Tells the page that csi-thumb:// tile thumbnails are available.
  thumbs: true,
  // Read the clipboard (the Paste button in the API key dialog).
  clipboardText: () => ipcRenderer.invoke('app:clipboardText'),
  // Show a Windows notification (friend alerts while the launcher is in the background).
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  // Update checking, downloading and installing.
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    // Listen for download progress (0..1). Returns a function that stops listening.
    onProgress: (cb) => {
      const handler = (_e, p) => cb(p);
      ipcRenderer.on('update:progress', handler);
      return () => ipcRenderer.removeListener('update:progress', handler);
    },
  },
  // Steam account: sign-in, Web API key, profile, friends and achievements.
  account: {
    get: () => ipcRenderer.invoke('account:get'),
    signIn: () => ipcRenderer.invoke('account:signIn'),
    cancelSignIn: () => ipcRenderer.invoke('account:cancelSignIn'),
    setKey: (key) => ipcRenderer.invoke('account:setKey', key),
    clearKey: () => ipcRenderer.invoke('account:clearKey'),
    signOut: () => ipcRenderer.invoke('account:signOut'),
    dismissFirstRun: () => ipcRenderer.invoke('account:dismissFirstRun'),
    data: (force) => ipcRenderer.invoke('account:data', !!force),
    achievements: (appid) => ipcRenderer.invoke('account:achievements', appid),
    friends: () => ipcRenderer.invoke('account:friends'),
    openWeb: (page) => ipcRenderer.invoke('account:openWeb', page),
  },
});
