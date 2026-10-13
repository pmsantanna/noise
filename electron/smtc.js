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
 * - saiu com código 2, o SMTC não existe nesta máquina (Windows anterior
 *   ao 1809, edição N): não adianta insistir, o recurso fica desligado e o
 *   menu avisa.
 *
 * O sidecar recebe `--parent <pid>` e sai sozinho se este processo morrer
 * sem avisar; no fechamento normal, quem o encerra é o `stop()`.
 *
 * Os logs são os da tabela de diagnóstico da spec de correção — `[smtc]
 * iniciando`, `spawn falhou`, `saiu com código`, `sem heartbeat`, `linha
 * inválida` — para o terminal do `npm run dev` dizer o que está errado.
 *
 * Quando ele morre, as sessões dele morrem junto (`onReset`); quem consome
 * apaga o que sabia e espera os snapshots novos.
 *
 * Nada aqui importa o Electron: o comando chega por parâmetro, e os testes
 * usam um sidecar falso em Node.
 */

const { spawn: spawnReal } = require('child_process')
const readline = require('readline')

const SAIDA_SEM_SUPORTE = 2
const SILENCIO_MAX_MS = 10 * 1000
const ESPERAS_MS = [1000, 2000, 4000, 8000, 16000, 30000]
const VIDA_ESTAVEL_MS = 60 * 1000

/**
 * Estados, para o menu:
 * `off` (parado de propósito), `starting`, `running`, `restarting`,
 * `unsupported` (sem SMTC), `missing` (executável não encontrado),
 * `unavailable` (sistema sem SMTC).
 */
function createSmtcSupervisor(opts) {
  const {
    command,                       // () => { cmd, args, env? } | { missing: true, path } | null
    spawn = spawnReal,
    console: saida = console,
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
      saida.warn('[smtc] sem heartbeat, reiniciando')
      log({ sidecar: 'sem batimento', ms: silenceMs })
      ultimoErro = `no heartbeat for ${silenceMs / 1000} s`
      try { proc.kill() } catch {}
    }, silenceMs)
  }

  function linha(txt) {
    let evt
    try { evt = JSON.parse(txt) } catch {
      // algo além de JSON no stdout: um Console.WriteLine de depuração
      saida.warn('[smtc] linha inválida:', txt.slice(0, 200))
      return
    }
    if (!evt || typeof evt.type !== 'string') return
    mudar('running')
    if (evt.type === 'error') {
      ultimoErro = String(evt.message || '')
      saida.warn('[smtc]', evt.message)
      log({ sidecar: 'erro', message: evt.message })
    }
    if (evt.type === 'heartbeat') return
    onEvent(evt)
  }

  function subir() {
    reinicio = null
    if (!querLigado || proc) return

    const c = command()
    if (!c) { mudar('unavailable'); return }
    if (c.missing) {
      if (estado !== 'missing') {
        saida.warn(`[smtc] exe não encontrado: ${c.path || '?'} — rode \`npm run build:sidecar\``)
      }
      mudar('missing')
      return
    }

    mudar(tentativa === 0 ? 'starting' : 'restarting')
    subiuEm = now()
    saida.log('[smtc] iniciando', c.cmd)

    let p
    try {
      // stdin fica de fora: quem vigia a vida do pai é o --parent, não um
      // pipe que fecharia sozinho se alguém rodasse o exe com stdin vazio
      p = spawn(c.cmd, c.args || [], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: c.env ? { ...process.env, ...c.env } : process.env,
      })
    } catch (e) {
      ultimoErro = String((e && e.message) || e)
      saida.error('[smtc] spawn falhou (caminho errado?)', ultimoErro)
      agendarReinicio()
      return
    }
    proc = p

    // readline junta os pedaços: um chunk do stdout pode cortar um JSON no meio
    readline.createInterface({ input: p.stdout }).on('line', (l) => {
      vigiar()
      const t = l.trim()
      if (t) linha(t)
    })
    p.stderr.on('data', (b) => {
      const txt = b.toString('utf8').trim()
      if (!txt) return
      saida.error('[smtc:stderr]', txt)
      ultimoErro = txt.split('\n')[0].slice(0, 200)
    })

    let terminou = false
    const fim = (code) => {
      if (terminou) return
      terminou = true
      if (vigia) { clearTimer(vigia); vigia = null }
      if (proc === p) proc = null
      const viveu = now() - subiuEm
      onReset()

      if (!querLigado) { mudar('off'); return }
      saida.warn('[smtc] saiu com código', code)
      if (code === SAIDA_SEM_SUPORTE) { mudar('unsupported'); return }

      if (viveu >= stableMs) tentativa = 0
      log({ sidecar: 'saiu', code, viveu, motivo: ultimoErro })
      agendarReinicio()
    }
    p.on('error', (e) => {
      ultimoErro = String((e && e.message) || e)
      saida.error('[smtc] spawn falhou (caminho errado?)', ultimoErro)
      fim(null)
    })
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
