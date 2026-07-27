const { app, BrowserWindow, Tray, Menu, ipcMain, session, desktopCapturer, screen, nativeImage } = require('electron')
const path = require('path')

const WIDTH = 320
const HEIGHT = 380
const MARGIN = 24

let win = null
let tray = null

// espelho do que o renderer está mostrando, só para o menu do tray refletir
// o estado real dos botões
const ui = { listening: false, pinned: true, ghost: false }

/** Canto inferior direito do monitor onde o cursor está. */
function cornerPosition() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height } = display.workArea
  return {
    x: Math.round(x + width - WIDTH - MARGIN),
    y: Math.round(y + height - HEIGHT - MARGIN),
  }
}

function createWindow() {
  const { x, y } = cornerPosition()

  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // acima de telas cheias, sem roubar foco
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  win.on('closed', () => { win = null })
}

/**
 * Captura de áudio do sistema (loopback).
 *
 * O renderer chama getDisplayMedia; este handler responde com a fonte.
 * `audio: 'loopback'` entrega o que está saindo pelos alto-falantes —
 * suportado no Windows. Em macOS/Linux o handler devolve só vídeo e o
 * renderer cai no modo arquivo.
 */
function installDisplayMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          callback({
            video: sources[0],
            audio: process.platform === 'win32' ? 'loopback' : undefined,
          })
        })
        .catch(() => callback({}))
    },
    { useSystemPicker: false }
  )
}

/** Manda o renderer executar a ação; ele continua sendo a fonte da verdade. */
function command(name) {
  if (!win) return
  win.show()
  win.webContents.send('tray:command', name)
}

/**
 * O menu carrega as mesmas ações da barra de botões.
 *
 * Isso não é conveniência: com o Ghost ligado a janela ignora o mouse, e o
 * tray vira o único jeito de desligar.
 */
function trayMenu() {
  return Menu.buildFromTemplate([
    {
      label: ui.listening ? 'Stop' : 'Listen to system audio',
      click: () => command(ui.listening ? 'stop' : 'listen'),
    },
    { type: 'separator' },
    {
      label: 'Pin',
      type: 'checkbox',
      checked: ui.pinned,
      click: () => command('toggle-pin'),
    },
    {
      label: 'Ghost',
      type: 'checkbox',
      checked: ui.ghost,
      click: () => command('toggle-ghost'),
    },
    { type: 'separator' },
    { label: 'Show', click: () => { win ? win.show() : createWindow() } },
    { label: 'Hide', click: () => win && win.hide() },
    {
      label: 'Reset position',
      click: () => {
        if (!win) return
        const { x, y } = cornerPosition()
        win.setPosition(x, y)
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ])
}

function refreshTray() {
  if (tray) tray.setContextMenu(trayMenu())
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png'))
  tray = new Tray(icon)
  tray.setToolTip('Ruido')
  refreshTray()
  tray.on('click', () => {
    if (!win) return createWindow()
    win.isVisible() ? win.hide() : win.show()
  })
}

// ---- IPC ----

ipcMain.handle('window:set-click-through', (_e, enabled) => {
  if (!win) return false
  // forward mantém o hover funcionando para reativar pelo tray
  win.setIgnoreMouseEvents(Boolean(enabled), { forward: true })
  return Boolean(enabled)
})

ipcMain.handle('window:set-always-on-top', (_e, enabled) => {
  if (!win) return false
  win.setAlwaysOnTop(Boolean(enabled), 'screen-saver')
  return Boolean(enabled)
})

ipcMain.handle('window:hide', () => { win && win.hide() })

ipcMain.handle('platform', () => process.platform)

// o renderer avisa o que mudou; o menu do tray reflete
ipcMain.on('ui:state', (_e, state) => {
  Object.assign(ui, state)
  refreshTray()
})

// ---- lifecycle ----

app.whenReady().then(() => {
  installDisplayMediaHandler()
  createWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// fica vivo na bandeja mesmo sem janela
app.on('window-all-closed', (e) => { e.preventDefault?.() })
