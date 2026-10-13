const { test } = require('node:test')
const assert = require('node:assert/strict')

const { createNowPlaying, escolherFonte } = require('../electron/nowPlaying')
const { createSessionTracker } = require('../electron/sessions')
const { createLyricsStore } = require('../electron/lyricsStore')

/** Controlador de letra falso: anota as faixas pedidas. */
function letraFalsa() {
  const pedidas = []
  let paradas = 0
  return {
    pedidas,
    paradas: () => paradas,
    track: (t, key) => { pedidas.push(key); return { status: 'loading', lyrics: null } },
    stop: () => { paradas++ },
  }
}

function montar(cfg = {}) {
  let t = 10000
  const enviados = []
  const tracker = createSessionTracker({ now: () => t })
  const lyrics = letraFalsa()
  const np = createNowPlaying({
    tracker,
    lyrics,
    store: createLyricsStore(),
    settings: () => ({ preferredSource: 'auto', pinnedApp: null, ignoredApps: [], lyricsActive: true, ...cfg }),
    send: (canal, payload) => enviados.push({ canal, payload }),
    now: () => t,
    setTimer: () => 0,
    clearTimer: () => {},
  })
  const ultimo = (canal) => [...enviados].reverse().find((e) => e.canal === canal)?.payload
  return { np, enviados, lyrics, ultimo, avancar: (ms) => { t += ms } }
}

function sessao(extra) {
  return {
    type: 'session',
    session: {
      sessionId: 'Chrome#1', app: 'Chrome', title: 'Daft Punk - Get Lucky (Official Video)', artist: 'DaftPunkVEVO',
      status: 'playing', positionMs: 1000, durationMs: 369000, lastUpdatedAt: 5000, playbackRate: 1, ...extra,
    },
  }
}

test('YouTube no Chrome vira NowPlaying normalizado e pede a letra', () => {
  const { np, ultimo, lyrics } = montar()
  np.onSidecarEvent(sessao())
  const n = ultimo('np:update')
  assert.equal(n.source, 'smtc')
  assert.equal(n.artist, 'Daft Punk')
  assert.equal(n.title, 'Get Lucky')
  assert.equal(n.rawTitle, 'Daft Punk - Get Lucky (Official Video)')
  assert.equal(n.appLabel, 'Chrome')
  assert.equal(n.trackKey, 'daft punk|get lucky|369')
  assert.deepEqual(lyrics.pedidas, ['daft punk|get lucky|369'])
  assert.equal(ultimo('lyrics:update').status, 'loading')
})

test('a chave gruda apesar da variação de duração entre leituras', () => {
  const { np, ultimo } = montar()
  np.onSidecarEvent(sessao())
  np.onSidecarEvent(sessao({ durationMs: 369600, positionMs: 2000 }))
  assert.equal(ultimo('np:update').trackKey, 'daft punk|get lucky|369')
})

test('live não busca letra', () => {
  const { np, ultimo, lyrics } = montar()
  np.onSidecarEvent(sessao({ title: 'lofi hip hop radio - beats to relax', artist: 'Lofi Girl', durationMs: 0 }))
  assert.equal(ultimo('np:update').kind, 'stream')
  assert.equal(lyrics.pedidas.length, 0)
  assert.equal(ultimo('lyrics:update').status, 'skipped')
  assert.equal(ultimo('lyrics:update').reason, 'stream')
})

test('vlog com confiança baixa mostra o título e não busca', () => {
  const { np, ultimo, lyrics } = montar()
  np.onSidecarEvent(sessao({ title: 'Minha viagem', artist: 'Fulano', durationMs: 15 * 60000 }))
  assert.ok(ultimo('np:update').confidence < 0.5)
  assert.equal(lyrics.pedidas.length, 0)
  assert.equal(ultimo('lyrics:update').reason, 'low-confidence')
})

test('letras desligadas não buscam', () => {
  const { np, lyrics, ultimo } = montar({ lyricsActive: false })
  np.onSidecarEvent(sessao())
  assert.equal(lyrics.pedidas.length, 0)
  assert.equal(ultimo('lyrics:update').reason, 'off')
})

test('sidecar morreu: as sessões somem e o renderer recebe null', () => {
  const { np, ultimo } = montar()
  np.onSidecarEvent(sessao())
  np.onSidecarReset()
  assert.equal(ultimo('np:update'), null)
})

test('lista de sessões do sidecar: o que não está nela é descartado', () => {
  const { np, ultimo } = montar()
  np.onSidecarEvent(sessao())
  np.onSidecarEvent({ type: 'sessions', ids: ['Spotify.exe#2'] })
  assert.equal(ultimo('np:update'), null)
})

test('pausado: a faixa fica 30 s e some (sem precisar de evento novo)', () => {
  let t = 10000
  const timers = []
  const enviados = []
  const tracker = createSessionTracker({ now: () => t })
  const np = createNowPlaying({
    tracker,
    lyrics: letraFalsa(),
    store: createLyricsStore(),
    settings: () => ({ preferredSource: 'auto', ignoredApps: [], lyricsActive: true }),
    send: (canal, payload) => enviados.push({ canal, payload }),
    now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearTimer: () => {},
  })
  np.onSidecarEvent(sessao({ status: 'paused' }))
  assert.ok(enviados.find((e) => e.canal === 'np:update').payload)
  const revisao = timers[timers.length - 1]
  assert.ok(revisao.ms >= 30000 && revisao.ms < 31000)
  t += revisao.ms
  revisao.fn()
  assert.equal([...enviados].reverse().find((e) => e.canal === 'np:update').payload, null)
})

test('np:update só sai quando algo muda', () => {
  const { np, enviados } = montar()
  np.onSidecarEvent(sessao())
  np.onSidecarEvent(sessao())
  assert.equal(enviados.filter((e) => e.canal === 'np:update').length, 1)
})

test('offset por faixa volta junto com a letra', () => {
  const { np, ultimo } = montar()
  np.onSidecarEvent(sessao())
  np.setOffset('daft punk|get lucky|369', 250)
  assert.equal(ultimo('lyrics:update').offsetMs, 250)
})

/* fonte automática */

const WEB = { source: 'spotify-web', app: 'Spotify', status: 'playing' }
const SPOTIFY_LOCAL = { source: 'smtc', app: 'Spotify.exe', status: 'playing' }
const CHROME = { source: 'smtc', app: 'Chrome', status: 'playing' }

test('automática: Spotify nas duas fontes fica com a Web API', () => {
  assert.equal(escolherFonte({ local: SPOTIFY_LOCAL, web: WEB, preferred: 'auto' }), WEB)
})

test('automática: Web API sem faixa (o 204) deixa o SMTC do Spotify valer', () => {
  assert.equal(escolherFonte({ local: SPOTIFY_LOCAL, web: null, preferred: 'auto' }), SPOTIFY_LOCAL)
})

test('automática: YouTube tocando ganha do Spotify parado em outro aparelho', () => {
  assert.equal(escolherFonte({ local: CHROME, web: { ...WEB, status: 'paused' }, preferred: 'auto' }), CHROME)
})

test('preferência explícita manda', () => {
  assert.equal(escolherFonte({ local: CHROME, web: WEB, preferred: 'smtc' }), CHROME)
  assert.equal(escolherFonte({ local: CHROME, web: WEB, preferred: 'spotify-web' }), WEB)
})

test('Web API conectada no fluxo inteiro: confiável e com capa', () => {
  const { np, ultimo } = montar()
  np.setWeb({
    playing: true, at: 1, progressMs: 500,
    track: { title: 'Get Lucky (feat. Pharrell Williams)', artist: 'Daft Punk, Pharrell Williams', album: 'RAM', durationMs: 248000, artworkUrl: 'https://i.scdn.co/x' },
  })
  const n = ultimo('np:update')
  assert.equal(n.source, 'spotify-web')
  assert.equal(n.title, 'Get Lucky (feat. Pharrell Williams)')
  assert.equal(n.artworkUrl, 'https://i.scdn.co/x')
  assert.equal(n.confidence, 0.95)
})
