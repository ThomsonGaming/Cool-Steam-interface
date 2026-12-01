'use strict';
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('steamApi', {
  library: () => ipcRenderer.invoke('steam:library'),
  details: (appid) => ipcRenderer.invoke('steam:details', appid),
  store: {
    front: () => ipcRenderer.invoke('store:front'),
    search: (term) => ipcRenderer.invoke('store:search', term),
  },
  open: (url) => ipcRenderer.invoke('steam:open', url),
  quit: () => ipcRenderer.invoke('app:quit'),
  minimize: () => ipcRenderer.invoke('app:minimize'),
  // Drops decoded images and other caches the page no longer shows.
  freeMemory: () => webFrame.clearCache(),
  thumbs: true,
  clipboardText: () => ipcRenderer.invoke('app:clipboardText'),
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onProgress: (cb) => {
      const handler = (_e, p) => cb(p);
      ipcRenderer.on('update:progress', handler);
      return () => ipcRenderer.removeListener('update:progress', handler);
    },
  },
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
