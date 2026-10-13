// Sidecar falso para os testes do supervisor: fala o mesmo protocolo do
// real (um JSON por linha) e se comporta conforme FAKE_MODE.
const modo = process.env.FAKE_MODE || 'normal'
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n')

if (modo === 'unsupported') { out({ type: 'error', message: 'no smtc' }); process.exit(2) }
if (modo === 'crash') process.exit(1)

// como o real: sai sozinho quando o processo pai (--parent <pid>) morre
const i = process.argv.indexOf('--parent')
if (i > 0) {
  const pai = Number(process.argv[i + 1])
  setInterval(() => {
    try { process.kill(pai, 0) } catch { process.exit(0) }
  }, 200)
}

if (modo === 'garbage') process.stdout.write('Console.WriteLine de depuração\n')

const sessao = {
  sessionId: 'Chrome#1', app: 'Chrome', title: 'Daft Punk - Get Lucky (Official Video)',
  artist: 'DaftPunkVEVO', status: 'playing', positionMs: 1000, durationMs: 369000,
  lastUpdatedAt: Date.now(), playbackRate: 1,
}
// um JSON partido em dois pedaços do stdout: o readline tem de juntar
const linha = JSON.stringify({ type: 'session', session: sessao })
process.stdout.write(linha.slice(0, 40))
setTimeout(() => {
  process.stdout.write(linha.slice(40) + '\n')
  out({ type: 'sessions', ids: ['Chrome#1'] })
}, 30)

// 'mute' fica de pé sem bater: é o processo travado que o vigia mata
if (modo === 'normal' || modo === 'garbage') setInterval(() => out({ type: 'heartbeat', ts: Date.now() }), 50)
setInterval(() => {}, 1000)
