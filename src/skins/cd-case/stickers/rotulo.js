import * as THREE from 'three'

const L = 1024

/**
 * O rótulo impresso do disco quando a faixa não tem capa.
 *
 * Um CD de verdade tem a face de cima impressa — é ali que a capa do álbum
 * vai quando ela existe (a textura da capa entra direto, mapeada em
 * projeção plana sobre o anel do rótulo). Sem capa, sai este: preto
 * profundo com um degradê frio, anéis finos de serigrafia, o nome do app em
 * volta e o orbe no meio do arco — a cara de um disco promocional.
 *
 * O desenho cobre o quadrado inteiro; quem recorta o anel é a geometria
 * (o rótulo é um anel com UV planar, então o centro e a borda nunca
 * aparecem).
 */
export function criarRotuloPadrao() {
  const c = document.createElement('canvas')
  c.width = c.height = L
  const ctx = c.getContext('2d')
  const m = L / 2

  const fundo = ctx.createRadialGradient(m * 0.7, m * 0.6, m * 0.1, m, m, m)
  fundo.addColorStop(0, '#2b2766')
  fundo.addColorStop(0.55, '#121226')
  fundo.addColorStop(1, '#07070d')
  ctx.fillStyle = fundo
  ctx.fillRect(0, 0, L, L)

  // anéis de serigrafia: finos, irregulares no espaçamento
  ctx.strokeStyle = 'rgba(220, 230, 255, 0.07)'
  ctx.lineWidth = 2
  for (let r = m * 0.36; r < m * 0.98; r += m * (0.035 + ((r * 7) % 13) / 900)) {
    ctx.beginPath()
    ctx.arc(m, m, r, 0, Math.PI * 2)
    ctx.stroke()
  }

  // o nome em volta, como texto de borda de disco promocional
  ctx.save()
  ctx.translate(m, m)
  ctx.fillStyle = 'rgba(220, 230, 255, 0.55)'
  ctx.font = "600 34px 'JetBrains Mono', ui-monospace, Consolas, monospace"
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const texto = 'NOISE · NOW PLAYING · NOISE · NOW PLAYING · '
  const raio = m * 0.86
  for (let i = 0; i < texto.length; i++) {
    const a = (i / texto.length) * Math.PI * 2 - Math.PI / 2
    ctx.save()
    ctx.rotate(a)
    ctx.translate(0, -raio)
    ctx.fillText(texto[i], 0, 0)
    ctx.restore()
  }
  ctx.restore()

  // o orbe em arco, num canto do rótulo
  const o = ctx.createRadialGradient(m * 1.28, m * 0.72, 4, m * 1.32, m * 0.76, m * 0.2)
  o.addColorStop(0, '#d9fbff')
  o.addColorStop(0.5, '#7a6cff')
  o.addColorStop(1, 'rgba(62, 60, 130, 0)')
  ctx.fillStyle = o
  ctx.beginPath()
  ctx.arc(m * 1.32, m * 0.76, m * 0.2, 0, Math.PI * 2)
  ctx.fill()

  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
