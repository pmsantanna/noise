const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { jaroWinkler, pickBest, parseLrc, parecidoArtista } = require('../electron/lyrics')
const { lookup } = require('../electron/lyricsClient')
const { createLyricsStore } = require('../electron/lyricsStore')

test('Jaro-Winkler: valores de referência', () => {
  assert.equal(jaroWinkler('martha', 'marhta').toFixed(3), '0.961')
  assert.equal(jaroWinkler('dwayne', 'duane').toFixed(2), '0.84')
  assert.equal(jaroWinkler('abc', 'abc'), 1)
  assert.equal(jaroWinkler('', 'abc'), 0)
})

test('artista: lista conta como o mesmo artista', () => {
  assert.equal(parecidoArtista('Daft Punk, Pharrell Williams', 'Daft Punk'), 1)
  assert.ok(parecidoArtista('Beyoncé', 'Beyonce') > 0.99, 'acento não conta')
})

test('parseLrc: carimbos repetidos, frações de 1 a 3 dígitos, ordem por tempo', () => {
  const l = parseLrc('[ar:x]\n[00:02.5][00:10.00]refrão\n[00:01.050]início')
  assert.deepEqual(l, [
    { tMs: 1050, text: 'início' },
    { tMs: 2500, text: 'refrão' },
    { tMs: 10000, text: 'refrão' },
  ])
})

const ALVO = { title: 'Get Lucky', artist: 'Daft Punk', album: 'Random Access Memories', durationMs: 248000 }
const cand = (o) => ({ trackName: 'Get Lucky', artistName: 'Daft Punk', duration: 248, syncedLyrics: '[00:01.00]x', ...o })

test('pickBest: mais de 5 s de diferença é outra gravação', () => {
  assert.equal(pickBest([cand({ duration: 254 })], ALVO), null)
  assert.ok(pickBest([cand({ duration: 252 })], ALVO))
})

test('pickBest: até 2 s ganha de até 5 s, mesmo sem sincronizada', () => {
  const forte = cand({ duration: 249, syncedLyrics: null, plainLyrics: 'texto' })
  const fraco = cand({ duration: 252 })
  assert.equal(pickBest([fraco, forte], ALVO), forte)
})

test('pickBest: empate prefere sincronizada', () => {
  const simples = cand({ syncedLyrics: null, plainLyrics: 'texto' })
  const sync = cand({ trackName: 'Get Lucky (Radio Edit)' })
  assert.equal(pickBest([simples, sync], ALVO), sync)
})

test('pickBest: título ou artista abaixo de 0.85 cai fora', () => {
  assert.equal(pickBest([cand({ trackName: 'Instant Crush' })], ALVO), null)
  assert.equal(pickBest([cand({ artistName: 'Justice' })], ALVO), null)
})

test('pickBest: sem duração do lado de cá, só a semelhança decide', () => {
  assert.ok(pickBest([cand({ duration: 400 })], { ...ALVO, durationMs: 0 }))
})

/* lookup: a cadeia exata → busca, com fetch falso */

function resp(status, body) {
  return { status, ok: status < 300, headers: { get: () => null }, json: async () => body }
}

function fetchDe(rotas) {
  const urls = []
  const fetch = async (url) => {
    urls.push(url)
    for (const [trecho, r] of rotas) if (url.includes(trecho)) return r
    return resp(404)
  }
  return { fetch, urls }
}

test('lookup: exata sincronizada termina sem buscar', async () => {
  const { fetch, urls } = fetchDe([['/get', resp(200, { syncedLyrics: '[00:01.00]a' })]])
  const r = await lookup(ALVO, { fetch })
  assert.equal(r.kind, 'synced')
  assert.equal(r.provider, 'lrclib')
  assert.equal(urls.length, 1)
})

test('lookup: exata só com simples procura sincronizada antes de se contentar', async () => {
  const { fetch, urls } = fetchDe([
    ['/get', resp(200, { plainLyrics: 'só texto' })],
    ['/search', resp(200, [])],
  ])
  const r = await lookup(ALVO, { fetch })
  assert.deepEqual(r, { kind: 'plain', text: 'só texto', provider: 'lrclib' })
  assert.equal(urls.length, 2)
})

test('lookup: instrumental', async () => {
  const { fetch } = fetchDe([['/get', resp(200, { instrumental: true })], ['/search', resp(200, [])]])
  assert.deepEqual(await lookup(ALVO, { fetch }), { kind: 'instrumental' })
})

test('lookup: sem álbum (YouTube comum) pula a exata — o /get exige álbum', async () => {
  const { fetch, urls } = fetchDe([['/search', resp(200, [cand({})])]])
  const r = await lookup({ ...ALVO, album: '' }, { fetch })
  assert.equal(r.kind, 'synced')
  assert.deepEqual(urls.map((u) => u.split('?')[0].split('/').pop()), ['search'])
})

test('lookup: sem duração pula a exata e vai direto à busca', async () => {
  const { fetch, urls } = fetchDe([['/search', resp(200, [cand({})])]])
  const r = await lookup({ ...ALVO, durationMs: 0 }, { fetch })
  assert.equal(r.kind, 'synced')
  assert.equal(urls.length, 1)
  assert.ok(urls[0].includes('/search'))
})

test('lookup: nada em lugar nenhum é none', async () => {
  const { fetch } = fetchDe([])
  assert.deepEqual(await lookup(ALVO, { fetch }), { kind: 'none' })
})

/* cache em disco */

test('store: hit não expira, miss expira em 24 h, offset persiste em disco', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noise-store-'))
  const file = path.join(dir, 'lyrics-cache.json')
  let t = 0
  const timers = []
  const a = createLyricsStore({ file, now: () => t, setTimer: (fn) => { timers.push(fn); return 1 } })

  a.set('k1', { kind: 'synced', lines: [] })
  a.set('k2', { kind: 'none' }, 24 * 3600 * 1000)
  a.setOffset('k1', 500)
  assert.equal(timers.length, 1, 'gravações juntas numa só')
  timers[0]()

  t = 24 * 3600 * 1000 + 1
  const b = createLyricsStore({ file, now: () => t })
  assert.equal(b.get('k1').lyrics.kind, 'synced')
  assert.equal(b.get('k2'), null)
  assert.equal(b.getOffset('k1'), 500)
  assert.equal(b.getOffset('outra'), 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('store: arquivo corrompido começa vazio em vez de quebrar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noise-store-'))
  const file = path.join(dir, 'lyrics-cache.json')
  fs.writeFileSync(file, '{ quebrado')
  const s = createLyricsStore({ file })
  assert.equal(s.get('x'), null)
  fs.rmSync(dir, { recursive: true, force: true })
})
