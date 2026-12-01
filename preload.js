'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('steamApi', {
  library: () => ipcRenderer.invoke('steam:library'),
  details: (appid) => ipcRenderer.invoke('steam:details', appid),
  open: (url) => ipcRenderer.invoke('steam:open', url),
  quit: () => ipcRenderer.invoke('app:quit'),
  minimize: () => ipcRenderer.invoke('app:minimize'),
});
