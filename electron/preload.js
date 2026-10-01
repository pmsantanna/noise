const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('ruido', {
  setClickThrough: (v) => ipcRenderer.invoke('window:set-click-through', v),
  setAlwaysOnTop: (v) => ipcRenderer.invoke('window:set-always-on-top', v),
  hide: () => ipcRenderer.invoke('window:hide'),
  platform: () => ipcRenderer.invoke('platform'),

  /** Ações disparadas pelo menu do tray. Devolve o cancelamento. */
  onCommand: (fn) => {
    const handler = (_e, name) => fn(name)
    ipcRenderer.on('tray:command', handler)
    return () => ipcRenderer.removeListener('tray:command', handler)
  },

  /** Mantém as marcações do menu do tray em sincronia com os botões. */
  reportState: (state) => ipcRenderer.send('ui:state', state),

  /** Altura medida do conteúdo; 0 devolve a altura cheia do tamanho. */
  setHeight: (px) => ipcRenderer.send('ui:height', px),

  /** Letra sincronizada: estado vindo do processo principal. */
  onLyrics: (fn) => {
    const handler = (_e, payload) => fn(payload)
    ipcRenderer.on('lyrics:state', handler)
    return () => ipcRenderer.removeListener('lyrics:state', handler)
  },
  retryLyrics: () => ipcRenderer.invoke('lyrics:retry'),
  connectSpotify: () => ipcRenderer.invoke('spotify:connect'),
  spotifyStatus: () => ipcRenderer.invoke('spotify:status'),
})
