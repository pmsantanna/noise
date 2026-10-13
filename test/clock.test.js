const { test, before } = require('node:test')
const assert = require('node:assert/strict')

let c
before(async () => { c = await import('../src/lyrics/clock.mjs') })

const A = { trackKey: 'k', status: 'playing', positionMs: 10000, lastUpdatedAt: 1000, durationMs: 200000, playbackRate: 1 }

test('extrapola só tocando, com a velocidade, limitado à duração', () => {
  assert.equal(c.extrapolar(A, 3000), 12000)
  assert.equal(c.extrapolar({ ...A, playbackRate: 1.5 }, 3000), 13000)
  assert.equal(c.extrapolar({ ...A, status: 'paused' }, 99999), 10000)
  assert.equal(c.extrapolar({ ...A, durationMs: 11000 }, 9000), 11000)
  // carimbo zero: o sidecar diz "não confie" — não extrapola
  assert.equal(c.extrapolar({ ...A, lastUpdatedAt: 0 }, 9000), 10000)
})

test('reancorar: tremor fica, seek salta, faixa nova salta', () => {
  const agora = 2000
  const tremor = { ...A, positionMs: 11100, lastUpdatedAt: 2000 }        // previsto 11000
  assert.equal(c.reancorar(A, tremor, agora).ancora, A)

  const deriva = { ...A, positionMs: 11600, lastUpdatedAt: 2000 }
  const r1 = c.reancorar(A, deriva, agora)
  assert.equal(r1.ancora, deriva)
  assert.equal(r1.salto, false)

  const seek = { ...A, positionMs: 60000, lastUpdatedAt: 2000 }
  assert.equal(c.reancorar(A, seek, agora).salto, true)

  const pausa = { ...A, status: 'paused', positionMs: 11000, lastUpdatedAt: 2000 }
  assert.equal(c.reancorar(A, pausa, agora).ancora, pausa, 'pausa sempre reancora')

  assert.equal(c.reancorar(A, { ...A, trackKey: 'outra' }, agora).salto, true)
})

test('linha ativa por busca binária', () => {
  const l = [{ tMs: 1000 }, { tMs: 2000 }, { tMs: 3000 }]
  assert.equal(c.linhaAtiva(l, 500), -1)
  assert.equal(c.linhaAtiva(l, 1000), 0)
  assert.equal(c.linhaAtiva(l, 2999), 1)
  assert.equal(c.linhaAtiva(l, 99999), 2)
  assert.equal(c.linhaAtiva([], 5), -1)
})

test('sem linha do tempo confiável, sincronizada vira simples', () => {
  const sync = { kind: 'synced', lines: [{ tMs: 0, text: 'a' }, { tMs: 1, text: 'b' }] }
  assert.equal(c.modoLetra({ timelineOk: true }, sync), 'synced')
  assert.equal(c.modoLetra({ timelineOk: false }, sync), 'plain')
  assert.equal(c.textoSimples(sync), 'a\nb')
})
