import THEME_DATA from '../shared/themes.json'

/**
 * Paletas.
 *
 * Cada tema dá as duas pontas do degradê: `deep` no canto de baixo, onde
 * ficam os graves, e `bright` no de cima, onde ficam os agudos. As mesmas
 * duas cores pintam o orbe e as barras — é o que mantém a barra 40 e a
 * célula 40 com a mesma cor no mesmo quadro.
 *
 * A lista mora em shared/themes.json porque o menu do tray precisa dela
 * também, e o processo principal é CommonJS: ele não consegue importar
 * este módulo. Com a lista em JSON os dois leem o mesmo arquivo, em vez de
 * o menu guardar uma cópia que envelhece no primeiro tema novo.
 *
 * As cores saem daqui como [r, g, b] em 0..1 e não como THREE.Color de
 * propósito: o espectro é um canvas 2D e não tem por que arrastar o three
 * junto só para ler uma cor.
 */
export const THEMES = THEME_DATA

/** Distância de matiz entre as duas pontas do degradê, em voltas. */
const CYCLE_SEPARATION = 0.20

/** Uma volta completa de matiz a cada seis minutos. */
const CYCLE_SPEED = 1 / 360

/** HSL → RGB, com h, s, l em 0..1. */
function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12
    const a = s * Math.min(l, 1 - l)
    return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

/**
 * As duas cores do tema neste instante.
 *
 * Pura de propósito: o orbe e o espectro desenham em loops separados, e
 * chamando isto com o mesmo relógio os dois chegam na mesma cor sem
 * precisar de estado compartilhado entre eles. Por isso o tempo vem de
 * fora, e ambos passam performance.now() — um relógio que começa a contar
 * na montagem faria as duas metades divergirem quando uma remonta.
 */
export function paletteAt(name, seconds) {
  const theme = THEMES[name] ?? THEMES.aurora
  if (!theme.cycle) return theme

  const h = (seconds * CYCLE_SPEED) % 1
  return {
    deep: hsl(h, 0.62, 0.58),
    bright: hsl((h + CYCLE_SEPARATION) % 1, 0.60, 0.74),
  }
}

export const DEFAULT_THEME = 'aurora'
