/**
 * As sessões do SMTC e qual delas é "a que está tocando".
 *
 * O sidecar manda snapshots soltos; aqui eles viram estado com memória —
 * desde quando cada sessão está no status atual, qual capa ela tem, se a
 * linha do tempo dela merece confiança. A escolha da sessão ativa é uma
 * função pura em cima disso, para dar para testar sem Windows.
 */

const { appKey } = require('./apps')

const GRACA_PAUSADA_MS = 30 * 1000
const PARADA_SUSPEITA_MS = 4000
const MAX_CAPAS = 24

function createSessionTracker({ now = () => Date.now() } = {}) {
  const sessoes = new Map()
  // capa por hash, fora da sessão: o sidecar manda o base64 uma vez só, e
  // ao reiniciar ele manda de novo — mas a mesma capa pode servir a duas
  // abas, então o cache é por hash e não por sessão
  const capas = new Map()

  function guardarCapa(hash, base64, mime) {
    if (!hash || !base64) return
    capas.delete(hash)
    capas.set(hash, `data:${mime || 'image/jpeg'};base64,${base64}`)
    while (capas.size > MAX_CAPAS) capas.delete(capas.keys().next().value)
  }

  /**
   * Linha do tempo em que não dá para confiar.
   *
   * Duração zero ou carimbo zero (o sidecar manda 0 quando o SMTC não
   * tem LastUpdatedTime) dispensam análise. O caso traiçoeiro é o app que
   * republica a mesma posição com carimbo novo enquanto toca: extrapolar
   * dali congelaria a letra. Quatro segundos disso e a linha do tempo
   * deixa de valer até a próxima faixa.
   */
  function avaliarTempo(antes, s, t) {
    const mesmaFaixa = antes && antes.title === s.title && antes.artist === s.artist
    let paradaDesde = mesmaFaixa ? antes.paradaDesde : null
    let suspeita = mesmaFaixa ? antes.suspeita : false

    if (mesmaFaixa && s.status === 'playing'
        && s.positionMs === antes.positionMs
        && s.lastUpdatedAt > antes.lastUpdatedAt) {
      paradaDesde = paradaDesde || t
      if (t - paradaDesde >= PARADA_SUSPEITA_MS) suspeita = true
    } else if (!mesmaFaixa || s.positionMs !== antes.positionMs) {
      paradaDesde = null
    }

    const timelineOk = s.durationMs > 0 && s.lastUpdatedAt > 0 && !suspeita
    return { paradaDesde, suspeita, timelineOk }
  }

  return {
    /** Recebe um snapshot do sidecar; devolve a sessão com memória. */
    ingest(snap) {
      const t = now()
      const antes = sessoes.get(snap.sessionId)
      guardarCapa(snap.artworkHash, snap.artworkBase64, snap.artworkMime)

      /* "changing" é a transição entre faixas: o app ainda vai voltar a
       * tocar. Tratado como mudança de estado, ele faria outra aba tocando
       * roubar a vez por um instante — é o pisca que a spec proíbe. Então
       * ele herda o status anterior para efeito de escolha. */
      const efetivo = snap.status === 'changing' && antes ? antes.efetivo : snap.status
      const mudou = !antes || antes.efetivo !== efetivo

      const s = {
        sessionId: snap.sessionId,
        app: snap.app || '',
        title: snap.title || '',
        artist: snap.artist || '',
        album: snap.album || '',
        status: snap.status,
        efetivo,
        positionMs: Number(snap.positionMs) || 0,
        durationMs: Number(snap.durationMs) || 0,
        lastUpdatedAt: Number(snap.lastUpdatedAt) || 0,
        playbackRate: Number(snap.playbackRate) > 0 ? Number(snap.playbackRate) : 1,
        artworkHash: snap.artworkHash || null,
        firstSeen: antes ? antes.firstSeen : t,
        statusChangedAt: mudou ? t : antes.statusChangedAt,
      }
      Object.assign(s, avaliarTempo(antes, s, t))
      sessoes.set(s.sessionId, s)
      return s
    },

    remove(id) {
      sessoes.delete(id)
    },

    /** O sidecar reiniciou: as sessões dele morreram junto. */
    clear() {
      sessoes.clear()
    },

    get(id) {
      return sessoes.get(id) || null
    },

    list() {
      return [...sessoes.values()]
    },

    artwork(hash) {
      return (hash && capas.get(hash)) || null
    },
  }
}

/**
 * A sessão ativa, ou null.
 *
 * - quem está tocando tem prioridade;
 * - empate: vence quem mudou de estado por último;
 * - ninguém tocando: a última pausada fica 30 s e depois some;
 * - app fixado: só ele concorre; apps ignorados nem entram.
 */
function selectSession(lista, opts = {}) {
  const {
    now = Date.now(),
    pinnedApp = null,
    ignoredApps = [],
    previousId = null,
    graceMs = GRACA_PAUSADA_MS,
  } = opts

  const fixado = pinnedApp ? appKey(pinnedApp) : null
  const ignorados = new Set(ignoredApps.map(appKey))

  const candidatas = lista.filter((s) => {
    if (!s || !s.title) return false
    const k = appKey(s.app)
    if (ignorados.has(k)) return false
    return !fixado || k === fixado
  })

  const maisRecente = (a, b) => (b.statusChangedAt - a.statusChangedAt)
    || (a.sessionId === previousId ? -1 : b.sessionId === previousId ? 1 : 0)

  const tocando = candidatas.filter((s) => s.efetivo === 'playing').sort(maisRecente)
  if (tocando.length) return tocando[0]

  const recentes = candidatas
    .filter((s) => now - s.statusChangedAt < graceMs)
    .sort(maisRecente)
  return recentes.find((s) => s.sessionId === previousId) || recentes[0] || null
}

/** Quando a escolha pode mudar sozinha: o fim da graça da pausada. */
function proximaRevisao(escolhida, now = Date.now(), graceMs = GRACA_PAUSADA_MS) {
  if (!escolhida || escolhida.efetivo === 'playing') return null
  return Math.max(0, escolhida.statusChangedAt + graceMs - now)
}

module.exports = { createSessionTracker, selectSession, proximaRevisao, GRACA_PAUSADA_MS }
