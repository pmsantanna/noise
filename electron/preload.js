const { contextBridge, ipcRenderer } = require('electron')

/** Assina um canal main → renderer; devolve o cancelamento. */
function ouvir(canal, fn) {
  const handler = (_e, payload) => fn(payload)
  ipcRenderer.on(canal, handler)
  return () => ipcRenderer.removeListener(canal, handler)
}

contextBridge.exposeInMainWorld('noise', {
  setClickThrough: (v) => ipcRenderer.invoke('window:set-click-through', v),
  setAlwaysOnTop: (v) => ipcRenderer.invoke('window:set-always-on-top', v),
  hide: () => ipcRenderer.invoke('window:hide'),
  platform: () => ipcRenderer.invoke('platform'),

  /** Ações disparadas pelo menu do tray. */
  onCommand: (fn) => ouvir('tray:command', fn),

  /** Mantém as marcações do menu do tray em sincronia com os botões. */
  reportState: (state) => ipcRenderer.send('ui:state', state),

  /** Altura medida do conteúdo com a skin desligada; 0 devolve a altura cheia. */
  setHeight: (px) => ipcRenderer.send('ui:height', px),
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
  setSkin: (id) => ipcRenderer.invoke('skin:set', id),

  /** Now playing e letra, empurrados pelo processo principal. */
  getState: () => ipcRenderer.invoke('np:get'),
  onNowPlaying: (fn) => ouvir('np:update', fn),
  onLyrics: (fn) => ouvir('lyrics:update', fn),
  setLyricsOffset: (trackKey, offsetMs) => ipcRenderer.invoke('lyrics:offset', { trackKey, offsetMs }),
  pinSource: (app) => ipcRenderer.invoke('np:pin-source', app),
  retryLyrics: () => ipcRenderer.invoke('lyrics:retry'),

  connectSpotify: () => ipcRenderer.invoke('spotify:connect'),
  spotifyStatus: () => ipcRenderer.invoke('spotify:status'),
})
