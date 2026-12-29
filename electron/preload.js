const { contextBridge, ipcRenderer } = require('electron')

/** Assina um canal main → renderer; devolve o cancelamento. */
function ouvir(canal, fn) {
  const handler = (_e, payload) => fn(payload)
  ipcRenderer.on(canal, handler)
  return () => ipcRenderer.removeListener(canal, handler)
}

contextBridge.exposeInMainWorld('noise', {
  platform: () => ipcRenderer.invoke('platform'),

  /** Ações disparadas pelo menu do tray. */
  onCommand: (fn) => ouvir('tray:command', fn),

  /** Diz ao menu do tray se há captura de áudio ligada. */
  reportState: (state) => ipcRenderer.send('ui:state', state),

  /** Altura da faixa de letra embaixo da skin: a janela cresce para ela. */
  setExtraHeight: (px) => ipcRenderer.send('ui:extra-height', px),
  /** CD Case: o cursor está sobre algo opaco? Fora dele, os cliques atravessam. */
  hitTest: (over) => ipcRenderer.send('window:hit-test', over),
  /** Arrasto da janela feito à mão ('start' | 'stop'), para conviver com o hit-test. */
  dragWindow: (fase) => ipcRenderer.send('window:drag', fase),

  /** Configurações (skin, letras, qualidade…), donas no processo principal. */
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (parcial) => ipcRenderer.invoke('settings:set', parcial),
  onSettings: (fn) => ouvir('settings:update', fn),

  /** Now playing e letra, empurrados pelo processo principal. */
  getState: () => ipcRenderer.invoke('np:get'),
  onNowPlaying: (fn) => ouvir('np:update', fn),
  onLyrics: (fn) => ouvir('lyrics:update', fn),
  setLyricsOffset: (trackKey, offsetMs) => ipcRenderer.invoke('lyrics:offset', { trackKey, offsetMs }),
  retryLyrics: () => ipcRenderer.invoke('lyrics:retry'),

  connectSpotify: () => ipcRenderer.invoke('spotify:connect'),
  spotifyStatus: () => ipcRenderer.invoke('spotify:status'),
})
