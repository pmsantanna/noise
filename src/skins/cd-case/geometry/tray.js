import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CASE_DIMENSIONS, camadas } from '../dimensions'
import { moldura, semIndice } from './shapes'

/** Barra de quinas arredondadas, já posicionada. */
function barra(l, a, p, x, y, z, raio = 0.005, rot = 0) {
  const g = new RoundedBoxGeometry(Math.max(l, raio * 2.1), Math.max(a, raio * 2.1), Math.max(p, raio * 2.1), 2, raio)
  if (rot) g.rotateZ(rot)
  g.translate(x, y, z)
  return g
}

/**
 * A placa do fundo da bandeja, à parte: ela leva um material próprio,
 * levemente fosco, que dá corpo ao estojo e não deixa a sombra (que fica
 * atrás) aparecer através dele.
 */
export function geometriaFundo(D = CASE_DIMENSIONS) {
  const z = camadas(D)
  return new RoundedBoxGeometry(D.largura, D.altura, D.base, 3, D.raioCanto).translate(0, 0, z.fundo + D.base / 2)
}

/**
 * A bandeja: paredes de fora e o miolo de plástico (o fundo é à parte).
 *
 * O que faz um estojo de CD parecer um estojo de CD é a quantidade de
 * arestas: cada degrau do plástico vira uma linha clara contra o fundo.
 * Então, além da placa e das paredes, entram:
 * - a moldura interna, com vãos no meio de cima, de baixo e da direita;
 * - as travas diagonais nos quatro cantos de dentro;
 * - a trava retangular na lombada, do lado da dobradiça;
 * - as abas que encostam na borda do disco.
 *
 * Tudo numa geometria só: um draw call, um material.
 */
export function geometriaBandeja(D = CASE_DIMENSIONS) {
  const z = camadas(D)
  const partes = []
  const add = (g) => { partes.push(semIndice(g)); g.dispose() }

  // paredes de fora: um fio para dentro da placa, senão as faces de fora
  // no mesmo plano brigam pelo depth buffer (z-fighting tracejado)
  const fio = 0.0015
  const b = D.bisel
  const paredes = new THREE.ExtrudeGeometry(moldura(D.largura - 2 * fio, D.altura - 2 * fio, D.raioCanto, D.parede), {
    depth: z.paredeAltura - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b * 0.8,
    bevelSegments: 3,
    curveSegments: 8,
  })
  paredes.translate(0, 0, z.baseFrente + b)
  add(paredes)

  /* moldura interna, em pedaços: os vãos são onde ela some */
  const I = D.interno
  const zi = z.baseFrente + I.altura / 2
  const xe = D.largura / 2 - I.recuo          // eixo da moldura, lado direito
  const ye = D.altura / 2 - I.recuo           // eixo, topo
  const xl = -D.largura / 2 + I.recuo + I.trava.x + I.trava.largura  // à esquerda, depois da trava
  const lado = (x0, x1, y) => {
    // um lado horizontal com o vão no meio
    const meio = (x0 + x1) / 2
    const v = I.entalheTopo / 2
    add(barra(meio - v - x0, I.largura, I.altura, (x0 + meio - v) / 2, y, zi))
    add(barra(x1 - (meio + v), I.largura, I.altura, (meio + v + x1) / 2, y, zi))
  }
  lado(xl, xe, ye)
  lado(xl, xe, -ye)
  // direita: dois trechos com o vão no meio
  const vl = I.entalheLado / 2
  add(barra(I.largura, ye - vl, I.altura, xe, (ye + vl) / 2, zi))
  add(barra(I.largura, ye - vl, I.altura, xe, -(ye + vl) / 2, zi))
  // esquerda: inteira, colada na trava
  add(barra(I.largura, 2 * ye, I.altura, xl, 0, zi))

  // travas diagonais nos cantos de dentro
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const cx = sx > 0 ? xe : xl
    add(barra(0.075, I.largura * 0.8, I.altura * 0.85, cx - sx * 0.03, sy * (ye - 0.03), zi, 0.004, sx * sy * Math.PI / 4))
  }

  // a trava da lombada: um retângulo vazado em pé, no meio da esquerda
  const T = I.trava
  const trava = new THREE.ExtrudeGeometry(moldura(T.largura, T.altura, 0.012, 0.014), {
    depth: I.altura * 1.3 - 2 * b,
    bevelEnabled: true,
    bevelThickness: b * 0.7,
    bevelSize: b * 0.6,
    bevelSegments: 2,
    curveSegments: 6,
  })
  trava.translate(-D.largura / 2 + I.recuo + T.x + T.largura / 2 - 0.02, 0, z.baseFrente + b)
  add(trava)

  // abas na borda do disco: em cima, embaixo, à direita e à esquerda
  const r = D.disco.raio + 0.012
  for (let i = 0; i < I.abasDisco; i++) {
    const a = (i / I.abasDisco) * Math.PI * 2
    const aba = barra(0.05, 0.014, I.altura * 0.8, 0, 0, 0, 0.004)
    aba.rotateZ(a + Math.PI / 2)
    aba.translate(D.disco.centroX + Math.cos(a) * r, Math.sin(a) * r, zi)
    add(aba)
  }

  const g = mergeGeometries(partes)
  partes.forEach((p) => p.dispose())
  g.computeBoundingSphere()
  return g
}
