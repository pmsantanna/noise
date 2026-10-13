/**
 * Supervisor do sidecar do SMTC.
 *
 * O sidecar (sidecar/Program.cs) é um executável à parte que imprime um
 * JSON por linha. Este módulo sobe o processo, corta o stdout em linhas,
 * repassa cada evento e cuida de que ele continue vivo:
 *
 * - sem nenhuma linha por 10 s (o sidecar bate a cada 5 s), o processo é
 *   dado como travado e morto;
 * - morreu por qualquer motivo, sobe de novo com espera de 1, 2, 4, 8, 16
 *   e 30 s — e a espera volta para 1 s depois de um minuto de vida
 *   estável;
 * - saiu com código 3, é Windows anterior ao 1809: não adianta insistir,
 *   o recurso fica desligado e o menu avisa.
 *
 * Quando ele morre, as sessões dele morrem junto (`onReset`); quem consome
 * apaga o que sabia e espera os snapshots novos.
 *
 * Nada aqui importa o Electron: o comando chega por parâmetro, e os testes
 * usam um sidecar falso em Node.
 */

const { spawn: spawnReal } = require('child_process')

const SAIDA_SEM_SUPORTE = 3
const SILENCIO_MAX_MS = 10 * 1000
const ESPERAS_MS = [1000, 2000, 4000, 8000, 16000, 30000]
const VIDA_ESTAVEL_MS = 60 * 1000

/**
 * Estados, para o menu:
 * `off` (parado de propósito), `starting`, `running`, `restarting`,
 * `unsupported` (Windows < 1809), `missing` (executável não encontrado),
 * `unavailable` (sistema sem SMTC).
 */
function createSmtcSupervisor(opts) {
  const {
    command,                       // () => { cmd, args, env? } | { missing: true } | null
    spawn = spawnReal,
    onEvent = () => {},
    onReset = () => {},
    onState = () => {},
    log = () => {},
    now = () => Date.now(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    silenceMs = SILENCIO_MAX_MS,
    backoffMs = ESPERAS_MS,
    stableMs = VIDA_ESTAVEL_MS,
  } = opts

  let proc = null
  let estado = 'off'
  let querLigado = false
  let tentativa = 0
  let subiuEm = 0
  let vigia = null
  let reinicio = null
  let ultimoErro = null

  function mudar(e) {
    if (estado === e) return
    estado = e
    onState(e)
  }

  function vigiar() {
    if (vigia) clearTimer(vigia)
    vigia = setTimer(() => {
      vigia = null
      if (!proc) return
      log({ sidecar: 'sem batimento', ms: silenceMs })
      ultimoErro = `no heartbeat for ${silenceMs / 1000} s`
      try { proc.kill() } catch {}
    }, silenceMs)
  }

  function linha(txt) {
    let evt
    try { evt = JSON.parse(txt) } catch { return }   // linha truncada: ignora
    if (!evt || typeof evt.type !== 'string') return
    mudar('running')
    if (evt.type === 'error') { ultimoErro = String(evt.message || ''); log({ sidecar: 'erro', message: evt.message }) }
    if (evt.type === 'heartbeat') return
    onEvent(evt)
  }

  function subir() {
    reinicio = null
    if (!querLigado || proc) return

    const c = command()
    if (!c) { mudar('unavailable'); return }
    if (c.missing) { mudar('missing'); return }

    mudar(tentativa === 0 ? 'starting' : 'restarting')
    subiuEm = now()

    let p
    try {
      p = spawn(c.cmd, c.args || [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: c.env ? { ...process.env, ...c.env } : process.env,
      })
    } catch (e) {
      ultimoErro = String((e && e.message) || e)
      agendarReinicio()
      return
    }
    proc = p

    let resto = ''
    p.stdout.on('data', (b) => {
      vigiar()
      resto += b.toString('utf8')
      let corte
      while ((corte = resto.indexOf('\n')) >= 0) {
        const l = resto.slice(0, corte).trim()
        resto = resto.slice(corte + 1)
        if (l) linha(l)
      }
    })
    p.stderr.on('data', (b) => {
      const txt = b.toString('utf8').trim()
      if (txt) ultimoErro = txt.split('\n')[0].slice(0, 200)
    })
    // stdin aberto é o cordão: quando este processo morre, o sidecar lê
    // EOF e sai junto. Erro de escrita aqui não interessa
    p.stdin.on('error', () => {})

    let terminou = false
    const fim = (code) => {
      if (terminou) return
      terminou = true
      if (vigia) { clearTimer(vigia); vigia = null }
      if (proc === p) proc = null
      const viveu = now() - subiuEm
      onReset()

      if (code === SAIDA_SEM_SUPORTE) { mudar('unsupported'); return }
      if (!querLigado) { mudar('off'); return }

      if (viveu >= stableMs) tentativa = 0
      log({ sidecar: 'saiu', code, viveu, motivo: ultimoErro })
      agendarReinicio()
    }
    p.on('error', (e) => { ultimoErro = String((e && e.message) || e); fim(null) })
    p.on('exit', (code) => fim(code))

    vigiar()
  }

  function agendarReinicio() {
    if (!querLigado) return
    const espera = backoffMs[Math.min(tentativa, backoffMs.length - 1)]
    tentativa++
    mudar('restarting')
    reinicio = setTimer(subir, espera)
  }

  return {
    start() {
      querLigado = true
      if (estado === 'unsupported') return
      if (!proc && !reinicio) { tentativa = 0; subir() }
    },

    stop() {
      querLigado = false
      if (reinicio) { clearTimer(reinicio); reinicio = null }
      if (vigia) { clearTimer(vigia); vigia = null }
      if (proc) {
        const p = proc
        proc = null
        try { p.stdin.end() } catch {}
        try { p.kill() } catch {}
        onReset()
      }
      if (estado !== 'unsupported' && estado !== 'missing' && estado !== 'unavailable') mudar('off')
    },

    state: () => estado,
    lastError: () => ultimoErro,
    pid: () => (proc ? proc.pid : null),
  }
}

module.exports = { createSmtcSupervisor, SAIDA_SEM_SUPORTE, SILENCIO_MAX_MS, ESPERAS_MS }
