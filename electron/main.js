const { app, BrowserWindow, Tray, Menu, ipcMain, session, desktopCapturer, screen, nativeImage } = require('electron')
const path = require('path')

const MARGIN = 24

// mesma proporção nos três: o orbe ocupa a mesma fatia da janela em
// qualquer tamanho
const SIZES = {
  mini:   { label: 'Mini',   width: 160, height: 190 },
  small:  { label: 'Small',  width: 200, height: 238 },
  medium: { label: 'Medium', width: 260, height: 309 },
  large:  { label: 'Large',  width: 320, height: 380 },
}
const DEFAULT_SIZE = 'large'

// A mesma lista que o renderer usa. Em JSON justamente para caber nos dois
// lados: aqui é CommonJS e não dá para importar o módulo ES de src/.
const THEMES = require('../shared/themes.json')
const spotify = require('./spotify')
const desktop = require('./desktop')
const { buscar } = require('./rede')
const { createLyricsController, chave } = require('./lyricsClient')

let win = null
let tray = null

// espelho do que o renderer está mostrando, só para o menu do tray refletir
// o estado real dos botões
const ui = {
  listening: false,
  pinned: true,
  ghost: false,
  spectrum: true,
  mesh: true,
  size: DEFAULT_SIZE,
  theme: 'aurora',
  skin: 'wire',
}

const SKINS = {
  wire: 'Wireframe',
  hexcore: 'Hexcore',
  sigil: 'Sigil  (chrome)',
  lyrics: 'Lyrics  (Spotify)',
}

/* ---------------------------------------------------------------------
 * Letra sincronizada.
 *
 * O renderer não pergunta a posição sessenta vezes por segundo — recebe as
 * linhas uma vez e uma âncora (posição + instante da leitura) e toca o
 * próprio relógio a partir dali. A consulta ao Spotify só reancora.
 *
 * Reancorar importa porque relógio local escorrega, e porque pausa e busca
 * mudam a posição sem aviso; sem a consulta periódica a letra seguiria
 * correndo com a música parada.
 * ------------------------------------------------------------------- */

const INTERVALO_TOCANDO = 3000
const INTERVALO_PARADO = 8000

let relogioLetra = null
// a última leitura de reprodução: quando a busca termina por fora do laço,
// a letra sai na hora com a âncora mais recente em vez de esperar a
// próxima consulta
let ultimaLeitura = null

// detalhe técnico (código HTTP, endpoint, tentativa) só aparece na tela
// com RUIDO_DEBUG=1, e mesmo assim como tooltip; o lugar dele é o log
const DEBUG = Boolean(process.env.RUIDO_DEBUG)

const letras = createLyricsController({
  fetch: buscar,
  log: (d) => console.warn('[lyrics]', JSON.stringify(d)),
  // a busca termina fora do laço; só sai se ainda for a faixa tocando
  onChange: (key, estado) => {
    if (ultimaLeitura && chave(ultimaLeitura.track) === key) enviarLeitura(ultimaLeitura, estado)
  },
})

function enviarLetra(payload) {
  if (win && !win.isDestroyed()) win.webContents.send('lyrics:state', payload)
}

/**
 * O botão "Connect Spotify" depende só do estado da conexão.
 *
 * Aparece numa única situação: nada detectado localmente, a integração
 * Web configurada (tem Client ID) e sem token. Falha de letra não entra
 * na conta — antes entrava, e o botão surgia ao lado de um 503 do LRCLIB
 * com o Spotify do desktop tocando normalmente.
 */
function mostrarConectar(detectouLocal) {
  return !detectouLocal && Boolean(spotify.clientId()) && !spotify.connected()
}

function enviarLeitura(leitura, estado) {
  const e = estado || { status: 'loading', lines: [] }
  enviarLetra({
    status: e.status,
    lines: e.lines,
    debug: DEBUG ? (e.detalhe || null) : null,
    showConnect: leitura.showConnect,
    fonte: leitura.fonte,
    track: leitura.track,
    progressMs: leitura.progressMs,
    at: leitura.at,
    playing: leitura.playing,
  })
}

async function checarLetra() {
  let atual = null
  let detectouLocal = false
  let falha = null

  /* A fonte local primeiro.
   *
   * Ela não precisa de autorização, não tem cota, não passa pela rede e —
   * o que motivou tudo isto — enxerga o aplicativo de desktop, que é
   * justamente o que o Spotify Connect costuma não publicar. A API fica
   * para o resto: Linux, ou o Spotify tocando em outro aparelho. */
  try {
    atual = await desktop.nowPlaying()
    detectouLocal = Boolean(atual && atual.track)
  } catch { /* sem fonte local: segue para a API */ }

  if (!atual) {
    try {
      atual = await spotify.nowPlaying()
    } catch (e) {
      falha = String((e && e.message) || e)
    }
  }

  const showConnect = mostrarConectar(detectouLocal)

  if (!atual || !atual.track) {
    ultimaLeitura = null
    letras.stop()
    // conectado e mesmo assim sem resposta é a API que caiu; o resto é
    // silêncio comum. O motivo técnico vai para o log, não para a tela
    const caiu = !atual && spotify.connected()
    if (caiu) console.warn('[now-playing]', falha || desktop.motivo() || 'sem resposta')
    enviarLetra({
      status: caiu ? 'source-error' : 'idle',
      debug: DEBUG ? (falha || desktop.motivo() || null) : null,
      showConnect,
    })
    return INTERVALO_PARADO
  }

  ultimaLeitura = {
    track: atual.track,
    fonte: atual.fonte || 'api',
    progressMs: atual.progressMs,
    at: atual.at,
    playing: atual.playing,
    showConnect,
  }
  enviarLeitura(ultimaLeitura, letras.track(atual.track))

  return atual.playing ? INTERVALO_TOCANDO : INTERVALO_PARADO
}

function ligarLetra() {
  if (relogioLetra) return
  const rodar = async () => {
    const espera = await checarLetra()
    if (relogioLetra) relogioLetra = setTimeout(rodar, espera)
  }
  relogioLetra = setTimeout(rodar, 0)
}

function desligarLetra() {
  if (relogioLetra) clearTimeout(relogioLetra)
  relogioLetra = null
  ultimaLeitura = null
  letras.stop()
  // o leitor local do Windows é um processo de verdade: fechar a pele tem
  // que fechar ele junto, senão sobra um PowerShell rodando à toa
  desktop.parar()
}

/** Canto inferior direito do monitor onde o cursor está. */
function cornerPosition() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height } = display.workArea
  const { width: w, height: h } = SIZES[ui.size]
  return {
    x: Math.round(x + width - w - MARGIN),
    y: Math.round(y + height - h - MARGIN),
  }
}

/**
 * Troca o tamanho ancorando o canto inferior direito.
 *
 * Ancorar importa: o orbe mora num canto da tela, e crescer a partir do
 * canto superior esquerdo empurraria a janela para fora dele.
 */
function applySize(name) {
  if (!SIZES[name]) return
  ui.size = name
  refreshTray()
  if (!win) return

  const { width, height } = SIZES[name]
  const b = win.getBounds()
  const right = b.x + b.width
  const bottom = b.y + b.height

  win.setBounds({ x: right - width, y: bottom - height, width, height })
}

/**
 * Altura sob medida, para quando o orbe é desligado e sobra só a tira.
 *
 * Quem mede é o renderer: a moldura encolhe por media query, então a
 * altura do conteúdo depende da largura de um jeito que só o CSS sabe.
 * Zero devolve a janela à altura cheia do tamanho escolhido.
 *
 * Ancorado embaixo, como a troca de tamanho — a tira fica onde a base do
 * orbe estava, em vez de saltar para o topo.
 */
function applyHeight(px) {
  if (!win) return
  const target = px > 0
    ? Math.max(40, Math.round(px))
    : SIZES[ui.size].height

  const b = win.getBounds()
  if (b.height === target) return
  win.setBounds({ x: b.x, y: b.y + b.height - target, width: b.width, height: target })
}

function createWindow() {
  const { x, y } = cornerPosition()
  const { width, height } = SIZES[ui.size]

  win = new BrowserWindow({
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
    {
      label: 'Spectrum',
      type: 'checkbox',
      checked: ui.spectrum,
      click: () => command('toggle-spectrum'),
    },
    {
      label: 'Mesh',
      type: 'checkbox',
      checked: ui.mesh,
      click: () => command('toggle-mesh'),
    },
    { type: 'separator' },
    {
      label: 'Skin',
      submenu: Object.entries(SKINS).map(([name, label]) => ({
        label,
        type: 'radio',
        checked: ui.skin === name,
        click: () => command(`skin:${name}`),
      })),
    },
    {
      label: 'Theme',
      submenu: Object.entries(THEMES).map(([name, { label }]) => ({
        label,
        type: 'radio',
        checked: ui.theme === name,
        click: () => command(`theme:${name}`),
      })),
    },
    {
      label: 'Size',
      submenu: Object.entries(SIZES).map(([name, { label, width, height }]) => ({
        label: `${label}  ${width}×${height}`,
        type: 'radio',
        checked: ui.size === name,
        click: () => applySize(name),
      })),
    },
    { type: 'separator' },
    {
      // a integração Web é reserva da fonte local (Linux, outro aparelho):
      // sem Client ID ela está desligada e o item só diz isso
      label: 'Sources',
      submenu: [
        { label: 'Spotify desktop (local)', type: 'checkbox', checked: desktop.disponivel(), enabled: false },
        spotify.connected()
          ? { label: 'Spotify Web: connected', enabled: false }
          : spotify.clientId()
            ? { label: 'Connect Spotify Web…', click: () => command('spotify:connect') }
            : { label: 'Spotify Web: off (no Client ID)', enabled: false },
      ],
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
  // o loop só roda enquanto a pele de letra está à vista: sem isso o app
  // ficaria consultando o Spotify de minuto a minuto sem ninguém olhando
  if (ui.skin === 'lyrics' && ui.mesh) ligarLetra()
  else desligarLetra()
})

ipcMain.handle('spotify:connect', async () => {
  try {
    await spotify.authorize()
    if (ui.skin === 'lyrics') { desligarLetra(); ligarLetra() }
    refreshTray()
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String(e.message || e) }
  }
})

// "Try again": esquece o cache negativo da faixa e recomeça a sequência
ipcMain.handle('lyrics:retry', () => { letras.retry() })

ipcMain.handle('spotify:status', () => ({
  connected: spotify.connected(),
  temClientId: Boolean(spotify.clientId()),
  redirect: spotify.REDIRECT,
}))

ipcMain.on('ui:height', (_e, px) => applyHeight(px))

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

// o leitor local é um processo filho: sair sem matá-lo deixaria um
// PowerShell órfão imprimindo em ninguém
app.on('before-quit', () => desktop.parar())
