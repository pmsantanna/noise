// Sidecar falso para os testes do supervisor: fala o mesmo protocolo do
// real (um JSON por linha) e se comporta conforme FAKE_MODE.
const modo = process.env.FAKE_MODE || 'normal'
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n')

if (modo === 'unsupported') { out({ type: 'error', message: 'old windows' }); process.exit(3) }
if (modo === 'crash') process.exit(1)

out({
  type: 'session',
  session: {
    sessionId: 'Chrome#1', app: 'Chrome', title: 'Daft Punk - Get Lucky (Official Video)',
    artist: 'DaftPunkVEVO', status: 'playing', positionMs: 1000, durationMs: 369000,
    lastUpdatedAt: Date.now(), playbackRate: 1,
  },
})

// 'mute' fica de pé sem bater: é o processo travado que o vigia mata
if (modo === 'normal') setInterval(() => out({ type: 'heartbeat', ts: Date.now() }), 50)
// sai quando o stdin fecha, como o real
process.stdin.on('end', () => process.exit(0))
process.stdin.resume()
setInterval(() => {}, 1000)
