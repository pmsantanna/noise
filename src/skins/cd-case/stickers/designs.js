/**
 * Os desenhos dos adesivos, em canvas — set próprio do Noise.
 *
 * Cada desenho pinta dentro de uma célula quadrada (`t` = lado), centrado,
 * e deixa margem para o contorno branco de papel que o atlas acrescenta
 * em volta. `foil: true` marca os que ganham a camada holográfica por
 * cima da arte.
 *
 * Paleta: os tons do próprio app (mercúrio, índigo) e cores de adesivo de
 * caderno — nada copiado de referência nenhuma.
 */

const FONTE_GORDA = "900 {px}px 'Arial Rounded MT Bold', 'Segoe UI Black', 'Arial Black', system-ui, sans-serif"

function fonte(px) {
  return FONTE_GORDA.replace('{px}', String(Math.round(px)))
}

/** "NOISE" em letras infladas: contorno grosso, degradê e brilho. */
function noise(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  ctx.rotate(-0.08)
  ctx.font = fonte(t * 0.25)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'

  ctx.lineWidth = t * 0.07
  ctx.strokeStyle = '#2b2766'
  ctx.strokeText('NOISE', 0, 0)

  const g = ctx.createLinearGradient(0, -t * 0.14, 0, t * 0.14)
  g.addColorStop(0, '#ffc6f2')
  g.addColorStop(0.5, '#a99bff')
  g.addColorStop(1, '#5fd4ff')
  ctx.fillStyle = g
  ctx.fillText('NOISE', 0, 0)

  // brilho de plástico inflado: uma faixa clara no alto de cada letra
  ctx.globalCompositeOperation = 'source-atop'
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.beginPath()
  ctx.ellipse(0, -t * 0.07, t * 0.42, t * 0.035, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function onda(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  const n = 13
  const w = t * 0.042
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * w * 1.6
    const h = t * (0.08 + 0.28 * Math.abs(Math.sin(i * 0.9 + 0.4)) * (1 - Math.abs(i - 6) / 9))
    const g = ctx.createLinearGradient(0, -h, 0, h)
    g.addColorStop(0, '#7af0c8')
    g.addColorStop(1, '#3e3c82')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(x - w / 2, -h, w, h * 2, w / 2)
    ctx.fill()
  }
  ctx.restore()
}

function raio(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  const s = t / 100
  ctx.beginPath()
  ctx.moveTo(8 * s, -38 * s)
  ctx.lineTo(-20 * s, 6 * s)
  ctx.lineTo(-2 * s, 6 * s)
  ctx.lineTo(-10 * s, 38 * s)
  ctx.lineTo(22 * s, -8 * s)
  ctx.lineTo(4 * s, -8 * s)
  ctx.closePath()
  const g = ctx.createLinearGradient(0, -38 * s, 0, 38 * s)
  g.addColorStop(0, '#fff3a6')
  g.addColorStop(1, '#ffb32b')
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = 3 * s
  ctx.strokeStyle = '#b8621a'
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function estrela(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  const r = t * 0.36
  const i = r * 0.22
  ctx.beginPath()
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 - Math.PI / 2
    const rr = k % 2 === 0 ? r : i
    const x = Math.cos(a) * rr
    const y = Math.sin(a) * rr
    if (k === 0) ctx.moveTo(x, y)
    else ctx.quadraticCurveTo(0, 0, x, y)
  }
  ctx.closePath()
  ctx.fillStyle = '#e8ecff'
  ctx.fill()
  ctx.restore()
}

function fone(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2 + t * 0.04)
  ctx.lineCap = 'round'
  ctx.lineWidth = t * 0.06
  ctx.strokeStyle = '#3e3c82'
  ctx.beginPath()
  ctx.arc(0, 0, t * 0.27, Math.PI * 1.05, Math.PI * 1.95)
  ctx.stroke()
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#ff7aa8'
    ctx.beginPath()
    ctx.roundRect(s * t * 0.27 - t * 0.075, -t * 0.02, t * 0.15, t * 0.22, t * 0.06)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    ctx.beginPath()
    ctx.roundRect(s * t * 0.27 - t * 0.04, t * 0.01, t * 0.03, t * 0.12, t * 0.015)
    ctx.fill()
  }
  ctx.restore()
}

function fita(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  const w = t * 0.74
  const h = t * 0.48
  ctx.fillStyle = '#2f2c5c'
  ctx.beginPath()
  ctx.roundRect(-w / 2, -h / 2, w, h, t * 0.04)
  ctx.fill()
  ctx.fillStyle = '#ffd36e'
  ctx.beginPath()
  ctx.roundRect(-w * 0.42, -h * 0.38, w * 0.84, h * 0.42, t * 0.02)
  ctx.fill()
  ctx.fillStyle = '#2f2c5c'
  ctx.font = fonte(t * 0.07)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('SIDE A', 0, -h * 0.17)
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#e8ecff'
    ctx.beginPath()
    ctx.arc(s * w * 0.2, h * 0.18, t * 0.06, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#2f2c5c'
    ctx.beginPath()
    ctx.arc(s * w * 0.2, h * 0.18, t * 0.025, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function coracao(ctx, t) {
  const mapa = [
    '.XX.XX.',
    'XXXXXXX',
    'XXXXXXX',
    '.XXXXX.',
    '..XXX..',
    '...X...',
  ]
  const p = t * 0.085
  const x0 = t / 2 - (mapa[0].length * p) / 2
  const y0 = t / 2 - (mapa.length * p) / 2
  mapa.forEach((linha, j) => {
    ;[...linha].forEach((c, i) => {
      if (c !== 'X') return
      ctx.fillStyle = (i + j) % 3 === 0 ? '#ff4f7b' : '#ff6f93'
      ctx.fillRect(x0 + i * p, y0 + j * p, p + 0.5, p + 0.5)
    })
  })
  ctx.fillStyle = 'rgba(255,255,255,0.7)'
  ctx.fillRect(x0 + p, y0 + p, p, p)
}

function planeta(ctx, t) {
  ctx.save()
  ctx.translate(t / 2, t / 2)
  const r = t * 0.2
  const anel = (frente) => {
    ctx.save()
    ctx.rotate(-0.35)
    ctx.beginPath()
    ctx.ellipse(0, 0, r * 1.75, r * 0.45, 0, frente ? 0 : Math.PI, frente ? Math.PI : Math.PI * 2)
    ctx.lineWidth = t * 0.035
    ctx.strokeStyle = '#ffd36e'
    ctx.stroke()
    ctx.restore()
  }
  anel(false)
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r)
  g.addColorStop(0, '#b8f0ff')
  g.addColorStop(1, '#6a63d8')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  anel(true)
  ctx.restore()
}

export const DESENHOS = {
  noise: { desenhar: noise, foil: true },
  onda: { desenhar: onda, foil: false },
  raio: { desenhar: raio, foil: true },
  estrela: { desenhar: estrela, foil: true },
  fone: { desenhar: fone, foil: false },
  fita: { desenhar: fita, foil: false },
  coracao: { desenhar: coracao, foil: false },
  planeta: { desenhar: planeta, foil: true },
}
