import * as THREE from 'three'

/** Caminho de retângulo com cantos arredondados, centrado na origem. */
export function retangulo(alvo, largura, altura, raio) {
  const x = -largura / 2
  const y = -altura / 2
  const r = Math.min(raio, largura / 2, altura / 2)
  alvo.moveTo(x + r, y)
  alvo.lineTo(x + largura - r, y)
  alvo.quadraticCurveTo(x + largura, y, x + largura, y + r)
  alvo.lineTo(x + largura, y + altura - r)
  alvo.quadraticCurveTo(x + largura, y + altura, x + largura - r, y + altura)
  alvo.lineTo(x + r, y + altura)
  alvo.quadraticCurveTo(x, y + altura, x, y + altura - r)
  alvo.lineTo(x, y + r)
  alvo.quadraticCurveTo(x, y, x + r, y)
  return alvo
}

/** Moldura: retângulo arredondado com um furo retangular dentro. */
export function moldura(largura, altura, raio, espessura) {
  const forma = retangulo(new THREE.Shape(), largura, altura, raio)
  const furo = retangulo(new THREE.Path(), largura - 2 * espessura, altura - 2 * espessura, raio * 0.5)
  forma.holes.push(furo)
  return forma
}

/** Para juntar geometrias, todas precisam ser não indexadas. */
export function semIndice(g) {
  return g.index ? g.toNonIndexed() : g.clone()
}
