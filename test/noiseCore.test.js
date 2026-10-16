const { test } = require('node:test')
const assert = require('node:assert/strict')

// o núcleo é ESM (noise-core/package.json); o resto dos testes é CommonJS
const load = (m) => import(`../noise-core/${m}`)

/* --------------------------------------------------------------------
 * dublê de AnalyserNode: um pico só, no bin pedido
 * ------------------------------------------------------------------ */
function fakeAnalyser(peakHz, { bins = 1024, sampleRate = 48000, level = 255 } = {}) {
  const binHz = (sampleRate / 2) / bins
  return {
    frequencyBinCount: bins,
    context: { sampleRate },
    getByteFrequencyData(arr) {
      arr.fill(0)
      arr[Math.round(peakHz / binHz)] = level
    },
  }
}

test('bands: 64 faixas, todas em 0..1, ataque mais rápido que a queda', async () => {
  const { createBands, BAND_COUNT } = await load('bands.js')
  const b = createBands()
  assert.equal(b.count, BAND_COUNT)
  const freq = new Uint8Array(1024).fill(255)
  b.read(freq, 48000)
  const subiu = b.values[10]
  assert.ok(subiu > 0.5 && subiu <= 1)
  b.read(new Uint8Array(1024), 48000)
  // queda de 12% por quadro: a cauda persiste
  assert.ok(b.values[10] > subiu * 0.85)
})

test('sampler: um grave forte acende as faixas de baixo e o grave global', async () => {
  const { createSampler } = await load('sampler.js')
  const s = createSampler(fakeAnalyser(60))
  for (let i = 0; i < 20; i++) s.sample()
  const v = s.bands.values
  const baixo = Math.max(...v.slice(0, 16))
  const alto = Math.max(...v.slice(48))
  assert.ok(baixo > 0.9, `baixo=${baixo}`)
  assert.equal(alto, 0)
  assert.ok(s.metrics.bass > 0)
  assert.ok(Math.abs(s.metrics.peak - 60) < 30)
})

test('sampler: sem analisador devolve as métricas paradas', async () => {
  const { createSampler } = await load('sampler.js')
  const s = createSampler()
  const m = s.sample()
  assert.equal(m.level, 0)
  assert.equal(m.bass, 0)
})

test('sampler: silence() zera faixas e métricas', async () => {
  const { createSampler } = await load('sampler.js')
  const s = createSampler(fakeAnalyser(1000))
  for (let i = 0; i < 10; i++) s.sample()
  s.silence()
  assert.ok(s.bands.values.every((x) => x === 0))
  assert.equal(s.metrics.level, 0)
})

test('procedural: amplitude baixa, bumbo no tempo e nos graves', async () => {
  const { createProcedural } = await load('procedural.js')
  const p = createProcedural({ bpm: 120 })   // uma batida a cada 0,5 s
  let maior = 0
  // trinta quadros perto da batida, depois trinta no meio dela
  for (let f = 0; f < 30; f++) p.sample(10 + f / 600)
  const naBatida = p.values[0]
  for (let f = 0; f < 30; f++) p.sample(10.3 + f / 600)
  const entre = p.values[0]
  for (let f = 0; f < 600; f++) {
    p.sample(20 + f / 60)
    for (const x of p.values) maior = Math.max(maior, x)
  }
  assert.ok(naBatida > entre, `${naBatida} <= ${entre}`)
  assert.ok(maior < 0.6, `maior=${maior}`)
  assert.ok(p.values.every((x) => x >= 0))
})

test('palette: hex, número e array chegam no mesmo [r, g, b]', async () => {
  const { toRGB, paletteSource } = await load('palette.js')
  assert.deepEqual(toRGB('#ff0000'), [1, 0, 0])
  assert.deepEqual(toRGB('#0f0'), [0, 1, 0])
  assert.deepEqual(toRGB(0x0000ff), [0, 0, 1])
  assert.deepEqual(toRGB([0.1, 0.2, 0.3]), [0.1, 0.2, 0.3])
  const fn = paletteSource((s) => ({ deep: s > 1 ? '#000000' : '#ffffff', bright: [1, 1, 1] }))
  assert.deepEqual(fn(2).deep, [0, 0, 0])
  assert.deepEqual(fn(0).deep, [1, 1, 1])
})

test('detailFor: o perfil low tem metade dos triângulos', async () => {
  const { detailFor } = await load('createOrb.js')
  const hi = detailFor(320, 2)
  const lo = detailFor(320, 2, 'low')
  const tri = (d) => 20 * (d + 1) ** 2
  const razao = tri(lo) / tri(hi)
  assert.ok(razao > 0.4 && razao < 0.6, `razao=${razao}`)
})

test('noise-core não importa React, Electron nem a ponte do preload', async () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const dir = path.join(__dirname, '..', 'noise-core')
  const todos = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? todos(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : [])
  const arquivos = todos(dir)
  assert.ok(arquivos.some((f) => f.includes('cd-case')), 'a CD Case também é varrida')
  for (const f of arquivos) {
    const src = fs.readFileSync(f, 'utf8')
    assert.doesNotMatch(src, /from ['"](react|react-dom|electron|@react-three\/[a-z]+)['"]/, f)
    assert.doesNotMatch(src, /require\(['"]electron['"]\)|window\.(ruido|electron)|ipcRenderer/, f)
  }
})
