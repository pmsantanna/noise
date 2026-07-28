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

// Quantas faixas cada vértice mistura.
//
// 6 em vez de 4 porque uma faixa forte e estreita — um bumbo, que é
// justamente banda estreita — empurrava só a sua vizinhança imediata e
// levantava um cone. Com a vizinhança mais larga o mesmo pico vira cúpula.
const K = 6

/**
 * Para cada vértice: as K faixas mais próximas e o peso de cada uma.
 *
 * Uma partição dura em células deixa marca. Onde duas células vizinhas
 * carregam energias diferentes, a superfície ganha uma dobra, e o conjunto
 * dessas dobras desenha a malha de contornos que lê como espuma ou ondas
 * sobre o orbe. Misturar só as duas células mais próximas suaviza a
 * fronteira entre elas, mas não os pontos onde três se encontram — e são
 * justamente esses vértices que amarram os contornos numa rede.
 *
 * Aqui o valor de cada vértice é a média ponderada das K faixas mais
 * próximas, com peso
 *
 *     w = (1 - d / dK+1)²
 *
 * onde d é a distância angular até a semente e dK+1 a distância até a
 * primeira semente de fora do conjunto. O peso da K-ésima chega a zero
 * exatamente quando ela empata com a K+1-ésima, que é o instante em que as
 * duas trocam de lugar — então o campo atravessa a troca sem degrau. Sem
 * fronteiras, sem dobras, sem contornos.
 *
 * Roda uma vez, na montagem.
 */
export function assignCells(geometry, seeds) {
  const pos = geometry.attributes.position
  const n = pos.count

  // seis faixas não cabem num atributo só: vão em dois vec4, com as duas
  // últimas casas do segundo zeradas
  const cellsA = new Float32Array(n * 4)
  const cellsB = new Float32Array(n * 4)
  const weightsA = new Float32Array(n * 4)
  const weightsB = new Float32Array(n * 4)

  const v = new THREE.Vector3()

  // K+1 mais próximas, em ordem decrescente de produto escalar
  const dots = new Float64Array(K + 1)
  const idx = new Int32Array(K + 1)

  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).normalize()

    dots.fill(-2)
    idx.fill(0)

    for (let s = 0; s < seeds.length; s++) {
      const d = v.dot(seeds[s])
      if (d <= dots[K]) continue
      let j = K
      while (j > 0 && dots[j - 1] < d) {
        dots[j] = dots[j - 1]
        idx[j] = idx[j - 1]
        j--
      }
      dots[j] = d
      idx[j] = s
    }

    // produto escalar vira ângulo: o peso precisa cair com a distância real
    const cut = Math.acos(Math.min(1, Math.max(-1, dots[K])))
    let sum = 0

    const w = new Float64Array(K)
    for (let k = 0; k < K; k++) {
      const ang = Math.acos(Math.min(1, Math.max(-1, dots[k])))
      const t = cut > 0 ? Math.max(0, 1 - ang / cut) : 1
      w[k] = t * t
      sum += w[k]
    }

    // normaliza: o deslocamento é média, não soma — senão vértices com mais
    // vizinhas próximas inchariam sozinhos
    const inv = sum > 0 ? 1 / sum : 0
    for (let k = 0; k < K; k++) {
      const target = k < 4 ? cellsA : cellsB
      const wTarget = k < 4 ? weightsA : weightsB
      const slot = i * 4 + (k % 4)
      target[slot] = idx[k]
      wTarget[slot] = w[k] * inv
    }
    if (sum === 0) weightsA[i * 4] = 1
  }

  geometry.setAttribute('aCells', new THREE.BufferAttribute(cellsA, 4))
  geometry.setAttribute('aCellsB', new THREE.BufferAttribute(cellsB, 4))
  geometry.setAttribute('aWeights', new THREE.BufferAttribute(weightsA, 4))
  geometry.setAttribute('aWeightsB', new THREE.BufferAttribute(weightsB, 4))
}

/**
 * Uma malha só de placas, uma por faixa, para a pele Hexcore.
 *
 * A primeira tentativa foi recortar as placas do próprio icosaedro,
 * marcando cada triângulo com a sua célula. Funciona, mas a borda da placa
 * passa a ser o contorno serrilhado dos triângulos, e no tamanho da janela
 * cabem só quatro ou cinco triângulos no raio de uma célula — o hexágono
 * vira uma mancha denteada.
 *
 * Aqui cada placa é um leque de seis triângulos em torno da sua semente,
 * com os vértices do anel postos sobre a esfera. A borda sai exata em
 * qualquer tamanho, o hexágono é o de verdade, e o total desaba de dezenas
 * de milhares de triângulos para 64 × 6.
 *
 * As células de Voronoi de uma espiral de Fibonacci já são quase todas
 * hexagonais — com doze pentágonos, que a topologia da esfera exige, como
 * numa bola de futebol. Desenhá-las como hexágonos regulares é menos
 * aproximação do que parece.
 *
 * aEdge sai 1 no centro e 0 no anel, que é o degradê radial de onde o
 * brilho de runa é lido.
 */
export function plateGeometry(seeds, radius) {
  const LADOS = 6

  // raio angular de um hexágono com a área de uma célula: para N células,
  // cada uma cobre 4π/N esferorradianos
  const areaCelula = (4 * Math.PI) / seeds.length
  const rho = Math.sqrt(areaCelula / ((3 * Math.sqrt(3)) / 2))

  const verts = seeds.length * LADOS * 3
  const positions = new Float32Array(verts * 3)
  const centers = new Float32Array(verts * 3)
  const plates = new Float32Array(verts)
  const edges = new Float32Array(verts)

  const t1 = new THREE.Vector3()
  const t2 = new THREE.Vector3()
  const anel = []
  let w = 0

  const escreve = (p, c, indice, borda) => {
    positions[w * 3] = p.x * radius
    positions[w * 3 + 1] = p.y * radius
    positions[w * 3 + 2] = p.z * radius
    centers[w * 3] = c.x
    centers[w * 3 + 1] = c.y
    centers[w * 3 + 2] = c.z
    plates[w] = indice
    edges[w] = borda
    w++
  }

  for (let i = 0; i < seeds.length; i++) {
    const c = seeds[i]

    // uma base tangente por placa. A escolha salta perto dos polos, mas as
    // placas são independentes: saltar só gira aquele hexágono no lugar,
    // não deixa costura como deixaria num campo contínuo.
    const eixo = Math.abs(c.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
    t1.crossVectors(eixo, c).normalize()
    t2.crossVectors(c, t1).normalize()

    // fase própria, senão todos os hexágonos apontam para o mesmo lado
    const fase = (i * 2.39996) % (Math.PI / 3)

    anel.length = 0
    for (let k = 0; k < LADOS; k++) {
      const a = fase + (k * 2 * Math.PI) / LADOS
      anel.push(
        new THREE.Vector3()
          .copy(c).multiplyScalar(Math.cos(rho))
          .addScaledVector(t1, Math.cos(a) * Math.sin(rho))
          .addScaledVector(t2, Math.sin(a) * Math.sin(rho))
          .normalize()
      )
    }

    for (let k = 0; k < LADOS; k++) {
      escreve(c, c, i, 1)
      escreve(anel[k], c, i, 0)
      escreve(anel[(k + 1) % LADOS], c, i, 0)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3))
  geo.setAttribute('aPlate', new THREE.BufferAttribute(plates, 1))
  geo.setAttribute('aEdge', new THREE.BufferAttribute(edges, 1))
  return geo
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
