const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')

const { createSmtcSupervisor } = require('../electron/smtc')

const FALSO = path.join(__dirname, 'fixtures', 'fakeSidecar.js')

function comando(modo) {
  return () => ({ cmd: process.execPath, args: [FALSO], env: { FAKE_MODE: modo } })
}

async function ate(cond, ms = 4000) {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou')
    await new Promise((r) => setTimeout(r, 10))
  }
}

test('sidecar: eventos chegam e o batimento não vaza para quem consome', async () => {
  const eventos = []
  const s = createSmtcSupervisor({ command: comando('normal'), onEvent: (e) => eventos.push(e) })
  s.start()
  await ate(() => eventos.length >= 1)
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(s.state(), 'running')
  assert.ok(eventos.every((e) => e.type !== 'heartbeat'))
  assert.equal(eventos[0].session.sessionId, 'Chrome#1')
  s.stop()
  assert.equal(s.state(), 'off')
})

test('sidecar: sem batimento é morto e volta sozinho', async () => {
  const resets = []
  let subidas = 0
  const s = createSmtcSupervisor({
    command: () => { subidas++; return comando('mute')() },
    onReset: () => resets.push(Date.now()),
    silenceMs: 200,
    backoffMs: [50],
  })
  s.start()
  await ate(() => subidas >= 2)
  assert.ok(resets.length >= 1)
  s.stop()
})

test('sidecar: crash reinicia com espera crescente', async () => {
  const esperas = []
  const s = createSmtcSupervisor({
    command: comando('crash'),
    backoffMs: [10, 20, 40],
    setTimer: (fn, ms) => { if (ms < 1000) esperas.push(ms); return setTimeout(fn, ms) },
  })
  s.start()
  await ate(() => esperas.length >= 4)
  s.stop()
  assert.deepEqual(esperas.slice(0, 4), [10, 20, 40, 40])
})

test('sidecar: código 3 desliga o recurso sem reiniciar', async () => {
  let subidas = 0
  const s = createSmtcSupervisor({
    command: () => { subidas++; return comando('unsupported')() },
    backoffMs: [10],
  })
  s.start()
  await ate(() => s.state() === 'unsupported')
  await new Promise((r) => setTimeout(r, 100))
  assert.equal(subidas, 1)
  s.start()
  assert.equal(subidas, 1, 'start depois de unsupported não insiste')
})

test('sidecar: executável ausente vira estado próprio', () => {
  const s = createSmtcSupervisor({ command: () => ({ missing: true }) })
  s.start()
  assert.equal(s.state(), 'missing')
  const n = createSmtcSupervisor({ command: () => null })
  n.start()
  assert.equal(n.state(), 'unavailable')
})
