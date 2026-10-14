import { useEffect, useMemo } from 'react'

const GRAU = Math.PI / 180
// a pose de repouso: a base mais perto (dominante em X), o lado direito um
// pouco, e um leve giro no plano — o estojo largado na mesa, não alinhado
// na régua. Tirada da silhueta da referência: a aresta de baixo 8% maior
// que a de cima, a da direita 3,5% maior que a da esquerda. A de antes
// (x -9, y -13) era dominante em Y e quase não mostrava as paredes.
export const POSE = { x: -14 * GRAU, y: -7 * GRAU, z: 4 * GRAU }
const LIMITE_X = 35 * GRAU
const INCLINACAO = 3 * GRAU
const VOLTA_MS = 4000
const CLIQUE_PX = 4
const CLIQUE_MS = 350
const DUPLO_MS = 260

/**
 * Gestos do estojo, no elemento do canvas:
 *
 * - clique no estojo: abre ou fecha a tampa;
 * - arrastar: gira em X e Y com inércia; X preso em ±35°, Y livre; 4 s
 *   parado e ele volta sozinho à pose;
 * - arrastar o disco com a tampa aberta: scratch — a velocidade do
 *   arrasto vira a velocidade do disco;
 * - duplo clique no disco: embaralha os adesivos;
 * - hover: inclina 3° na direção do cursor;
 * - roda: zoom de 0,9× a 1,15×.
 *
 * `pick(x, y)` diz o que está sob o cursor (`'tampa' | 'bandeja' |
 * 'disco' | null`) e `centroDisco()` onde fica o centro do disco na tela.
 */
export function useCaseDrag({ alvo, pick, centroDisco, tampaAberta, onClique, onDuploDisco, onInteracao, acordar }) {
  const s = useMemo(() => ({
    rotX: POSE.x, rotY: POSE.y, velX: 0, velY: 0,
    tiltX: 0, tiltY: 0, tiltAlvoX: 0, tiltAlvoY: 0,
    zoom: 1, zoomAlvo: 1,
    apertado: false, arrastou: false, modo: null,
    x0: 0, y0: 0, t0: 0, ultX: 0, ultY: 0, ultT: 0,
    angDisco: 0, scratchW: 0, scratchDelta: 0,
    ultimaInteracao: -1e9,
    cliquePendente: null,
  }), [])

  useEffect(() => {
    const el = alvo()
    if (!el) return undefined

    const agora = () => performance.now()
    const anguloNoDisco = (x, y) => {
      const c = centroDisco()
      return Math.atan2(-(y - c.y), x - c.x)
    }

    const down = (e) => {
      if (e.button !== 0) return
      const parte = pick(e.clientX, e.clientY)
      if (!parte) return
      el.setPointerCapture(e.pointerId)
      Object.assign(s, {
        apertado: true, arrastou: false, parte,
        modo: parte === 'disco' && tampaAberta() ? 'scratch' : 'girar',
        x0: e.clientX, y0: e.clientY, t0: agora(),
        ultX: e.clientX, ultY: e.clientY, ultT: agora(),
        velX: 0, velY: 0,
      })
      if (s.modo === 'scratch') s.angDisco = anguloNoDisco(e.clientX, e.clientY)
      s.ultimaInteracao = agora()
      acordar()
    }

    const move = (e) => {
      const r = el.getBoundingClientRect()
      if (!s.apertado) {
        // hover: o estojo olha um pouco para o cursor
        const nx = ((e.clientX - r.left) / r.width) * 2 - 1
        const ny = ((e.clientY - r.top) / r.height) * 2 - 1
        s.tiltAlvoY = Math.max(-1, Math.min(1, nx)) * INCLINACAO
        s.tiltAlvoX = Math.max(-1, Math.min(1, ny)) * INCLINACAO
        acordar()
        return
      }
      const t = agora()
      const dt = Math.max(1, t - s.ultT) / 1000
      const dx = e.clientX - s.ultX
      const dy = e.clientY - s.ultY
      if (Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > CLIQUE_PX) s.arrastou = true

      if (s.modo === 'scratch') {
        const a = anguloNoDisco(e.clientX, e.clientY)
        let d = a - s.angDisco
        if (d > Math.PI) d -= Math.PI * 2
        if (d < -Math.PI) d += Math.PI * 2
        s.angDisco = a
        s.scratchDelta += d
        s.scratchW = d / dt
      } else if (s.arrastou) {
        const k = 0.011
        s.rotY += dx * k
        s.rotX = Math.max(-LIMITE_X, Math.min(LIMITE_X, s.rotX + dy * k))
        s.velY = (dx * k) / dt
        s.velX = (dy * k) / dt
      }
      s.ultX = e.clientX
      s.ultY = e.clientY
      s.ultT = t
      s.ultimaInteracao = t
      acordar()
    }

    const up = (e) => {
      if (!s.apertado) return
      s.apertado = false
      try { el.releasePointerCapture(e.pointerId) } catch {}
      const rapido = agora() - s.t0 < CLIQUE_MS
      if (!s.arrastou && rapido) {
        // clique no disco espera um instante: pode ser o primeiro de um duplo
        if (s.parte === 'disco' && tampaAberta()) {
          clearTimeout(s.cliquePendente)
          s.cliquePendente = setTimeout(() => { s.cliquePendente = null; onClique(s.parte) }, DUPLO_MS)
        } else {
          onClique(s.parte)
        }
      } else if (s.arrastou) {
        onInteracao()
      }
      // inércia: se o dedo parou antes de soltar, não sai rodando
      if (agora() - s.ultT > 80) { s.velX = 0; s.velY = 0 }
      s.modo = null
      s.ultimaInteracao = agora()
      acordar()
    }

    const duplo = (e) => {
      if (pick(e.clientX, e.clientY) !== 'disco') return
      clearTimeout(s.cliquePendente)
      s.cliquePendente = null
      onDuploDisco()
      acordar()
    }

    const roda = (e) => {
      if (!pick(e.clientX, e.clientY)) return
      e.preventDefault()
      s.zoomAlvo = Math.max(0.9, Math.min(1.15, s.zoomAlvo * (1 - e.deltaY * 0.0012)))
      acordar()
    }

    const sair = () => { s.tiltAlvoX = 0; s.tiltAlvoY = 0; acordar() }

    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('dblclick', duplo)
    el.addEventListener('wheel', roda, { passive: false })
    el.addEventListener('pointerleave', sair)
    return () => {
      clearTimeout(s.cliquePendente)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('dblclick', duplo)
      el.removeEventListener('wheel', roda)
      el.removeEventListener('pointerleave', sair)
    }
  }, [alvo, pick, centroDisco, tampaAberta, onClique, onDuploDisco, onInteracao, acordar, s])

  /** Avança inércia, volta à pose, inclinação e zoom; devolve se algo mexe. */
  function step(dt) {
    const t = performance.now()
    let mexe = s.apertado

    if (!s.apertado) {
      if (Math.abs(s.velX) + Math.abs(s.velY) > 1e-3) {
        s.rotY += s.velY * dt
        s.rotX = Math.max(-LIMITE_X, Math.min(LIMITE_X, s.rotX + s.velX * dt))
        const atrito = Math.exp(-dt * 3.2)
        s.velX *= atrito
        s.velY *= atrito
        mexe = true
      } else {
        s.velX = 0
        s.velY = 0
      }

      if (t - s.ultimaInteracao > VOLTA_MS) {
        // volta pelo caminho curto: Y é livre e pode ter dado várias voltas
        const voltas = Math.round((s.rotY - POSE.y) / (Math.PI * 2))
        const alvoY = POSE.y + voltas * Math.PI * 2
        const k = 1 - Math.exp(-dt * 2.4)
        s.rotX += (POSE.x - s.rotX) * k
        s.rotY += (alvoY - s.rotY) * k
        if (Math.abs(POSE.x - s.rotX) + Math.abs(alvoY - s.rotY) > 1e-3) mexe = true
        else { s.rotX = POSE.x; s.rotY = alvoY }
      }
    }

    const kt = 1 - Math.exp(-dt * 6)
    s.tiltX += (s.tiltAlvoX - s.tiltX) * kt
    s.tiltY += (s.tiltAlvoY - s.tiltY) * kt
    s.zoom += (s.zoomAlvo - s.zoom) * kt
    if (Math.abs(s.tiltAlvoX - s.tiltX) + Math.abs(s.tiltAlvoY - s.tiltY) + Math.abs(s.zoomAlvo - s.zoom) > 1e-4) mexe = true

    return mexe
  }

  return { estado: s, step }
}
