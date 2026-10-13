const { test } = require('node:test')
const assert = require('node:assert/strict')

const { normalize } = require('../electron/normalize')

const MIN = 60 * 1000

/* Tabela de casos: a da spec primeiro, depois os que apareceram no uso.
 * Cada linha: entrada do SMTC → artista, música, tipo, e se busca letra
 * (confiança ≥ 0.5 e tipo `track`). */
const CASOS = [
  // spec
  [{ app: 'Chrome', title: 'Daft Punk - Get Lucky (Official Video)', artist: 'DaftPunkVEVO', durationMs: 6 * MIN },
    'Daft Punk', 'Get Lucky', 'track', true],
  [{ app: 'Chrome', title: 'Get Lucky', artist: 'Daft Punk - Topic', durationMs: 4 * MIN },
    'Daft Punk', 'Get Lucky', 'track', true],
  [{ app: 'Chrome', title: 'Anitta - Envolver [Lyric Video] ft. X', artist: 'Anitta', durationMs: 3 * MIN },
    'Anitta', 'Envolver', 'track', true],
  [{ app: 'Chrome', title: 'lofi hip hop radio - beats to relax', artist: 'Lofi Girl', durationMs: 0 },
    'Lofi Girl', null, 'stream', false],

  // spec de correção (2026-10-13)
  [{ app: 'Spotify.exe', title: 'The Offering', artist: 'Sleep Token', durationMs: 4 * MIN },
    'Sleep Token', 'The Offering', 'track', true],
  [{ app: 'chrome.exe', title: 'Song (feat. Y) [Official Audio]', artist: 'Z', durationMs: 3 * MIN },
    'Z', 'Song', 'track', true],

  // fonte confiável: os campos ficam como vieram
  [{ app: 'Spotify.exe', title: 'Get Lucky (feat. Pharrell Williams)', artist: 'Daft Punk', durationMs: 4 * MIN },
    'Daft Punk', 'Get Lucky (feat. Pharrell Williams)', 'track', true],
  [{ app: 'MSEdge', title: 'Envolver', artist: 'Anitta', album: 'Versions of Me', durationMs: 3 * MIN },
    'Anitta', 'Envolver', 'track', true],
  // app confiável sem linha do tempo não é stream
  [{ app: 'foobar2000.exe', title: 'Get Lucky', artist: 'Daft Punk', durationMs: 0 },
    'Daft Punk', 'Get Lucky', 'track', true],

  // YouTube
  [{ app: 'Chrome', title: 'Anitta - Envolver (Clipe Oficial)', artist: 'Anitta', durationMs: 3 * MIN },
    'Anitta', 'Envolver', 'track', true],
  [{ app: 'Chrome', title: 'Envolver | Anitta | Official Video', artist: 'Anitta', durationMs: 3 * MIN },
    'Anitta', 'Envolver', 'track', true],
  [{ app: 'Chrome', title: 'Marília Mendonça – Supera (Ao Vivo) [Legendado]', artist: 'Marília Mendonça', durationMs: 3 * MIN },
    'Marília Mendonça', 'Supera', 'track', true],
  [{ app: 'Chrome', title: 'Envolver - Anitta', artist: 'Anitta', durationMs: 3 * MIN },
    'Anitta', 'Envolver', 'track', true],
  [{ app: 'Chrome', title: 'Jay-Z - Empire State of Mind (Remastered 4K)', artist: 'JayZVEVO', durationMs: 5 * MIN },
    'Jay-Z', 'Empire State of Mind', 'track', true],
  [{ app: 'Chrome', title: 'Hey Ya! (Official HD Video)', artist: 'OutkastVEVO', durationMs: 4 * MIN },
    'Outkast', 'Hey Ya!', 'track', true],
  [{ app: 'Chrome', title: 'Ludmilla - Rainha da Favela part. MC Kevin', artist: 'Ludmilla', durationMs: 3 * MIN },
    'Ludmilla', 'Rainha da Favela', 'track', true],

  // não é música
  [{ app: 'Chrome', title: 'Minha viagem para o Japão', artist: 'Fulano Vlogs', durationMs: 18 * MIN },
    'Fulano Vlogs', 'Minha viagem para o Japão', 'track', false],
  [{ app: 'Chrome', title: 'Podcast #120 com convidado', artist: 'Podcast', durationMs: 95 * MIN },
    null, null, 'stream', false],
  [{ app: 'Chrome', title: '🔴 synthwave radio 24/7', artist: 'Lofi Girl', durationMs: 4 * MIN },
    null, null, 'stream', false],

  // anúncio
  [{ app: 'Spotify.exe', title: 'Advertisement', artist: '', durationMs: 30000 },
    null, null, 'ad', false],
  [{ app: 'Chrome', title: 'Compre agora', artist: 'Marca', durationMs: 15000 },
    null, null, 'ad', false],

  // arquivo no VLC
  [{ app: 'vlc.exe', title: '01 - Daft Punk - Get Lucky.mp3', artist: '', durationMs: 4 * MIN },
    'Daft Punk', 'Get Lucky', 'track', true],
]

for (const [entrada, artista, titulo, tipo, busca] of CASOS) {
  test(`normalize: ${entrada.title} · ${entrada.artist || '∅'}`, () => {
    const r = normalize(entrada)
    if (artista !== null) assert.equal(r.artist, artista)
    if (titulo !== null) assert.equal(r.title, titulo)
    assert.equal(r.kind, tipo)
    assert.equal(r.kind === 'track' && r.confidence >= 0.5, busca, `confiança ${r.confidence}`)
  })
}

test('normalize: feat. dentro de colchete de vídeo vai para featuring', () => {
  const r = normalize({ app: 'chrome.exe', title: 'Song (feat. Y) [Official Audio]', artist: 'Z', durationMs: 3 * MIN })
  assert.deepEqual(r.featuring, ['Y'])
})

test('normalize: feat vai para featuring, não para o título', () => {
  const r = normalize({ app: 'Chrome', title: 'Anitta - Envolver (feat. Fulano & Beltrana)', artist: 'Anitta', durationMs: 3 * MIN })
  assert.equal(r.title, 'Envolver')
  assert.deepEqual(r.featuring, ['Fulano', 'Beltrana'])
})

test('normalize: "Part 2" sem ponto é nome de música', () => {
  const r = normalize({ app: 'Chrome', title: 'Banda - Canção Part 2', artist: 'Banda', durationMs: 3 * MIN })
  assert.equal(r.title, 'Canção Part 2')
  assert.deepEqual(r.featuring, [])
})

test('normalize: separador vale mais que o nome do canal', () => {
  const r = normalize({ app: 'Chrome', title: 'Daft Punk - Get Lucky', artist: 'Canal de Covers', durationMs: 4 * MIN })
  assert.equal(r.artist, 'Daft Punk')
  assert.equal(r.title, 'Get Lucky')
})

test('normalize: título vazio não é faixa', () => {
  const r = normalize({ app: 'Chrome', title: '', artist: 'Alguém', durationMs: 4 * MIN })
  assert.equal(r.confidence, 0)
})
