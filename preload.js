'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('steamApi', {
  library: () => ipcRenderer.invoke('steam:library'),
  open: (url) => ipcRenderer.invoke('steam:open', url),
  quit: () => ipcRenderer.invoke('app:quit'),
});
