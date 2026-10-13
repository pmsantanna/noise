const { test } = require('node:test')
const assert = require('node:assert/strict')

const { createSessionTracker, selectSession, proximaRevisao, GRACA_PAUSADA_MS } = require('../electron/sessions')
const { appKey, appInfo } = require('../electron/apps')

function snap(id, status, extra = {}) {
  return {
    sessionId: id, app: id.split('#')[0], title: `faixa ${id}`, artist: 'a',
    status, positionMs: 0, durationMs: 200000, lastUpdatedAt: 1, playbackRate: 1, ...extra,
  }
}

function montar() {
  let t = 1000
  const tr = createSessionTracker({ now: () => t })
  return { tr, avancar: (ms) => { t += ms }, agora: () => t }
}

test('apps: chave estável e rótulo', () => {
  assert.equal(appKey('Spotify.exe'), 'spotify')
  assert.equal(appKey('Chrome#3'), 'chrome')
  assert.equal(appKey('AppleInc.AppleMusicWin_nzyj5cx40ttqa!App'), 'appleinc.applemusicwin')
  assert.equal(appInfo('MSEdge').label, 'Edge')
  assert.equal(appInfo('MSEdge').kind, 'browser')
  assert.equal(appInfo('vlc.exe').kind, 'vlc')
})

test('tocando vence pausada', () => {
  const { tr, avancar, agora } = montar()
  tr.ingest(snap('Chrome#1', 'playing'))
  avancar(100)
  tr.ingest(snap('Spotify.exe#2', 'paused'))
  assert.equal(selectSession(tr.list(), { now: agora() }).sessionId, 'Chrome#1')
})

test('duas tocando: vence a que mudou de estado por último', () => {
  const { tr, avancar, agora } = montar()
  tr.ingest(snap('Chrome#1', 'playing'))
  avancar(100)
  tr.ingest(snap('Chrome#2', 'playing'))
  assert.equal(selectSession(tr.list(), { now: agora() }).sessionId, 'Chrome#2')

  // snapshots repetidos da mais antiga (posição, capa) não roubam a vez
  avancar(100)
  tr.ingest(snap('Chrome#1', 'playing', { positionMs: 5000 }))
  assert.equal(selectSession(tr.list(), { now: agora() }).sessionId, 'Chrome#2')
})

test('"changing" entre faixas não faz a outra aba piscar', () => {
  const { tr, avancar, agora } = montar()
  tr.ingest(snap('Chrome#1', 'playing'))
  avancar(100)
  tr.ingest(snap('Chrome#2', 'playing'))
  avancar(100)
  tr.ingest(snap('Chrome#2', 'changing'))
  assert.equal(selectSession(tr.list(), { now: agora(), previousId: 'Chrome#2' }).sessionId, 'Chrome#2')
  avancar(100)
  tr.ingest(snap('Chrome#2', 'playing', { title: 'outra' }))
  assert.equal(selectSession(tr.list(), { now: agora(), previousId: 'Chrome#2' }).sessionId, 'Chrome#2')
})

test('pausada fica 30 s e depois some', () => {
  const { tr, avancar, agora } = montar()
  tr.ingest(snap('Spotify.exe#1', 'playing'))
  avancar(1000)
  tr.ingest(snap('Spotify.exe#1', 'paused'))
  const s = selectSession(tr.list(), { now: agora() })
  assert.equal(s.sessionId, 'Spotify.exe#1')
  assert.equal(proximaRevisao(s, agora()), GRACA_PAUSADA_MS)

  avancar(GRACA_PAUSADA_MS - 1)
  assert.ok(selectSession(tr.list(), { now: agora() }))
  avancar(2)
  assert.equal(selectSession(tr.list(), { now: agora() }), null)
})

test('app fixado e apps ignorados', () => {
  const { tr, agora } = montar()
  tr.ingest(snap('Spotify.exe#1', 'playing'))
  tr.ingest(snap('Chrome#2', 'paused'))
  tr.ingest(snap('Discord.exe#3', 'playing'))

  assert.equal(selectSession(tr.list(), { now: agora(), pinnedApp: 'Chrome' }).sessionId, 'Chrome#2')
  assert.equal(selectSession(tr.list(), { now: agora(), pinnedApp: 'vlc.exe' }), null)
  const sem = selectSession(tr.list(), { now: agora(), ignoredApps: ['Discord.exe', 'Spotify.exe'] })
  assert.equal(sem.sessionId, 'Chrome#2')
})

test('linha do tempo: duração zero, carimbo zero e posição parada', () => {
  const { tr, avancar } = montar()
  assert.equal(tr.ingest(snap('A#1', 'playing', { durationMs: 0 })).timelineOk, false)
  assert.equal(tr.ingest(snap('B#1', 'playing', { lastUpdatedAt: 0 })).timelineOk, false)

  // app que republica a mesma posição com carimbo novo enquanto toca
  let s = tr.ingest(snap('C#1', 'playing', { positionMs: 5000, lastUpdatedAt: 10 }))
  assert.equal(s.timelineOk, true)
  for (let i = 1; i <= 5; i++) {
    avancar(1000)
    s = tr.ingest(snap('C#1', 'playing', { positionMs: 5000, lastUpdatedAt: 10 + i * 1000 }))
  }
  assert.equal(s.timelineOk, false)

  // a próxima faixa ganha o benefício da dúvida de novo
  s = tr.ingest(snap('C#1', 'playing', { title: 'nova', positionMs: 0, lastUpdatedAt: 99999 }))
  assert.equal(s.timelineOk, true)
})

test('capa chega uma vez e é lembrada pelo hash', () => {
  const { tr } = montar()
  tr.ingest(snap('A#1', 'playing', { artworkHash: 'abc', artworkBase64: 'AAAA', artworkMime: 'image/png' }))
  const s = tr.ingest(snap('A#1', 'playing', { artworkHash: 'abc' }))
  assert.equal(tr.artwork(s.artworkHash), 'data:image/png;base64,AAAA')
})
