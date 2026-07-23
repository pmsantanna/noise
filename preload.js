const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('app', {
  quit: () => ipcRenderer.send('app:quit'),
  minimize: () => ipcRenderer.send('win:minimize'),
});
