const { test } = require('node:test')
const assert = require('node:assert/strict')

const load = (m) => import(`../noise-core/cd-case/${m}`)

test('tampa: abre passando um tico do ponto e assenta em 1', async () => {
  const { createLid } = await load('interaction/lid.js')
  const t = createLid()
  t.toggle()
  assert.equal(t.aberta(), true)
  let maior = 0
  let quadros = 0
  while (t.step(1 / 60) && quadros < 600) { maior = Math.max(maior, t.estado.x); quadros++ }
  assert.ok(maior > 1, `sem sobra: ${maior}`)
  assert.equal(t.estado.x, 1)
  assert.ok(quadros < 180, `demorou ${quadros} quadros`)
  t.toggle(false)
  while (t.step(1 / 60));
  assert.equal(t.estado.x, 0)
})

test('tampa: dt grande não explode a mola', async () => {
  const { createLid } = await load('interaction/lid.js')
  const t = createLid()
  t.toggle(true)
  for (let i = 0; i < 40; i++) t.step(0.05)
  assert.ok(Number.isFinite(t.estado.x) && Math.abs(t.estado.x - 1) < 0.01)
})

test('gestos: sem ninguém mexendo, o estojo fica na pose e para', async () => {
  const { createCaseDrag, POSE } = await load('interaction/drag.js')
  const d = createCaseDrag({})
  // um embalo solto: o atrito leva a zero e o passo devolve "parado"
  d.estado.velY = 2
  let mexe = true
  for (let i = 0; i < 600 && mexe; i++) mexe = d.step(1 / 60)
  assert.equal(mexe, false)
  assert.ok(Math.abs(d.estado.rotY - POSE.y) < 0.6, 'o embalo cabe no limite')
  assert.equal(d.estado.rotX, POSE.x)
})

test('variantes: as quatro da barra existem e têm aro e rótulo', async () => {
  const { VARIANTES, ORDEM_VARIANTES } = await load('variants.js')
  assert.deepEqual(ORDEM_VARIANTES, ['holo', 'prata', 'rosa', 'opala'])
  for (const id of ORDEM_VARIANTES) {
    assert.ok(VARIANTES[id].aro && VARIANTES[id].rotulo, id)
  }
})
