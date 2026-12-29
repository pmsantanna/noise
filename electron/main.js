const { app, BrowserWindow, Tray, Menu, ipcMain, session, desktopCapturer, screen, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')

const APP_ID = 'dev.pedro.noise'
const MARGIN = 24

/* O nome do app vem do package.json (`productName`), e é dele que o
 * Electron tira a pasta `userData`. Fixar aqui também garante o nome certo
 * quando o app roda com `electron .` sem empacotar. */
app.setName('Noise')
app.setPath('userData', path.join(app.getPath('appData'), 'Noise'))

// A mesma lista que o renderer usa. Em JSON justamente para caber nos dois
// lados: aqui é CommonJS e não dá para importar o módulo ES de src/.
const SKINS = require('../shared/skins.json')
const spotify = require('./spotify')
const desktop = require('./desktop')
const { buscar } = require('./rede')
const { createLyricsController } = require('./lyricsClient')
const { createLyricsStore } = require('./lyricsStore')
const { createSessionTracker } = require('./sessions')
const { createNowPlaying } = require('./nowPlaying')
const { createSmtcSupervisor } = require('./smtc')
const { createSettings, migrarPasta } = require('./settings')
const { appKey } = require('./apps')

/* --------------------------------------------------------------------
 * Tamanho da janela.
 *
 * Cada skin declara o próprio tamanho cheio (shared/skins.json); os
 * tamanhos do menu são escalas dele.
 * ------------------------------------------------------------------ */

const SIZES = {
  mini:   { label: 'Mini',   scale: 0.5 },
  small:  { label: 'Small',  scale: 0.625 },
  medium: { label: 'Medium', scale: 0.8125 },
  large:  { label: 'Large',  scale: 1 },
}
const DEFAULT_SIZE = 'large'

let win = null
let tray = null

// o estado da janela que não vai para o settings.json
const ui = {
  listening: false,   // quem sabe é o renderer, que avisa
  pinned: true,
  ghost: false,
  size: DEFAULT_SIZE,
  extraHeight: 0,   // a faixa de letra embaixo da skin, medida pelo renderer
}

// detalhe técnico (código HTTP, endpoint, tentativa) só aparece na tela
// com NOISE_DEBUG=1, e mesmo assim como tooltip; o lugar dele é o log
const DEBUG = Boolean(process.env.NOISE_DEBUG)

/* --------------------------------------------------------------------
 * Configurações, cache e migração do nome antigo.
 * ------------------------------------------------------------------ */

/**
 * O app se chamava de outro jeito, e o `userData` sai do nome. Na primeira
 * execução com o nome novo, o que existir na pasta antiga é copiado. As
 * duas grafias porque em desenvolvimento a pasta saía do `name` do
 * package.json (minúsculo) e empacotado, do `productName`.
 */
function migrarUserData() {
  const destino = app.getPath('userData')
  const base = app.getPath('appData')
  const antigos = ['ruido', 'Ruido'].map((n) => path.join(base, n))
  for (const origem of antigos) {
    if (!fs.existsSync(origem)) continue
    const copiados = migrarPasta(origem, destino, ['spotify.json', 'settings.json', 'lyrics-cache.json'])
    if (copiados.length) console.log('[migração]', origem, '→', destino, copiados.join(', '))
  }
}

let settings = null
let store = null
let letras = null
let tracker = null
let np = null
let smtc = null

function cfg() {
  return settings.get()
}

function enviar(canal, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(canal, payload)
}

function aplicarConfig(parcial) {
  const antes = cfg()
  const depois = settings.set(parcial)
  enviar('settings:update', depois)
  if (antes.skin !== depois.skin) applyBounds(300)
  // letra ligada/desligada, fonte ou fixação mudaram: a escolha muda junto
  np.recalcular()
  ligarFontes()
  refreshTray()
  return depois
}

/* --------------------------------------------------------------------
 * Fontes do now playing.
 *
 * O sidecar do SMTC fica de pé enquanto o app está aberto — é barato e é
 * dele que a skin tira título e capa, com ou sem letra. A Web API do
 * Spotify só é consultada quando conectada, e o AppleScript só no macOS.
 * ------------------------------------------------------------------ */

const INTERVALO_TOCANDO = 3000
const INTERVALO_PARADO = 8000

let relogioWeb = null
let relogioMac = null
let falhaWeb = null

/**
 * O executável do sidecar.
 *
 * Empacotado, ele vai em `resources/sidecar` (extraResources do
 * electron-builder). Em desenvolvimento, em `sidecar/bin/publish`, onde o
 * `npm run build:sidecar` o deixa. `NOISE_SIDECAR` aponta outro — um
 * `.js` roda com o Node do próprio Electron, o que permite testar o fluxo
 * inteiro com um sidecar falso em qualquer sistema.
 *
 * O sidecar recebe `--parent <pid>` e sai sozinho se o Noise morrer sem
 * passar pelo before-quit (crash, Gerenciador de Tarefas).
 */
function comandoSidecar() {
  const pai = ['--parent', String(process.pid)]
  const forcado = process.env.NOISE_SIDECAR
  if (forcado) {
    if (/\.c?js$/i.test(forcado)) {
      return { cmd: process.execPath, args: [path.resolve(forcado), ...pai], env: { ELECTRON_RUN_AS_NODE: '1' } }
    }
    return { cmd: forcado, args: pai }
  }
  if (process.platform !== 'win32') return null
  const exe = app.isPackaged
    ? path.join(process.resourcesPath, 'sidecar', 'NoiseNowPlaying.exe')
    : path.join(app.getAppPath(), 'sidecar', 'bin', 'publish', 'NoiseNowPlaying.exe')
  return fs.existsSync(exe) ? { cmd: exe, args: pai } : { missing: true, path: exe }
}

function ligarFontes() {
  smtc.start()

  const querWeb = spotify.connected() && cfg().preferredSource !== 'smtc'
  if (querWeb && !relogioWeb) {
    const rodar = async () => {
      let espera = INTERVALO_PARADO
      try {
        const leitura = await spotify.nowPlaying()
        falhaWeb = null
        np.setWeb(leitura)
        if (leitura && leitura.playing) espera = INTERVALO_TOCANDO
      } catch (e) {
        // a Web API caiu: o motivo vai para o log e o SMTC segue sozinho
        falhaWeb = String((e && e.message) || e)
        console.warn('[spotify-web]', falhaWeb)
        np.setWeb(null)
      }
      if (relogioWeb) relogioWeb = setTimeout(rodar, espera)
    }
    relogioWeb = setTimeout(rodar, 0)
  } else if (!querWeb && relogioWeb) {
    clearTimeout(relogioWeb)
    relogioWeb = null
    np.setWeb(null)
  }

  if (desktop.disponivel() && !relogioMac) {
    const rodar = async () => {
      let leitura = null
      try { leitura = await desktop.nowPlaying() } catch {}
      np.setMac(leitura)
      if (relogioMac) relogioMac = setTimeout(rodar, leitura && leitura.playing ? INTERVALO_TOCANDO : INTERVALO_PARADO)
    }
    relogioMac = setTimeout(rodar, 0)
  }
}

function desligarFontes() {
  smtc.stop()
  if (relogioWeb) clearTimeout(relogioWeb)
  if (relogioMac) clearTimeout(relogioMac)
  relogioWeb = null
  relogioMac = null
  np.stop()
}

function iniciarNowPlaying() {
  const userData = app.getPath('userData')
  settings = createSettings({ file: path.join(userData, 'settings.json') })
  store = createLyricsStore({ file: path.join(userData, 'lyrics-cache.json') })
  tracker = createSessionTracker()

  letras = createLyricsController({
    fetch: buscar,
    store,
    log: (d) => console.warn('[lyrics]', JSON.stringify(d)),
    onChange: (key, estado) => np && np.onLyricsChange(key, estado),
  })

  np = createNowPlaying({
    tracker,
    lyrics: letras,
    store,
    debug: DEBUG,
    send: enviar,
    // letra liga com a opção, ou com a skin que é só letra
    settings: () => {
      const c = cfg()
      return { ...c, lyricsActive: c.showLyrics || c.skin === 'lyrics' }
    },
  })

  smtc = createSmtcSupervisor({
    command: comandoSidecar,
    onEvent: (evt) => np.onSidecarEvent(evt),
    onReset: () => np.onSidecarReset(),
    onState: () => refreshTray(),
  })
}

/* --------------------------------------------------------------------
 * Janela
 * ------------------------------------------------------------------ */

function skinAtual() {
  return SKINS[cfg().skin] || SKINS['cd-case']
}

/** Largura e altura que a janela deve ter agora. */
function alvoTamanho() {
  const s = skinAtual().size
  const k = SIZES[ui.size].scale
  const width = Math.round(s.width * k)
  const height = Math.round(s.height * k) + ui.extraHeight
  return { width, height }
}

/** Canto inferior direito do monitor onde o cursor está. */
function cornerPosition() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height } = display.workArea
  const { width: w, height: h } = alvoTamanho()
  return {
    x: Math.round(x + width - w - MARGIN),
    y: Math.round(y + height - h - MARGIN),
  }
}

let animacao = null

/**
 * Leva a janela ao tamanho-alvo, ancorada no canto inferior direito.
 *
 * Ancorar importa: a skin mora num canto da tela, e crescer a partir do
 * canto superior esquerdo empurraria a janela para fora dele. Com `ms`, o
 * caminho é animado (troca de skin); sem, é imediato.
 */
function applyBounds(ms = 0) {
  if (!win || win.isDestroyed()) return
  if (animacao) { clearInterval(animacao); animacao = null }

  const { width, height } = alvoTamanho()
  const de = win.getBounds()
  const right = de.x + de.width
  const bottom = de.y + de.height
  if (de.width === width && de.height === height) return

  if (!ms) {
    win.setBounds({ x: right - width, y: bottom - height, width, height })
    return
  }

  const t0 = Date.now()
  animacao = setInterval(() => {
    if (!win || win.isDestroyed()) { clearInterval(animacao); animacao = null; return }
    const p = Math.min(1, (Date.now() - t0) / ms)
    const e = 1 - Math.pow(1 - p, 3)
    const w = Math.round(de.width + (width - de.width) * e)
    const h = Math.round(de.height + (height - de.height) * e)
    win.setBounds({ x: right - w, y: bottom - h, width: w, height: h })
    if (p >= 1) { clearInterval(animacao); animacao = null }
  }, 16)
}

function createWindow() {
  const { x, y } = cornerPosition()
  const { width, height } = alvoTamanho()

  win = new BrowserWindow({
    title: 'Noise',
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: ui.pinned,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // acima de telas cheias, sem roubar foco
  win.setAlwaysOnTop(ui.pinned, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // o renderer pode ter recarregado: manda de novo tudo que ele precisa
  win.webContents.on('did-finish-load', () => {
    enviar('settings:update', cfg())
    enviar('np:update', np.current())
    enviar('lyrics:update', np.currentLyrics())
  })

  // recriada com o Click-through ligado, continua atravessável
  aplicarCliques()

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

/* --------------------------------------------------------------------
 * Click-through.
 *
 * Duas origens: o Click-through do menu (o usuário pediu que tudo atravesse) e o
 * hit-test do CD Case (só o vazio ao redor do estojo atravessa). O do
 * menu ganha sempre. `forward` mantém os movimentos do mouse chegando ao
 * renderer — é assim que o hit-test percebe o cursor voltando ao estojo.
 * ------------------------------------------------------------------ */

let sobreOpaco = true

function aplicarCliques() {
  if (!win || win.isDestroyed()) return
  const ignorar = ui.ghost || !sobreOpaco
  win.setIgnoreMouseEvents(ignorar, { forward: true })
}

/** Manda o renderer executar uma ação que só ele sabe fazer. */
function command(name) {
  if (!win) return
  win.show()
  win.webContents.send('tray:command', name)
}

/**
 * Liga a captura do áudio do sistema.
 *
 * O Chromium pode exigir um gesto do usuário para o getDisplayMedia, e o
 * clique no menu do tray não conta como gesto na página. O segundo
 * argumento do executeJavaScript faz ele contar.
 */
async function ouvirSistema() {
  if (!win) return
  try { await win.webContents.executeJavaScript('void 0', true) } catch {}
  command('listen')
}

/* --------------------------------------------------------------------
 * Tray: todos os controles do app. Na janela não há botão nenhum.
 * ------------------------------------------------------------------ */

const ESTADO_SMTC = {
  off: 'System media: off',
  starting: 'System media: starting…',
  running: 'System media: on',
  restarting: 'System media: restarting…',
  unsupported: 'System media: not available on this Windows (needs 10 1809+)',
  missing: 'System media: sidecar not built (npm run build:sidecar)',
  unavailable: 'System media: Windows only',
}

const ROTULO_FONTE = {
  auto: 'Automatic',
  smtc: 'System media only',
  'spotify-web': 'Spotify Web only',
}

const ROTULO_QUALIDADE = { auto: 'Automatic', high: 'High', medium: 'Medium', low: 'Low' }

function menuNowPlaying() {
  const c = cfg()
  const apps = np.apps()
  const fixado = c.pinnedApp ? appKey(c.pinnedApp) : null
  const ignorados = new Set((c.ignoredApps || []).map(appKey))

  // os ignorados continuam no menu mesmo sem tocar, senão não haveria
  // como tirá-los da lista
  const todos = new Map(apps.map((a) => [a.key, a]))
  for (const app of c.ignoredApps || []) {
    if (!todos.has(appKey(app))) todos.set(appKey(app), { key: appKey(app), label: app, app })
  }
  if (c.pinnedApp && !todos.has(fixado)) todos.set(fixado, { key: fixado, label: c.pinnedApp, app: c.pinnedApp })

  const atual = np.current()

  return [
    { label: ESTADO_SMTC[smtc.state()] || ESTADO_SMTC.off, enabled: false },
    { type: 'separator' },
    {
      label: 'Show lyrics',
      type: 'checkbox',
      checked: c.showLyrics,
      click: () => aplicarConfig({ showLyrics: !c.showLyrics }),
    },
    {
      label: 'Visible lines',
      submenu: [1, 3, 5].map((n) => ({
        label: String(n),
        type: 'radio',
        checked: c.visibleLines === n,
        click: () => aplicarConfig({ visibleLines: n }),
      })),
    },
    {
      label: 'Lyrics offset',
      enabled: Boolean(atual),
      submenu: [
        { label: 'Earlier  ( [ )', click: () => command('lyrics:offset:-250') },
        { label: 'Later  ( ] )', click: () => command('lyrics:offset:250') },
        { label: 'Reset', click: () => command('lyrics:offset:reset') },
      ],
    },
    { type: 'separator' },
    {
      label: 'Preferred source',
      submenu: Object.entries(ROTULO_FONTE).map(([id, label]) => ({
        label,
        type: 'radio',
        checked: c.preferredSource === id,
        click: () => aplicarConfig({ preferredSource: id }),
      })),
    },
    {
      label: 'Pin source app',
      submenu: [
        { label: 'None', type: 'radio', checked: !fixado, click: () => aplicarConfig({ pinnedApp: null }) },
        ...[...todos.values()].map((a) => ({
          label: a.label,
          type: 'radio',
          checked: fixado === a.key,
          click: () => aplicarConfig({ pinnedApp: a.app }),
        })),
      ],
    },
    {
      label: 'Ignore apps',
      enabled: todos.size > 0,
      submenu: todos.size
        ? [...todos.values()].map((a) => ({
            label: a.label,
            type: 'checkbox',
            checked: ignorados.has(a.key),
            click: () => {
              const lista = (c.ignoredApps || []).filter((x) => appKey(x) !== a.key)
              if (!ignorados.has(a.key)) lista.push(a.app)
              aplicarConfig({ ignoredApps: lista })
            },
          }))
        : [{ label: 'Nothing playing yet', enabled: false }],
    },
    { type: 'separator' },
    // a integração Web é reserva e complemento (outro aparelho, Linux):
    // sem Client ID ela está desligada e o item só diz isso
    spotify.connected()
      ? { label: falhaWeb ? 'Spotify Web: not answering' : 'Spotify Web: connected', enabled: false }
      : spotify.clientId()
        ? { label: 'Connect Spotify Web…', click: () => command('spotify:connect') }
        : { label: 'Spotify Web: off (no Client ID)', enabled: false },
  ]
}

/* Iniciar com o Windows: a mesma chave do registro que a opção do
 * instalador escreve (build/installer.nsh), com o APP_ID de nome. Só no app
 * instalado: em desenvolvimento registraria o electron.exe cru. */
const podeIniciarComWindows = () => process.platform === 'win32' && app.isPackaged
const iniciaComWindows = () => app.getLoginItemSettings().launchItems
  .some((i) => i.name === APP_ID && i.enabled)

function trayMenu() {
  const c = cfg()
  return Menu.buildFromTemplate([
    {
      label: ui.listening ? 'Stop' : 'Listen to system audio',
      click: () => (ui.listening ? command('stop') : ouvirSistema()),
    },
    { type: 'separator' },
    {
      label: 'Skin',
      submenu: Object.entries(SKINS).map(([id, s]) => ({
        label: s.name,
        type: 'radio',
        checked: c.skin === id,
        click: () => aplicarConfig({ skin: id }),
      })),
    },
    {
      label: 'Disc',
      enabled: c.skin === 'cd-case',
      submenu: [
        ...Object.entries(SKINS['cd-case'].discs).map(([id, label]) => ({
          label,
          type: 'radio',
          checked: c.cdVariant === id,
          click: () => aplicarConfig({ cdVariant: id }),
        })),
        { type: 'separator' },
        {
          label: 'Artwork behind the disc',
          type: 'checkbox',
          checked: c.cdInlay,
          click: () => aplicarConfig({ cdInlay: !c.cdInlay }),
        },
      ],
    },
    {
      label: 'Size',
      submenu: Object.entries(SIZES).map(([name, { label, scale }]) => {
        const s = skinAtual().size
        return {
          label: `${label}  ${Math.round(s.width * scale)}×${Math.round(s.height * scale)}`,
          type: 'radio',
          checked: ui.size === name,
          click: () => { ui.size = name; applyBounds(200); refreshTray() },
        }
      }),
    },
    {
      label: 'Graphics quality',
      submenu: Object.entries(ROTULO_QUALIDADE).map(([id, label]) => ({
        label,
        type: 'radio',
        checked: c.quality === id,
        click: () => aplicarConfig({ quality: id }),
      })),
    },
    { label: 'Now playing', submenu: menuNowPlaying() },
    { type: 'separator' },
    {
      label: 'Always on top',
      type: 'checkbox',
      checked: ui.pinned,
      click: () => {
        ui.pinned = !ui.pinned
        if (win) win.setAlwaysOnTop(ui.pinned, 'screen-saver')
        refreshTray()
      },
    },
    {
      label: 'Click-through',
      type: 'checkbox',
      checked: ui.ghost,
      click: () => { ui.ghost = !ui.ghost; aplicarCliques(); refreshTray() },
    },
    ...(podeIniciarComWindows() ? [{
      label: 'Start with Windows',
      type: 'checkbox',
      checked: iniciaComWindows(),
      click: () => {
        app.setLoginItemSettings({ openAtLogin: !iniciaComWindows(), name: APP_ID })
        refreshTray()
      },
    }] : []),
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

// o menu é refeito a cada mudança de sessão; junta rajadas
let menuPendente = null
function refreshTray() {
  if (!tray || menuPendente) return
  menuPendente = setTimeout(() => {
    menuPendente = null
    if (tray) tray.setContextMenu(trayMenu())
  }, 50)
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray.png'))
  tray = new Tray(icon)
  tray.setToolTip('Noise')
  refreshTray()
  tray.on('click', () => {
    if (!win) return createWindow()
    win.isVisible() ? win.hide() : win.show()
  })
}

/* --------------------------------------------------------------------
 * IPC
 * ------------------------------------------------------------------ */

// CD Case: o cursor está sobre o estojo (ou sobre a faixa de letra)?
ipcMain.on('window:hit-test', (_e, over) => {
  const v = Boolean(over)
  if (v === sobreOpaco) return
  sobreOpaco = v
  aplicarCliques()
})

/* Arrasto à mão: enquanto o botão está apertado, a janela segue o cursor.
 * Teto de 30 s, para um 'stop' perdido não deixar a janela grudada. */
let arrasto = null
ipcMain.on('window:drag', (_e, fase) => {
  if (arrasto) { clearInterval(arrasto.id); clearTimeout(arrasto.teto); arrasto = null }
  if (fase !== 'start' || !win || win.isDestroyed()) return
  const c = screen.getCursorScreenPoint()
  const [x, y] = win.getPosition()
  const dx = c.x - x
  const dy = c.y - y
  arrasto = {
    id: setInterval(() => {
      if (!win || win.isDestroyed()) return
      const p = screen.getCursorScreenPoint()
      win.setPosition(p.x - dx, p.y - dy)
    }, 16),
    teto: setTimeout(() => { if (arrasto) { clearInterval(arrasto.id); arrasto = null } }, 30000),
  }
})

ipcMain.handle('platform', () => process.platform)

// o renderer avisa se a captura está ligada; o menu do tray reflete
ipcMain.on('ui:state', (_e, state) => {
  ui.listening = Boolean(state && state.listening)
  refreshTray()
})

// estado atual quando o renderer carrega ou recarrega (o push do
// did-finish-load pode chegar antes de o React assinar os canais)
ipcMain.handle('np:get', () => ({ np: np.current(), lyrics: np.currentLyrics() }))

ipcMain.handle('settings:get', () => cfg())
ipcMain.handle('settings:set', (_e, parcial) => aplicarConfig(parcial || {}))

ipcMain.handle('lyrics:offset', (_e, { trackKey, offsetMs } = {}) => {
  if (!trackKey) return 0
  return np.setOffset(trackKey, Number(offsetMs) || 0)
})

// "Try again": esquece o cache negativo da faixa e recomeça a sequência
ipcMain.handle('lyrics:retry', () => { letras.retry() })

ipcMain.handle('spotify:connect', async () => {
  try {
    await spotify.authorize()
    ligarFontes()
    refreshTray()
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String(e.message || e) }
  }
})

ipcMain.handle('spotify:status', () => ({
  connected: spotify.connected(),
  temClientId: Boolean(spotify.clientId()),
  redirect: spotify.REDIRECT,
}))

// a faixa de letra embaixo da skin: a janela cresce para ela em vez de
// espremer a skin
ipcMain.on('ui:extra-height', (_e, px) => {
  const v = Math.max(0, Math.round(Number(px) || 0))
  if (v === ui.extraHeight) return
  ui.extraHeight = v
  applyBounds(150)
})

/* --------------------------------------------------------------------
 * Ciclo de vida
 * ------------------------------------------------------------------ */

if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

// abrir pelo atalho com o Noise já rodando mostra a janela que existe, em
// vez de pôr uma segunda case por cima da primeira
const unico = app.requestSingleInstanceLock()
if (!unico) app.quit()
app.on('second-instance', () => { if (win) win.show(); else if (app.isReady()) createWindow() })

app.whenReady().then(() => {
  if (!unico) return
  migrarUserData()
  iniciarNowPlaying()
  installDisplayMediaHandler()
  createWindow()
  createTray()
  ligarFontes()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// fica vivo na bandeja mesmo sem janela
app.on('window-all-closed', (e) => { e.preventDefault?.() })

// o sidecar é um processo filho: sair sem matá-lo deixaria um órfão
// imprimindo para ninguém (ele também sai sozinho ao perder o stdin)
app.on('before-quit', () => {
  if (smtc) desligarFontes()
  if (store) store.flush()
})
