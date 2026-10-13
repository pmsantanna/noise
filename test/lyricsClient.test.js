const { test, mock } = require('node:test')
const assert = require('node:assert/strict')

const {
  classify,
  backoffMs,
  retryAfterMs,
  pedirComRetry,
  createLyricsController,
  RODADA_SILENCIOSA_MS,
  CACHE_NEGATIVO_MS,
} = require('../electron/lyricsClient')
const { createLyricsStore } = require('../electron/lyricsStore')

/* --------------------------------------------------------------------
 * dublês
 * ------------------------------------------------------------------ */

const LRC = '[00:01.00]primeira\n[00:02.00]segunda'
const FAIXA = { title: '505', artist: 'Nessa Barrett', album: 'Young Forever', durationMs: 180000 }
const OUTRA = { title: 'Outra', artist: 'Alguém', album: 'Disco', durationMs: 200000 }

function resp(status, body = null, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
  }
}

/** fetch que responde em fila; o que sobrar repete a última resposta. */
function roteiro(...respostas) {
  const chamadas = []
  const fetch = async (url, init) => {
    chamadas.push({ url, init })
    const r = respostas[Math.min(chamadas.length - 1, respostas.length - 1)]
    if (r instanceof Error) throw r
    return typeof r === 'function' ? r(url, init) : r
  }
  return { fetch, chamadas }
}

/** sleep falso: anota quanto esperaria e segue na hora. */
function relogioFalso() {
  const esperas = []
  return { esperas, sleep: async (ms) => { esperas.push(ms) } }
}

const tick = () => new Promise((r) => setImmediate(r))
async function ate(cond, voltas = 200) {
  for (let i = 0; i < voltas && !cond(); i++) await tick()
  assert.ok(cond(), 'condição não chegou')
}

/** `ready` vira o tipo da letra, para os testes lerem uma palavra só. */
function st(estado) {
  return estado.status === 'ready' ? estado.lyrics.kind : estado.status
}

function controlador(fetch, extra = {}) {
  const eventos = []
  const relogio = relogioFalso()
  const timers = []
  const { now, ...resto } = extra
  const c = createLyricsController({
    fetch,
    store: createLyricsStore(now ? { now } : {}),
    debounceMs: 0,
    sleep: relogio.sleep,
    random: () => 0.5,
    onChange: (key, estado) => eventos.push({ key, status: st(estado), lyrics: estado.lyrics }),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearTimer: () => {},
    ...resto,
  })
  return { c, eventos, timers, esperas: relogio.esperas }
}

/* --------------------------------------------------------------------
 * classify
 * ------------------------------------------------------------------ */

test('classify: tabela do Requisito 1', () => {
  assert.equal(classify(resp(200)), 'success')
  assert.equal(classify(resp(404)), 'not_found')
  assert.equal(classify(resp(400)), 'fatal')
  assert.equal(classify(resp(429)), 'transient')
  for (const s of [500, 502, 503, 504]) assert.equal(classify(resp(s)), 'transient', String(s))
  assert.equal(classify(resp(401)), 'fatal')
  assert.equal(classify(resp(501)), 'fatal')
})

test('classify: erro de rede e timeout são transitórios', () => {
  assert.equal(classify(new TypeError('fetch failed')), 'transient')
  assert.equal(classify(Object.assign(new Error('aborted'), { name: 'AbortError' })), 'transient')
  assert.equal(classify(null), 'transient')
})

/* --------------------------------------------------------------------
 * backoff
 * ------------------------------------------------------------------ */

test('backoff: 1, 2, 4, 8 s sem jitter', () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => backoffMs(n, () => 0.5)), [1000, 2000, 4000, 8000])
})

test('backoff: jitter fica dentro de ±20%', () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => backoffMs(n, () => 0)), [800, 1600, 3200, 6400])
  assert.deepEqual([0, 1, 2, 3].map((n) => backoffMs(n, () => 1)), [1200, 2400, 4800, 9600])
  for (let i = 0; i < 200; i++) {
    const v = backoffMs(2)
    assert.ok(v >= 3200 && v <= 4800, String(v))
  }
})

test('Retry-After: segundos ou data HTTP', () => {
  assert.equal(retryAfterMs(resp(429, null, { 'retry-after': '3' })), 3000)
  const agora = Date.parse('2026-10-01T12:00:00Z')
  assert.equal(retryAfterMs(resp(429, null, { 'retry-after': 'Thu, 01 Oct 2026 12:00:05 GMT' }), agora), 5000)
  assert.equal(retryAfterMs(resp(429)), null)
})

test('backoff com timers falsos: 503 espera 1 s de verdade antes de retentar', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { fetch, chamadas } = roteiro(resp(503), resp(200, { ok: 1 }))
    const p = pedirComRetry('u', { fetch, random: () => 0.5 })
    await ate(() => chamadas.length === 1)
    mock.timers.tick(999)
    await tick()
    assert.equal(chamadas.length, 1)
    mock.timers.tick(1)
    await ate(() => chamadas.length === 2)
    assert.deepEqual(await p, { ok: 1 })
  } finally {
    mock.timers.reset()
  }
})

test('429 + Retry-After: 3 espera pelo menos 3 s (timers falsos)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { fetch, chamadas } = roteiro(resp(429, null, { 'retry-after': '3' }), resp(200, { ok: 1 }))
    const p = pedirComRetry('u', { fetch, random: () => 0.5 })
    await ate(() => chamadas.length === 1)
    mock.timers.tick(2999)
    await tick()
    assert.equal(chamadas.length, 1, 'retentou antes do Retry-After')
    mock.timers.tick(1)
    await ate(() => chamadas.length === 2)
    assert.deepEqual(await p, { ok: 1 })
  } finally {
    mock.timers.reset()
  }
})

test('timeout de 8 s conta como transitório', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let n = 0
    const fetch = (url, init) => {
      n++
      if (n > 1) return Promise.resolve(resp(200, { ok: 1 }))
      return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))))
    }
    const p = pedirComRetry('u', { fetch, random: () => 0.5, sleep: async () => {} })
    await tick()
    mock.timers.tick(8000)
    assert.deepEqual(await p, { ok: 1 })
    assert.equal(n, 2)
  } finally {
    mock.timers.reset()
  }
})

test('User-Agent identifica o app', async () => {
  const { fetch, chamadas } = roteiro(resp(200, {}))
  await pedirComRetry('u', { fetch })
  assert.match(chamadas[0].init.headers['User-Agent'], /^Noise\/.+github\.com\/pmsantanna\/noise/)
})

/* --------------------------------------------------------------------
 * critérios de aceite, pelo controlador
 * ------------------------------------------------------------------ */

test('503, 503, 200: a letra aparece sem passar por erro', async () => {
  const { fetch, chamadas } = roteiro(resp(503), resp(503), resp(200, { syncedLyrics: LRC }))
  const { c, eventos, esperas } = controlador(fetch)

  assert.equal(c.track(FAIXA).status, 'loading')
  await ate(() => eventos.length > 0)

  assert.deepEqual(eventos.map((e) => e.status), ['synced'])
  assert.equal(eventos[0].lyrics.lines.length, 2)
  assert.deepEqual(eventos[0].lyrics.lines[0], { tMs: 1000, text: 'primeira' })
  assert.equal(chamadas.length, 3)
  assert.deepEqual(esperas, [1000, 2000])
})

test('503 em todas: unavailable depois de 5 tentativas, e uma rodada silenciosa em 60 s', async () => {
  let ok = false
  const { fetch, chamadas } = roteiro(() => (ok ? resp(200, { syncedLyrics: LRC }) : resp(503)))
  const { c, eventos, timers, esperas } = controlador(fetch)

  c.track(FAIXA)
  await ate(() => eventos.length > 0)

  assert.deepEqual(eventos.map((e) => e.status), ['unavailable'])
  assert.equal(chamadas.length, 5)
  assert.deepEqual(esperas, [1000, 2000, 4000, 8000])
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, RODADA_SILENCIOSA_MS)

  // a rodada silenciosa não volta para "loading"
  ok = true
  timers[0].fn()
  assert.equal(c.track(FAIXA).status, 'unavailable')
  await ate(() => eventos.length > 1)
  assert.deepEqual(eventos.map((e) => e.status), ['unavailable', 'synced'])
  assert.equal(timers.length, 1, 'mais de uma rodada silenciosa')
})

test('rodada silenciosa que falha de novo não agenda outra', async () => {
  const { fetch } = roteiro(resp(503))
  const { c, eventos, timers } = controlador(fetch)
  c.track(FAIXA)
  await ate(() => eventos.length === 1)
  timers[0].fn()
  await ate(() => eventos.length === 2)
  assert.deepEqual(eventos.map((e) => e.status), ['unavailable', 'unavailable'])
  assert.equal(timers.length, 1)
})

test('404: sem retry, none, e cache negativo de 24 h', async () => {
  let t = 0
  const { fetch, chamadas } = roteiro(resp(404), resp(404))
  const { c, eventos, esperas } = controlador(fetch, { now: () => t })

  c.track(FAIXA)
  await ate(() => eventos.length > 0)
  assert.deepEqual(eventos.map((e) => e.status), ['none'])
  assert.equal(chamadas.length, 2)          // /get e /search, uma vez cada
  assert.deepEqual(esperas, [])

  c.track(OUTRA); await ate(() => eventos.length > 1)
  t = CACHE_NEGATIVO_MS - 1
  const antes = chamadas.length
  assert.equal(st(c.track(FAIXA)), 'none')
  await tick()
  assert.equal(chamadas.length, antes, 'cache negativo voltou ao LRCLIB')

  c.track(OUTRA)
  t = CACHE_NEGATIVO_MS + 1
  assert.equal(c.track(FAIXA).status, 'loading', 'cache negativo não expirou')
})

test('400: não retenta, segue para a busca e loga os parâmetros', async () => {
  const logs = []
  const { fetch, chamadas } = roteiro(resp(400))
  const { c, eventos } = controlador(fetch, { log: (d) => logs.push(d) })
  c.track(FAIXA)
  await ate(() => eventos.length > 0)
  assert.equal(chamadas.length, 2)          // /get 400 uma vez, /search 400 uma vez
  assert.equal(eventos[0].status, 'none')
  assert.ok(logs.some((l) => l.final === 'fatal' && l.parametros && l.parametros.title === '505'))
})

test('trocar de faixa durante os retries cancela e descarta a resposta atrasada', async () => {
  let soltar
  const pendente = new Promise((r) => { soltar = r })
  const chamadas = []
  const fetch = async (url, init) => {
    chamadas.push(url)
    if (url.includes('505')) {
      if (chamadas.length === 1) return resp(503)
      await pendente                        // resposta que chega tarde
      return resp(200, { syncedLyrics: LRC })
    }
    return resp(200, { syncedLyrics: '[00:00.50]da outra' })
  }
  const { c, eventos } = controlador(fetch)

  c.track(FAIXA)
  await ate(() => chamadas.length === 2)    // segunda tentativa em voo
  c.track(OUTRA)
  await ate(() => eventos.length > 0)
  soltar()
  await tick(); await tick()

  assert.equal(eventos.length, 1)
  assert.equal(eventos[0].status, 'synced')
  assert.deepEqual(eventos[0].lyrics.lines.map((l) => l.text), ['da outra'])
  assert.ok(!eventos[0].key.includes('505'))
})

test('trocar de faixa aborta o pedido em voo e a espera do backoff', async () => {
  const sinais = []
  const fetch = (url, init) => { sinais.push(init.signal); return Promise.resolve(resp(503)) }
  let abortouEspera = false
  const c = createLyricsController({
    fetch,
    debounceMs: 0,
    random: () => 0.5,
    sleep: (ms, signal) => new Promise((_, rej) => signal.addEventListener('abort', () => {
      abortouEspera = true
      rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    })),
    setTimer: () => 0,
    clearTimer: () => {},
  })
  c.track(FAIXA)
  await ate(() => sinais.length === 1)
  await tick()
  c.stop()
  await tick()
  assert.equal(abortouEspera, true)
  assert.equal(sinais.length, 1, 'retentou depois de cancelado')
})

test('repetir uma faixa já carregada não vai ao LRCLIB', async () => {
  const { fetch, chamadas } = roteiro(resp(200, { syncedLyrics: LRC }))
  const { c, eventos } = controlador(fetch)

  c.track(FAIXA); await ate(() => eventos.length === 1)
  c.track(OUTRA); await ate(() => eventos.length === 2)
  const antes = chamadas.length

  const estado = c.track({ ...FAIXA, durationMs: FAIXA.durationMs + 300 })   // variação de ms do SMTC
  assert.equal(st(estado), 'synced')
  assert.equal(estado.lyrics.lines.length, 2)
  assert.equal(chamadas.length, antes)
})

test('"Try again" limpa o cache negativo e recomeça em loading', async () => {
  let achou = false
  const { fetch } = roteiro((url) => (achou && url.includes('/get') ? resp(200, { syncedLyrics: LRC }) : resp(404)))
  const { c, eventos } = controlador(fetch)

  c.track(FAIXA); await ate(() => eventos.length === 1)
  assert.equal(eventos[0].status, 'none')

  achou = true
  assert.equal(c.retry().status, 'loading')
  await ate(() => eventos.some((e) => e.status === 'synced'))
  assert.deepEqual(eventos.map((e) => e.status), ['none', 'loading', 'synced'])
})
