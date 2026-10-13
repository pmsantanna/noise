/**
 * Todas as fontes convergem num único `NowPlaying`.
 *
 * Entram: as sessões do SMTC (pelo sidecar), a leitura da Spotify Web API
 * quando conectada e, no macOS, o AppleScript do Spotify. Sai uma faixa só,
 * já normalizada, com a âncora de posição para o renderer extrapolar — e o
 * renderer não sabe de onde ela veio.
 *
 * Também é aqui que se decide se a faixa leva letra (tipo e confiança da
 * normalização) e que o resultado da busca volta para a tela com o offset
 * manual daquela faixa.
 *
 * Sem Electron aqui dentro: o envio para o renderer chega por parâmetro.
 */

const { normalize } = require('./normalize')
const { appInfo, appKey } = require('./apps')
const { selectSession, proximaRevisao } = require('./sessions')
const { chave } = require('./lyricsClient')

const CONFIANCA_MINIMA = 0.5
const TOLERANCIA_DURACAO_MS = 2000

/** Leitura da Web API (ou do AppleScript) no formato de candidata. */
function deLeitura(leitura, source) {
  if (!leitura || !leitura.track) return null
  const t = leitura.track
  return {
    source,
    sessionId: source,
    app: 'Spotify',
    title: t.title || '',
    artist: t.artist || '',
    album: t.album || '',
    status: leitura.playing ? 'playing' : 'paused',
    positionMs: Number(leitura.progressMs) || 0,
    durationMs: Number(t.durationMs) || 0,
    lastUpdatedAt: Number(leitura.at) || 0,
    playbackRate: 1,
    timelineOk: Number(t.durationMs) > 0,
    artworkUrl: t.artworkUrl || null,
    trusted: true,
  }
}

function deSessao(s, tracker) {
  if (!s) return null
  return {
    source: 'smtc',
    sessionId: s.sessionId,
    app: s.app,
    title: s.title,
    artist: s.artist,
    album: s.album,
    status: s.status === 'changing' ? s.efetivo : s.status,
    positionMs: s.positionMs,
    durationMs: s.durationMs,
    lastUpdatedAt: s.lastUpdatedAt,
    playbackRate: s.playbackRate,
    timelineOk: s.timelineOk,
    artworkUrl: tracker.artwork(s.artworkHash),
    trusted: false,
  }
}

/**
 * Qual fonte vence.
 *
 * Automática: a Web API é a preferida quando conectada — dados mais ricos,
 * capa em URL — com duas exceções. Um player local que não é o Spotify e
 * está tocando ganha, porque a Web API nem enxerga o YouTube. E se a Web
 * API não tem faixa (o famoso 204 do cliente de desktop), o SMTC do
 * Spotify segue valendo. Com as duas vendo o mesmo Spotify, fica a Web:
 * é a deduplicação da spec.
 */
function escolherFonte({ local, web, preferred }) {
  if (preferred === 'smtc') return local
  if (preferred === 'spotify-web') return web

  const localTocando = local && local.status === 'playing'
  if (localTocando && appInfo(local.app).kind !== 'spotify') return local
  if (web && (web.status === 'playing' || !localTocando)) return web
  return local || web
}

function createNowPlaying(opts) {
  const {
    tracker,
    lyrics,                        // createLyricsController
    store,                         // createLyricsStore (offsets)
    settings,                      // () => configurações atuais
    send,                          // (canal, payload) => void
    now = () => Date.now(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    debug = false,
  } = opts

  let web = null
  let mac = null
  let escolhidaId = null
  let ultimoNp = null
  let ultimoNpJson = 'null'
  let atual = null               // { identidade, trackKey, durationMs, letra: bool }
  let ultimaLetra = null         // o último estado de letra enviado
  let revisao = null

  function enviarLetra(payload) {
    ultimaLetra = payload
    send('lyrics:update', payload)
  }

  function payloadLetra(trackKey, estado) {
    return {
      trackKey,
      status: estado.status,
      lyrics: estado.lyrics || null,
      offsetMs: store.getOffset(trackKey),
      debug: debug ? (estado.detalhe || null) : null,
    }
  }

  function recalcular() {
    if (revisao) { clearTimer(revisao); revisao = null }
    const cfg = settings()
    const t = now()

    const sessao = selectSession(tracker.list(), {
      now: t,
      pinnedApp: cfg.pinnedApp,
      ignoredApps: cfg.ignoredApps || [],
      previousId: escolhidaId,
    })
    escolhidaId = sessao ? sessao.sessionId : null

    // a pausada some depois da graça sem evento nenhum: alguém tem de
    // acordar para esconder
    const espera = proximaRevisao(sessao, t)
    if (espera != null) revisao = setTimer(recalcular, espera + 10)

    let local = deSessao(sessao, tracker) || mac
    if (local && cfg.pinnedApp && appKey(local.app) !== appKey(cfg.pinnedApp)) local = null
    // app fixado que não é o Spotify tira a Web API da disputa também
    const webValida = cfg.pinnedApp && appKey(cfg.pinnedApp) !== 'spotify' ? null : web
    const c = escolherFonte({ local, web: webValida, preferred: cfg.preferredSource || 'auto' })

    publicar(c, cfg)
  }

  function publicar(c, cfg) {
    if (!c || !c.title) {
      atual = null
      lyrics.stop()
      if (ultimoNpJson !== 'null') {
        ultimoNp = null
        ultimoNpJson = 'null'
        send('np:update', null)
      }
      if (ultimaLetra) { ultimaLetra = null; send('lyrics:update', null) }
      return
    }

    const n = normalize({ app: c.app, title: c.title, artist: c.artist, album: c.album, durationMs: c.durationMs, trusted: c.trusted })

    /* A chave da faixa gruda enquanto for a mesma faixa na mesma fonte.
     * Sem isso, a duração que oscila um segundo entre leituras trocaria a
     * chave — e a letra piscaria. Só uma duração nova de verdade (de 0 para
     * a real, quando o YouTube termina de carregar) gera chave nova. */
    const identidade = `${c.source}|${c.sessionId}|${n.artist}|${n.title}`.toLowerCase()
    let trackKey
    if (atual && atual.identidade === identidade
        && (c.durationMs === 0 || Math.abs(c.durationMs - atual.durationMs) <= TOLERANCIA_DURACAO_MS)) {
      trackKey = atual.trackKey
    } else {
      trackKey = chave({ artist: n.artist, title: n.title, durationMs: c.durationMs })
      atual = { identidade, trackKey, durationMs: c.durationMs }
    }

    const info = appInfo(c.app)
    const np = {
      source: c.source,
      app: c.app,
      appLabel: info.label,
      appKind: info.kind,
      pinned: Boolean(cfg.pinnedApp && appKey(cfg.pinnedApp) === info.key),
      sessionId: c.sessionId,
      artist: n.artist,
      title: n.title,
      featuring: n.featuring,
      album: c.album || '',
      rawTitle: c.title,
      rawArtist: c.artist,
      status: c.status,
      positionMs: c.positionMs,
      durationMs: c.durationMs,
      lastUpdatedAt: c.lastUpdatedAt,
      playbackRate: c.playbackRate,
      timelineOk: Boolean(c.timelineOk),
      artworkUrl: c.artworkUrl || undefined,
      confidence: n.confidence,
      kind: n.kind,
      trackKey,
    }

    const json = JSON.stringify(np)
    if (json !== ultimoNpJson) {
      ultimoNp = np
      ultimoNpJson = json
      send('np:update', np)
    }

    // letra: só faixa de verdade, com confiança, e com letras ligadas
    const leva = cfg.lyricsActive !== false
      && n.kind === 'track' && n.confidence >= CONFIANCA_MINIMA && n.artist && n.title

    if (!leva) {
      lyrics.stop()
      const motivo = cfg.lyricsActive === false ? 'off' : n.kind !== 'track' ? n.kind : 'low-confidence'
      if (!ultimaLetra || ultimaLetra.trackKey !== trackKey || ultimaLetra.reason !== motivo) {
        enviarLetra({ trackKey, status: 'skipped', reason: motivo, lyrics: { kind: 'none' }, offsetMs: 0 })
      }
      return
    }

    const estado = lyrics.track({ title: n.title, artist: n.artist, album: c.album || '', durationMs: c.durationMs }, trackKey)
    if (!ultimaLetra || ultimaLetra.trackKey !== trackKey || ultimaLetra.status !== estado.status
        || ultimaLetra.lyrics !== (estado.lyrics || null)) {
      enviarLetra(payloadLetra(trackKey, estado))
    }
  }

  return {
    recalcular,

    /** Evento do sidecar. */
    onSidecarEvent(evt) {
      if (evt.type === 'session' && evt.session) tracker.ingest(evt.session)
      else if (evt.type === 'removed') tracker.remove(evt.sessionId)
      else if (evt.type === 'sessions' && Array.isArray(evt.ids)) {
        // a lista completa: o que não estiver nela já era
        const vivas = new Set(evt.ids)
        for (const s of tracker.list()) if (!vivas.has(s.sessionId)) tracker.remove(s.sessionId)
      } else return     // heartbeat, current (informativo), error
      recalcular()
    },

    /** O sidecar morreu: as sessões dele também. */
    onSidecarReset() {
      tracker.clear()
      recalcular()
    },

    setWeb(leitura) {
      web = deLeitura(leitura, 'spotify-web')
      recalcular()
    },

    setMac(leitura) {
      mac = deLeitura(leitura, 'applescript')
      recalcular()
    },

    /** A busca de letra terminou por fora; só sai se ainda for a faixa atual. */
    onLyricsChange(key, estado) {
      if (atual && atual.trackKey === key) enviarLetra(payloadLetra(key, estado))
    },

    /** `[` / `]`: offset por faixa, guardado no cache. */
    setOffset(trackKey, offsetMs) {
      const v = store.setOffset(trackKey, Math.max(-30000, Math.min(30000, offsetMs)))
      if (ultimaLetra && ultimaLetra.trackKey === trackKey) {
        enviarLetra({ ...ultimaLetra, offsetMs: v })
      }
      return v
    },

    current: () => ultimoNp,
    currentLyrics: () => ultimaLetra,

    /** Os apps vistos agora, para o menu de fixar/ignorar. */
    apps() {
      const vistos = new Map()
      for (const s of tracker.list()) {
        const i = appInfo(s.app)
        if (!vistos.has(i.key)) vistos.set(i.key, { ...i, app: s.app })
      }
      if (web || mac) vistos.set('spotify', { ...appInfo('Spotify'), app: 'Spotify' })
      return [...vistos.values()]
    },

    stop() {
      if (revisao) { clearTimer(revisao); revisao = null }
      lyrics.stop()
    },
  }
}

module.exports = { createNowPlaying, escolherFonte, CONFIANCA_MINIMA }
