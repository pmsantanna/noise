import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { semIndice } from './shapes'
import { CASE_DIMENSIONS, camadas } from '../dimensions'
import { moldura } from './shapes'

/**
 * A tampa: placa fina arredondada, borda em relevo e as abas de encaixe
 * do lado oposto à dobradiça.
 *
 * A geometria sai já no espaço do pivô — a origem é o eixo da dobradiça,
 * na lateral esquerda — para a abertura ser só uma rotação em Y.
 */
export function geometriaTampa(D = CASE_DIMENSIONS) {
  const z = camadas(D)
  const partes = []

  const placa = new RoundedBoxGeometry(D.largura, D.altura, D.tampa, 3, D.raioCanto)
  placa.translate(0, 0, z.tampaFundo + D.tampa / 2)
  partes.push(semIndice(placa))
  placa.dispose()

  const borda = new THREE.ExtrudeGeometry(moldura(D.largura - 0.004, D.altura - 0.004, D.raioCanto, D.bordaTampa), {
    depth: D.relevo,
    bevelEnabled: true,
    bevelThickness: D.bisel * 0.6,
    bevelSize: D.bisel * 0.6,
    bevelSegments: 3,
    curveSegments: 8,
  })
  borda.translate(0, 0, z.tampaFrente)
  partes.push(semIndice(borda))
  borda.dispose()

  // o degrau de dentro da tampa: mais um par de linhas paralelas às
  // bordas, como no estojo de verdade (é onde o encarte da frente encaixa)
  const recuo = D.interno.recuo * 0.85
  const degrau = new THREE.ExtrudeGeometry(moldura(D.largura - 2 * recuo, D.altura - 2 * recuo, 0.01, 0.012), {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 6,
  })
  degrau.translate(0.01, 0, z.tampaFundo - 0.006)
  partes.push(semIndice(degrau))
  degrau.dispose()

  for (const y of D.abas.y) {
    const aba = new THREE.BoxGeometry(D.abas.largura, D.abas.altura, D.abas.profundidade)
    aba.translate(D.largura / 2 - D.parede - D.abas.largura / 2 - 0.004, y, z.tampaFundo - D.abas.profundidade / 2)
    partes.push(semIndice(aba))
    aba.dispose()
  }

  // para o espaço do pivô: dobradiça na origem
  const g = mergeGeometries(partes)
  partes.forEach((p) => p.dispose())
  g.translate(D.largura / 2, 0, -z.dobradicaZ)
  g.computeBoundingSphere()
  return g
}

/** Os dois cilindros curtos da dobradiça, em pé na lateral esquerda. */
export function geometriaDobradica(D = CASE_DIMENSIONS) {
  const partes = [-1, 1].map((s) => {
    const c = new THREE.CylinderGeometry(D.dobradica.raio, D.dobradica.raio, D.dobradica.comprimento, 20)
    c.translate(0, s * D.dobradica.y, 0)
    return semIndice(c)
  })
  const g = mergeGeometries(partes)
  partes.forEach((p) => p.dispose())
  return g
}
