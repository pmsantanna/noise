/**
 * O relógio da letra, sem React e sem DOM — para dar para testar no Node.
 *
 * O SMTC não manda a posição em tempo real: os eventos de linha do tempo
 * chegam por volta de 1 Hz, e entre eles a posição é extrapolada a partir
 * do último ponto conhecido. Cada snapshot é uma âncora: posição, instante
 * em que ela valia e a velocidade de reprodução.
 */

/** Divergência que conta como seek: reancora sem animação. */
export const SALTO_MS = 1500

/** Abaixo disto a diferença é só o tremor entre leituras: fica a âncora antiga. */
export const TREMOR_MS = 250

/**
 * Posição agora = positionMs + (agora − lastUpdatedAt) × playbackRate,
 * só enquanto toca, e nunca além da duração.
 */
export function extrapolar(a, agora) {
  if (!a) return 0
  let p = Number(a.positionMs) || 0
  if (a.status === 'playing' && a.lastUpdatedAt > 0) {
    p += Math.max(0, agora - a.lastUpdatedAt) * (a.playbackRate > 0 ? a.playbackRate : 1)
  }
  if (a.durationMs > 0) p = Math.min(p, a.durationMs)
  return Math.max(0, p)
}

/**
 * Decide se o snapshot novo vira a âncora.
 *
 * - faixa nova: âncora nova, sem animação;
 * - mesma faixa, mesmo estado, diferença menor que o tremor: fica a velha
 *   (reancorar por 80 ms de tremor faria a linha ativa voltar e avançar
 *   na fronteira entre duas linhas);
 * - diferença maior que 1,5 s: foi seek — âncora nova, sem animação;
 * - o resto: âncora nova, com animação normal.
 */
export function reancorar(anterior, novo, agora) {
  if (!novo) return { ancora: null, salto: true }
  if (!anterior || anterior.trackKey !== novo.trackKey) return { ancora: novo, salto: true }

  const previsto = extrapolar(anterior, agora)
  const real = extrapolar(novo, agora)
  const d = Math.abs(real - previsto)

  const mesmoEstado = anterior.status === novo.status && anterior.playbackRate === novo.playbackRate
  if (mesmoEstado && d < TREMOR_MS) return { ancora: anterior, salto: false }
  return { ancora: novo, salto: d > SALTO_MS }
}

/**
 * Índice da linha ativa: a última com `tMs` ≤ posição, ou -1 antes da
 * primeira. Busca binária, porque roda a cada quadro sobre centenas de
 * linhas.
 */
export function linhaAtiva(linhas, posMs) {
  let lo = 0
  let hi = (linhas ? linhas.length : 0) - 1
  let achou = -1
  while (lo <= hi) {
    const meio = (lo + hi) >> 1
    if (linhas[meio].tMs <= posMs) { achou = meio; lo = meio + 1 }
    else hi = meio - 1
  }
  return achou
}

/** Fração 0..1 da faixa, para a rolagem lenta da letra simples. */
export function fracao(posMs, durMs) {
  if (!(durMs > 0)) return 0
  return Math.max(0, Math.min(1, posMs / durMs))
}

/**
 * A letra cabe como sincronizada nesta faixa?
 *
 * Só com linhas com tempo e uma linha do tempo em que dá para confiar.
 * Sem isso, a sincronizada vira texto simples em rolagem lenta — destacar
 * a linha errada é pior do que não destacar nenhuma.
 */
export function modoLetra(np, lyrics) {
  if (!lyrics) return 'none'
  if (lyrics.kind === 'synced') return np && np.timelineOk ? 'synced' : 'plain'
  return lyrics.kind
}

/** Texto corrido de qualquer letra, para o modo simples. */
export function textoSimples(lyrics) {
  if (!lyrics) return ''
  if (lyrics.kind === 'plain') return lyrics.text
  if (lyrics.kind === 'synced') return lyrics.lines.map((l) => l.text).join('\n')
  return ''
}
