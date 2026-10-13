import { CASE_DIMENSIONS } from '../dimensions'

/** PRNG pequeno e determinístico: a mesma semente, o mesmo layout. */
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Os adesivos que vão no disco, com o tamanho de cada um (lado maior, em
 * unidades da cena). A etiqueta com o título é retangular.
 */
export const ADESIVOS = [
  { id: 'label', escala: 0.36, proporcao: 0.34 },
  { id: 'noise', escala: 0.3 },
  { id: 'onda', escala: 0.18 },
  { id: 'raio', escala: 0.13 },
  { id: 'fone', escala: 0.15 },
  { id: 'fita', escala: 0.17 },
  { id: 'coracao', escala: 0.1 },
  { id: 'planeta', escala: 0.15 },
  { id: 'estrela', escala: 0.07 },
  { id: 'estrela', escala: 0.055 },
  { id: 'estrela', escala: 0.045 },
]

/**
 * Layout `{ id, angulo, raio, escala, rotacao }` sobre a área de dados.
 *
 * Amostragem com rejeição: cada adesivo tenta lugares até não encostar
 * demais nos que já foram postos. Os grandes vão primeiro — é mais fácil
 * achar fresta para uma estrela do que para o wordmark.
 */
export function gerarLayout(seed, D = CASE_DIMENSIONS) {
  const rnd = mulberry32(seed)
  const min = D.disco.miolo + 0.06
  const max = D.disco.raio - 0.07
  const postos = []

  const ordem = [...ADESIVOS].sort((a, b) => b.escala - a.escala)
  for (const a of ordem) {
    let melhor = null
    for (let tentativa = 0; tentativa < 60; tentativa++) {
      const raio = min + rnd() * (max - min)
      const angulo = rnd() * Math.PI * 2
      const x = Math.cos(angulo) * raio
      const y = Math.sin(angulo) * raio
      const r = a.escala * 0.48
      const folga = postos.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.y - y) - p.r - r), Infinity)
      // o adesivo não pode sair do disco
      if (raio + r > D.disco.raio - 0.02) continue
      if (!melhor || folga > melhor.folga) melhor = { x, y, r, raio, angulo, folga }
      if (folga > 0.01) break
    }
    postos.push(melhor)
    // etiqueta fica quase reta; o resto, solto
    const rotacao = a.id === 'label' ? (rnd() - 0.5) * 0.4 : (rnd() - 0.5) * 1.6
    Object.assign(melhor, { id: a.id, escala: a.escala, proporcao: a.proporcao || 1, rotacao })
  }

  return postos.map(({ id, angulo, raio, escala, rotacao, proporcao }) => ({ id, angulo, raio, escala, rotacao, proporcao }))
}

export const SEMENTE_PADRAO = 7
