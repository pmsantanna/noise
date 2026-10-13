/**
 * Cliente do LRCLIB com retry, cache e cancelamento por faixa.
 *
 * O LRCLIB é um serviço comunitário e oscila: um 503 ali é sobrecarga de
 * alguns segundos, não ausência de letra. Antes, uma falha dessas virava
 * "lookup failed" definitivo para a faixa — o erro ia para o cache junto
 * com as letras e ficava lá até fechar o app.
 *
 * Aqui cada resposta é classificada primeiro, e só depois decide-se o que
 * fazer: o que é transitório é retentado com backoff, o que é definitivo
 * encerra na hora. A classificação é uma função pura justamente para dar
 * para testar sem rede.
 *
 * Nada aqui importa o Electron. A função de rede chega por parâmetro — no
 * app é o `buscar` de rede.js, nos testes é um dublê — e por isso o módulo
 * roda direto no `node --test`.
 */

const { parseLrc, pickBest } = require('./lyrics')
const { createLyricsStore } = require('./lyricsStore')

const AGENTE = 'Noise/0.2 (https://github.com/pmsantanna/noise)'
const BASE = 'https://lrclib.net/api'

const TIMEOUT_MS = 8000
const ESPERAS_MS = [1000, 2000, 4000, 8000]   // 1 + 4 retries = 5 tentativas
const JITTER = 0.2
const RODADA_SILENCIOSA_MS = 60 * 1000
const CACHE_NEGATIVO_MS = 24 * 60 * 60 * 1000
const DEBOUNCE_MS = 800
const PROVEDOR = 'lrclib'

const TRANSITORIOS = new Set([429, 500, 502, 503, 504])

/**
 * O que uma resposta (ou um erro) significa para quem pediu.
 *
 * `success | not_found | transient | fatal`. Erro de rede e timeout não
 * têm status nenhum e são transitórios por natureza — a rede volta. Um 4xx
 * que não seja 404 nem 429 é pedido malformado, e repetir o mesmo pedido
 * malformado só daria o mesmo 4xx.
 */
function classify(r) {
  if (!r || typeof r.status !== 'number') return 'transient'
  if (r.status >= 200 && r.status < 300) return 'success'
  if (r.status === 404) return 'not_found'
  if (TRANSITORIOS.has(r.status)) return 'transient'
  return 'fatal'
}

/**
 * Espera antes da tentativa `n + 1`, com ±20% de jitter.
 *
 * O jitter existe porque o LRCLIB cai para todo mundo ao mesmo tempo:
 * sem ele, cada cliente que falhou junto voltaria a bater junto.
 * `aleatorio` é injetável para o teste fixar o sorteio.
 */
function backoffMs(n, aleatorio = Math.random) {
  const base = ESPERAS_MS[Math.min(n, ESPERAS_MS.length - 1)]
  return Math.round(base * (1 + (aleatorio() * 2 - 1) * JITTER))
}

/** `Retry-After` em ms — aceita segundos ou data HTTP; null se não veio. */
function retryAfterMs(resp, agora = Date.now()) {
  const h = resp && resp.headers
  const bruto = h && (typeof h.get === 'function' ? h.get('retry-after') : h['retry-after'])
  if (bruto == null || bruto === '') return null
  const seg = Number(bruto)
  if (Number.isFinite(seg)) return Math.max(0, seg * 1000)
  const data = Date.parse(bruto)
  return Number.isFinite(data) ? Math.max(0, data - agora) : null
}

/** setTimeout que obedece a um AbortSignal. */
function dormir(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) { reject(abortado()); return }
    const id = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', cancelar)
      resolve()
    }, ms)
    const cancelar = () => { clearTimeout(id); reject(abortado()) }
    if (signal) signal.addEventListener('abort', cancelar, { once: true })
  })
}

function abortado() {
  const e = new Error('aborted')
  e.name = 'AbortError'
  return e
}

/** Erro com o desfecho final de um pedido que não deu certo. */
class FalhaLetra extends Error {
  constructor(kind, detalhe) {
    super(`${kind}: ${detalhe}`)
    this.kind = kind          // 'unavailable' | 'fatal'
    this.detalhe = detalhe
  }
}

/**
 * Um GET ao LRCLIB, retentado conforme a classificação.
 *
 * Devolve o JSON no sucesso e `null` no 404. Esgotadas as tentativas,
 * lança `FalhaLetra('unavailable')`; num 400 ou outro definitivo, lança
 * `FalhaLetra('fatal')` sem retentar. Se o sinal da faixa abortar, a
 * espera e o pedido em voo morrem juntos e sobe um AbortError.
 *
 * Cada tentativa tem o próprio prazo de 8 s, amarrado ao sinal da faixa:
 * o que vencer primeiro — prazo ou troca de música — corta o pedido.
 */
async function pedirComRetry(url, ctx) {
  const { fetch, signal, sleep = dormir, random = Math.random, log = () => {} } = ctx
  const tentativas = ESPERAS_MS.length + 1
  let ultimo = ''

  for (let n = 0; n < tentativas; n++) {
    if (signal && signal.aborted) throw abortado()

    const prazo = new AbortController()
    const timer = setTimeout(() => prazo.abort(), TIMEOUT_MS)
    const repassar = () => prazo.abort()
    if (signal) signal.addEventListener('abort', repassar, { once: true })

    let resp = null
    let erro = null
    try {
      resp = await fetch(url, { headers: { 'User-Agent': AGENTE }, signal: prazo.signal })
    } catch (e) {
      erro = e
    } finally {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', repassar)
    }

    // a troca de faixa ganha de tudo: nem classifica, nem loga como falha
    if (signal && signal.aborted) throw abortado()

    const tipo = classify(resp)
    if (tipo === 'success') return resp.json()
    if (tipo === 'not_found') return null

    ultimo = erro
      ? (prazo.signal.aborted ? `timeout ${TIMEOUT_MS} ms` : String((erro && erro.message) || erro))
      : `HTTP ${resp.status}`
    log({ url, tentativa: n + 1, de: tentativas, motivo: ultimo, tipo })

    if (tipo === 'fatal') throw new FalhaLetra('fatal', `${ultimo} ${url}`)
    if (n === tentativas - 1) break

    const espera = Math.max(backoffMs(n, random), retryAfterMs(resp) || 0)
    await sleep(espera, signal)
  }

  throw new FalhaLetra('unavailable', `${ultimo} ${url}`)
}

/** O resultado do LRCLIB no formato `Lyrics` da spec. */
function comoLetra(r) {
  if (!r) return null
  if (r.syncedLyrics) {
    const lines = parseLrc(r.syncedLyrics)
    if (lines.length) return { kind: 'synced', lines, provider: PROVEDOR }
  }
  if (r.instrumental) return { kind: 'instrumental' }
  if (r.plainLyrics && r.plainLyrics.trim()) return { kind: 'plain', text: r.plainLyrics.trim(), provider: PROVEDOR }
  return null
}

/**
 * Busca a letra de uma faixa no LRCLIB — passos 3 e 4 da cadeia da spec.
 *
 * A consulta exata casa a assinatura completa — título, artista, álbum e
 * duração — e é a que devolve a gravação certa quando os catálogos
 * concordam. Sem álbum ou sem duração ela nem é feita: o `/get` do
 * LRCLIB exige os dois, e o YouTube comum não publica álbum — o pedido só
 * erraria. Quando a exata não traz letra
 * sincronizada vale a busca por texto, com os candidatos pontuados por
 * `pickBest`.
 *
 * O passo 2 da spec ("provedor atual do Noise para Spotify") é este mesmo
 * LRCLIB: o app nunca teve outro provedor de letra. Para o Spotify, o que
 * muda é a entrada — álbum e duração exatos vindos do próprio Spotify.
 *
 * Preferência: sincronizada exata, sincronizada da busca, instrumental,
 * simples exata, simples da busca. Sincronizada ganha de tudo porque é o
 * que a tela foi feita para mostrar; a simples é o consolo.
 *
 * Devolve sempre um `Lyrics` (`kind: 'none'` quando não achou nada).
 * Falha transitória esgotada sobe como `FalhaLetra('unavailable')`. Um
 * 400 na exata não impede a busca por texto; na busca, sobe como fatal.
 */
async function lookup({ title, artist, album, durationMs }, ctx) {
  let exato = null
  if (album && Number(durationMs) > 0) {
    const q = new URLSearchParams({
      track_name: title,
      artist_name: artist,
      album_name: album || '',
      duration: String(Math.round(durationMs / 1000)),
    })
    try {
      exato = await pedirComRetry(`${BASE}/get?${q}`, ctx)
    } catch (e) {
      if (!(e instanceof FalhaLetra && e.kind === 'fatal')) throw e
    }
  }

  const doExato = comoLetra(exato)
  if (doExato && doExato.kind === 'synced') return doExato

  const busca = await pedirComRetry(`${BASE}/search?${new URLSearchParams({
    track_name: title,
    artist_name: artist,
  })}`, ctx)

  const achado = pickBest(busca, { title, artist, durationMs })
  const daBusca = comoLetra(achado)
  if (daBusca && daBusca.kind === 'synced') return daBusca

  return doExato || daBusca || { kind: 'none' }
}

/**
 * Chave de cache: `artista|título|duração arredondada`.
 *
 * Duração em segundos, não em ms: o SMTC do Windows publica a linha do
 * tempo com variação de milissegundos entre uma leitura e outra.
 */
function chave(t) {
  const dur = Math.round((Number(t.durationMs) || 0) / 1000)
  return `${(t.artist || '').toLowerCase()}|${(t.title || '').toLowerCase()}|${dur}`
}

/**
 * O dono do ciclo de vida de uma busca.
 *
 * Quem chama informa a faixa com `track()` a cada leitura e recebe na hora
 * o estado dela — sem esperar a busca, que roda por fora e avisa por
 * `onChange` quando muda. Assim os retries, que podem somar dezenas de
 * segundos, não seguram nada.
 *
 * Cadeia da spec: o cache responde na hora; o LRCLIB só depois de 800 ms
 * na mesma faixa (debounce — pular dez faixas seguidas não vira dez
 * buscas); nada achado vira `none`, guardado por 24 h.
 *
 * Trocou de faixa: o AbortController da anterior aborta, o debounce e os
 * retries pendentes morrem e qualquer resposta atrasada é descartada antes
 * de tocar no estado — a resposta cujo `trackKey` não é mais o atual não
 * pinta nada.
 *
 * Estado: `{ status, lyrics }`, com `status` em `loading | ready |
 * unavailable`. `ready` carrega um `Lyrics` de qualquer tipo, inclusive
 * `none`. Durante os retries o estado fica em `loading` do começo ao fim —
 * a tela não pisca a cada tentativa.
 */
function createLyricsController(opts) {
  const {
    fetch,
    store = createLyricsStore(),
    onChange = () => {},
    log = () => {},
    sleep = dormir,
    random = Math.random,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    debounceMs = DEBOUNCE_MS,
  } = opts

  let atual = null            // { key, track, ctrl, estado, silencioso, espera }

  function emitir() {
    if (atual) onChange(atual.key, atual.estado)
  }

  async function rodar(alvo, silenciosa) {
    if (!silenciosa) alvo.estado = { status: 'loading', lyrics: null }

    const ctx = {
      fetch,
      signal: alvo.ctrl.signal,
      sleep,
      random,
      log: (d) => log({ ...d, faixa: alvo.key }),
    }

    let fim
    try {
      const lyrics = await lookup(alvo.track, ctx)
      if (alvo.ctrl.signal.aborted) return
      fim = { status: 'ready', lyrics }
      store.set(alvo.key, lyrics, lyrics.kind === 'none' ? CACHE_NEGATIVO_MS : 0)
    } catch (e) {
      // faixa trocada no meio: o resultado não pertence a mais ninguém
      if (alvo.ctrl.signal.aborted || (e && e.name === 'AbortError')) return
      if (e instanceof FalhaLetra && e.kind === 'fatal') {
        log({ faixa: alvo.key, final: 'fatal', motivo: e.detalhe, parametros: alvo.track })
        fim = { status: 'ready', lyrics: { kind: 'none' } }
        store.set(alvo.key, fim.lyrics, CACHE_NEGATIVO_MS)
      } else {
        log({ faixa: alvo.key, final: 'unavailable', motivo: (e && e.detalhe) || String(e) })
        fim = { status: 'unavailable', lyrics: null, detalhe: (e && e.detalhe) || String(e) }
      }
    }

    if (atual !== alvo || alvo.ctrl.signal.aborted) return
    alvo.estado = fim
    emitir()

    // esgotou: uma única rodada a mais, sem mostrar "buscando" de novo
    if (fim.status === 'unavailable' && !silenciosa) {
      alvo.silencioso = setTimer(() => {
        alvo.silencioso = null
        if (atual === alvo && !alvo.ctrl.signal.aborted) rodar(alvo, true)
      }, RODADA_SILENCIOSA_MS)
    }
  }

  function abandonar() {
    if (!atual) return
    atual.ctrl.abort()
    if (atual.silencioso) clearTimer(atual.silencioso)
    if (atual.espera) clearTimer(atual.espera)
    atual = null
  }

  function iniciar(track, key, imediato) {
    const alvo = { key, track, ctrl: new AbortController(), estado: null, silencioso: null, espera: null }
    atual = alvo
    const c = store.get(key)
    if (c) {
      alvo.estado = { status: 'ready', lyrics: c.lyrics }
      return alvo.estado
    }
    alvo.estado = { status: 'loading', lyrics: null }
    if (imediato || !(debounceMs > 0)) {
      rodar(alvo, false)
    } else {
      alvo.espera = setTimer(() => {
        alvo.espera = null
        if (atual === alvo && !alvo.ctrl.signal.aborted) rodar(alvo, false)
      }, debounceMs)
    }
    return alvo.estado
  }

  return {
    /**
     * Informa a faixa tocando agora; devolve o estado atual da letra.
     * `key` é opcional — quem chama pode ter a própria regra de identidade.
     */
    track(track, key = chave(track)) {
      if (atual && atual.key === key) return atual.estado
      abandonar()
      return iniciar(track, key, false)
    },

    /** "Tentar de novo": esquece o cache negativo e recomeça do zero, já. */
    retry() {
      if (!atual) return null
      const { track, key } = atual
      store.delete(key)
      abandonar()
      const estado = iniciar(track, key, true)
      emitir()
      return estado
    },

    /** A chave da faixa em andamento, ou null. */
    current() {
      return atual ? atual.key : null
    },

    /** Nada tocando, ou faixa que não leva letra: cancela o que estiver em voo. */
    stop: abandonar,
  }
}

module.exports = {
  classify,
  backoffMs,
  retryAfterMs,
  pedirComRetry,
  lookup,
  chave,
  createLyricsController,
  FalhaLetra,
  TIMEOUT_MS,
  ESPERAS_MS,
  RODADA_SILENCIOSA_MS,
  CACHE_NEGATIVO_MS,
  DEBOUNCE_MS,
}
