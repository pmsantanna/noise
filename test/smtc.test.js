const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('path')

const { createSmtcSupervisor } = require('../electron/smtc')

const FALSO = path.join(__dirname, 'fixtures', 'fakeSidecar.js')

function comando(modo) {
  return () => ({ cmd: process.execPath, args: [FALSO, '--parent', String(process.pid)], env: { FAKE_MODE: modo } })
}

// sem poluir a saída dos testes com os logs do supervisor
const mudo = { log() {}, warn() {}, error() {} }

async function ate(cond, ms = 4000) {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou')
    await new Promise((r) => setTimeout(r, 10))
  }
}

test('sidecar: eventos chegam e o batimento não vaza para quem consome', async () => {
  const eventos = []
  const s = createSmtcSupervisor({ command: comando('normal'), onEvent: (e) => eventos.push(e), console: mudo })
  s.start()
  await ate(() => eventos.length >= 1)
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(s.state(), 'running')
  assert.ok(eventos.every((e) => e.type !== 'heartbeat'))
  assert.equal(eventos[0].session.sessionId, 'Chrome#1', 'JSON partido em dois chunks foi juntado')
  assert.deepEqual(eventos[1], { type: 'sessions', ids: ['Chrome#1'] })
  s.stop()
  assert.equal(s.state(), 'off')
})

test('sidecar: sem batimento é morto e volta sozinho', async () => {
  const resets = []
  let subidas = 0
  const s = createSmtcSupervisor({
    console: mudo,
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
    console: mudo,
    command: comando('crash'),
    backoffMs: [10, 20, 40],
    setTimer: (fn, ms) => { if (ms < 1000) esperas.push(ms); return setTimeout(fn, ms) },
  })
  s.start()
  await ate(() => esperas.length >= 4)
  s.stop()
  assert.deepEqual(esperas.slice(0, 4), [10, 20, 40, 40])
})

test('sidecar: código 2 (sem SMTC) desliga o recurso sem reiniciar', async () => {
  let subidas = 0
  const s = createSmtcSupervisor({
    console: mudo,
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
  const avisos = []
  const s = createSmtcSupervisor({ command: () => ({ missing: true, path: 'C:/x/NoiseNowPlaying.exe' }), console: { ...mudo, warn: (...a) => avisos.push(a.join(' ')) } })
  s.start()
  assert.equal(s.state(), 'missing')
  assert.match(avisos[0], /exe não encontrado: C:\/x\/NoiseNowPlaying\.exe/)
  const n = createSmtcSupervisor({ command: () => null, console: mudo })
  n.start()
  assert.equal(n.state(), 'unavailable')
})

test('sidecar: linha que não é JSON vira aviso e não derruba nada', async () => {
  const avisos = []
  const eventos = []
  const s = createSmtcSupervisor({
    command: comando('garbage'),
    onEvent: (e) => eventos.push(e),
    console: { ...mudo, warn: (...a) => avisos.push(a.join(' ')) },
  })
  s.start()
  await ate(() => eventos.length >= 1)
  s.stop()
  assert.ok(avisos.some((a) => a.startsWith('[smtc] linha inválida: Console.WriteLine')))
})

test('sidecar: sai sozinho quando o processo pai morre', async () => {
  const { spawn } = require('child_process')
  // um "pai" que morre logo: o sidecar falso vigia o pid dele
  const pai = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300)'])
  const filho = spawn(process.execPath, [FALSO, '--parent', String(pai.pid)], { stdio: 'ignore' })
  let saiu = false
  filho.on('exit', () => { saiu = true })
  await ate(() => saiu, 4000)
  assert.ok(saiu)
})
