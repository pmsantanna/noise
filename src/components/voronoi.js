import * as THREE from 'three'

/**
 * Sementes distribuídas por espiral de Fibonacci: a forma mais barata de
 * espalhar N pontos numa esfera com áreas quase iguais. Áreas iguais
 * importam aqui — células de tamanhos diferentes dariam pesos visuais
 * diferentes para faixas de frequência igualmente importantes.
 *
 * Ordenadas por latitude: a banda de cada célula é a sua altura. Grave no
 * polo sul, agudo no polo norte. O orbe vira um espectro esférico.
 */
export function fibonacciSeeds(n) {
  const golden = Math.PI * (3 - Math.sqrt(5))
  const pts = []

  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const th = golden * i
    pts.push(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r))
  }

  pts.sort((a, b) => a.y - b.y)
  return pts
}

/**
 * Para cada vértice: qual célula ele pertence, qual é a vizinha mais
 * próxima, e o quão fundo ele está dentro da própria célula.
 *
 * Guardar as duas células permite interpolar o deslocamento perto da
 * fronteira. Sem isso, células vizinhas com amplitudes diferentes
 * rasgariam a malha.
 *
 * Roda uma vez, na montagem — a geometria não muda de lugar no espaço
 * das células, só se desloca ao longo das normais.
 */
export function assignCells(geometry, seeds) {
  const pos = geometry.attributes.position
  const n = pos.count

  const cellA = new Float32Array(n)
  const cellB = new Float32Array(n)
  const depth = new Float32Array(n)

  const v = new THREE.Vector3()
  let maxDepth = 0

  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).normalize()

    // produto escalar maior = mais perto, em distância angular
    let best = -2, second = -2
    let iBest = 0, iSecond = 0

    for (let s = 0; s < seeds.length; s++) {
      const d = v.dot(seeds[s])
      if (d > best) {
        second = best; iSecond = iBest
        best = d; iBest = s
      } else if (d > second) {
        second = d; iSecond = s
      }
    }

    cellA[i] = iBest
    cellB[i] = iSecond
    depth[i] = best - second        // ~0 na fronteira, máximo no centro
    if (depth[i] > maxDepth) maxDepth = depth[i]
  }

  const inv = maxDepth > 0 ? 1 / maxDepth : 1
  for (let i = 0; i < n; i++) depth[i] *= inv

  geometry.setAttribute('aCellA', new THREE.BufferAttribute(cellA, 1))
  geometry.setAttribute('aCellB', new THREE.BufferAttribute(cellB, 1))
  geometry.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1))
}

/**
 * Uma textura de N×1 pixels carrega as amplitudes para a GPU. É o caminho
 * mais portátil: array de uniforms com índice variável depende da versão
 * de GLSL, textura funciona em qualquer lugar.
 */
export function createBandTexture(count) {
  const data = new Uint8Array(count * 4)
  const tex = new THREE.DataTexture(data, count, 1, THREE.RGBAFormat)
  tex.minFilter = THREE.NearestFilter   // sem borrar entre faixas vizinhas
  tex.magFilter = THREE.NearestFilter
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return { tex, data }
}
