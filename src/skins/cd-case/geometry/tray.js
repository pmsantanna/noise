import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { semIndice } from './shapes'
import { CASE_DIMENSIONS, camadas } from '../dimensions'
import { moldura } from './shapes'

/**
 * A bandeja: placa do fundo (RoundedBox) e as paredes, extrudadas de uma
 * moldura. Uma geometria só, para a transmissão ser um passe e não dois.
 */
export function geometriaBandeja(D = CASE_DIMENSIONS) {
  const z = camadas(D)

  const base = new RoundedBoxGeometry(D.largura, D.altura, D.base, 3, D.raioCanto)
  base.translate(0, 0, z.fundo + D.base / 2)

  // as paredes ficam um fio para dentro da placa: com as faces de fora no
  // mesmo plano, as duas brigariam pelo depth buffer (z-fighting tracejado)
  const fio = 0.0015
  const paredes = new THREE.ExtrudeGeometry(moldura(D.largura - 2 * fio, D.altura - 2 * fio, D.raioCanto, D.parede), {
    depth: z.paredeAltura,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 6,
  })
  paredes.translate(0, 0, z.baseFrente)

  const g = mergeGeometries([semIndice(base), semIndice(paredes)])
  base.dispose()
  paredes.dispose()
  g.computeBoundingSphere()
  return g
}
