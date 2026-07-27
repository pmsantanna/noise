const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ruido', {
  setClickThrough: (v) => ipcRenderer.invoke('window:set-click-through', v),
  setAlwaysOnTop: (v) => ipcRenderer.invoke('window:set-always-on-top', v),
  hide: () => ipcRenderer.invoke('window:hide'),
  platform: () => ipcRenderer.invoke('platform'),
})
