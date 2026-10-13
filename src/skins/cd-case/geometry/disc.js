import * as THREE from 'three'
import { CASE_DIMENSIONS } from '../dimensions'

/**
 * O disco em duas peças, as duas de LatheGeometry:
 * - a área de dados, do miolo à borda, com a quina arredondada — é onde
 *   mora o shader holográfico;
 * - o miolo transparente em volta do furo, de policarbonato puro.
 *
 * As duas giram em torno de Z (o lathe gira em Y e é deitado depois), com
 * a face de baixo em z = 0.
 */
export function geometriaDisco(D = CASE_DIMENSIONS) {
  const { raio, miolo, espessura } = D.disco
  const q = espessura * 0.4
  const perfil = [
    [miolo, 0],
    [raio - q, 0],
    [raio, q],
    [raio, espessura - q],
    [raio - q, espessura],
    [miolo, espessura],
    [miolo, 0],
  ].map(([r, h]) => new THREE.Vector2(r, h))
  const g = new THREE.LatheGeometry(perfil, 128)
  g.rotateX(Math.PI / 2)
  return g
}

export function geometriaMiolo(D = CASE_DIMENSIONS) {
  const { furo, miolo, espessura } = D.disco
  const e = espessura * 0.85
  const perfil = [
    [furo, 0],
    [miolo, 0],
    [miolo, e],
    [furo, e],
    [furo, 0],
  ].map(([r, h]) => new THREE.Vector2(r, h))
  const g = new THREE.LatheGeometry(perfil, 96)
  g.rotateX(Math.PI / 2)
  return g
}
