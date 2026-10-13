import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { semIndice } from './shapes'
import { CASE_DIMENSIONS } from '../dimensions'

/**
 * O hub central: anéis concêntricos (LatheGeometry de um perfil 2D) e os
 * dentes em volta que seguram o disco pelo furo.
 *
 * Lathe gira em torno de Y; o resultado é deitado para girar em torno de
 * Z, que é o eixo do disco aqui.
 */
export function geometriaHub(D = CASE_DIMENSIONS) {
  const { raio, altura, dentes } = D.hub
  const furo = D.disco.furo

  // perfil (raio, altura) de dentro para fora: o pino com degrau, o vale
  // dos dentes e depois três anéis concêntricos até a borda — cada
  // crista é um círculo de luz no plástico
  const perfil = [
    [furo * 0.5, 0],
    [furo * 0.5, altura * 1.7],
    [furo * 0.7, altura * 1.9],
    [furo * 0.8, altura * 1.2],
    [furo * 1.05, altura * 0.55],
    [furo * 1.12, altura * 1.05],
    [raio * 0.62, altura * 1.05],
    [raio * 0.66, altura * 0.5],
    [raio * 0.72, altura * 0.95],
    [raio * 0.8, altura * 0.95],
    [raio * 0.84, altura * 0.4],
    [raio * 0.9, altura * 0.8],
    [raio * 0.96, altura * 0.8],
    [raio, altura * 0.2],
    [raio, 0],
  ].map(([r, h]) => new THREE.Vector2(r, h))

  const aneis = new THREE.LatheGeometry(perfil, 96)
  aneis.rotateX(Math.PI / 2)

  const partes = [semIndice(aneis)]
  aneis.dispose()

  // dentes: lâminas curtas em volta do furo, levemente inclinadas
  for (let i = 0; i < dentes; i++) {
    const a = (i / dentes) * Math.PI * 2
    const dente = new THREE.BoxGeometry(0.012, 0.024, altura * 1.4)
    dente.rotateZ(0.35)
    dente.translate(0, furo * 0.86, altura * 0.95)
    dente.rotateZ(a)
    const semUv = semIndice(dente)
    dente.dispose()
    partes.push(semUv)
  }
  partes.forEach((p) => p.deleteAttribute('uv'))

  const g = mergeGeometries(partes)
  partes.forEach((p) => p.dispose())
  return g
}
