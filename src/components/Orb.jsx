import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { fibonacciSeeds, assignCells, createBandTexture } from './voronoi'

/* Ashima simplex noise 3D — só para a respiração de fundo */
const SNOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
`

const VERT = `
uniform float     uTime;
uniform sampler2D uBands;
uniform float     uCells;
uniform float     uReact;   // quanto a faixa empurra a superfície para fora
uniform float     uPeak;    // reforço que só acorda nos picos
uniform float     uBreath;  // deformação de fundo, para não morrer no silêncio
uniform float     uFlow;    // quanto a malha escorrega pela superfície

attribute vec4 aCells;
attribute vec4 aCellsB;
attribute vec4 aWeights;
attribute vec4 aWeightsB;

varying float vFacing;
varying float vAmp;
varying vec2  vNdc;

${SNOISE}

float bandAt(float i) {
  return texture2D(uBands, vec2((i + 0.5) / uCells, 0.5)).r;
}

// função de corrente do fluxo tangencial
const float FLOW_FREQ = 2.60;

float psi(vec3 p, float t) {
  return snoise(p * FLOW_FREQ + vec3(0.0, 0.0, t));
}

void main() {
  float radius = length(position);
  vec3  n = position / radius;

  /* Deriva tangencial.
   *
   * Deslocar só ao longo da normal deixa cada vértice preso à sua posição
   * na esfera: a onda passa por baixo de um grid que não sai do lugar, e a
   * malha lê como uma rede rígida com relevo. Empurrando também de lado, o
   * próprio tecido escorre.
   *
   * O campo vem de uma função de corrente: gradiente de um ruído escalar,
   * projetado no plano tangente e girado 90° por produto vetorial com a
   * normal. Isso o deixa com divergência nula, ou seja, ele preserva área.
   *
   * Isso importa: um ruído vetorial qualquer projetado no tangente tem
   * divergência, e aí o fluxo comprime a malha num lugar e estica no outro.
   * A superfície ganha manchas densas e regiões esgarçadas em vez de
   * escorrer com a trama inteira. Girando o gradiente, o campo só circula.
   *
   * A frequência espacial é o que decide se isso lê como fluxo. Em escala
   * baixa demais regiões inteiras andam juntas, e movimento coerente local
   * é indistinguível de rotação rígida — some no giro do orbe em vez de
   * somar. O que se vê é o cisalhamento: vizinhos indo para lados
   * diferentes.
   *
   * E é deslocamento limitado, não advecção: o vértice passeia em volta da
   * origem e volta. Integrar o fluxo faria as faixas migrarem pelo orbe e o
   * grave acabaria no topo.
   */
  float ft = uTime * 0.42;
  float e = 0.06;
  float p0 = psi(n, ft);

  vec3 grad = vec3(
    psi(n + vec3(e, 0.0, 0.0), ft) - p0,
    psi(n + vec3(0.0, e, 0.0), ft) - p0,
    psi(n + vec3(0.0, 0.0, e), ft) - p0
  ) / (e * FLOW_FREQ);

  // O gradiente do simplex não é limitado: tem picos vários múltiplos acima
  // da média, e um pico local joga o vértice para longe dos vizinhos —
  // a malha rasga em tiras. Saturar deixa a magnitude no intervalo [0,1) e
  // dá sentido a uFlow: o deslocamento angular máximo, em radianos.
  vec3 curl = cross(n, grad - n * dot(grad, n));
  curl /= 1.0 + length(curl);

  vec3 dir = normalize(n + curl * uFlow);

  // média ponderada das seis faixas mais próximas: campo contínuo, sem
  // fronteira de célula para virar vinco na superfície
  float amp = dot(aWeights,  vec4(bandAt(aCells.x),  bandAt(aCells.y),
                                  bandAt(aCells.z),  bandAt(aCells.w)))
            + dot(aWeightsB, vec4(bandAt(aCellsB.x), bandAt(aCellsB.y),
                                  bandAt(aCellsB.z), bandAt(aCellsB.w)));

  // três oitavas de ruído em movimento: ondulação larga, dobras médias e um
  // tremor fino — mantém a superfície fluida mesmo no silêncio.
  // as oitavas altas são o que enruga a superfície: entram mais graves e
  // com menos peso do que as largas, senão o orbe ganha textura de casca.
  // amostradas na direção já derivada, então o relevo escorre junto
  vec3 q = dir * radius;
  float n1 = snoise(q * 0.90 + vec3(0.0, uTime * 0.22, uTime * 0.10));
  float n2 = snoise(q * 1.75 + vec3(uTime * 0.16, 0.0, -uTime * 0.24));
  float n3 = snoise(q * 3.10 + vec3(-uTime * 0.30, uTime * 0.12, 0.0));
  float breath = n1 * 0.78 + n2 * 0.18 + n3 * 0.04;

  // o termo cúbico só sai do chão quando a faixa está mesmo forte: o
  // repouso fica mais liso e o pico sobe bem mais alto que antes
  float push = amp * uReact + amp * amp * amp * uPeak;

  vec3 pos = dir * (radius + breath * uBreath + push);

  vAmp = amp;

  // Facing calculado aqui, não com gl_FrontFacing no fragment.
  //
  // Com wireframe o Three desenha gl.LINES, e em GLES o culling só vale para
  // triângulos: as arestas do hemisfério de trás são rasterizadas de todo
  // jeito, e gl_FrontFacing é sempre true fora de triângulos. Era por isso
  // que a malha de trás vinha com brilho cheio por cima da da frente,
  // dobrando cada aresta. Com o produto escalar entre a direção da câmera e
  // a normal, o lado oposto fica identificável em qualquer primitiva.
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vFacing = dot(normalize(-mv.xyz), normalize(normalMatrix * dir));

  gl_Position = projectionMatrix * mv;
  vNdc = gl_Position.xy / gl_Position.w;
}
`

const FRAG = `
uniform vec3  uDeep;
uniform vec3  uBright;
uniform float uAlpha;
uniform float uBack;    // quanto do brilho sobra na malha de trás
uniform float uPower;

varying float vFacing;
varying float vAmp;
varying vec2  vNdc;

void main() {
  // abs() porque a silhueta é onde a normal fica perpendicular à visão,
  // dos dois lados do orbe
  float fres = pow(1.0 - abs(vFacing), uPower);

  // gradiente diagonal fixo na tela: ciano no alto à esquerda, violeta
  // embaixo à direita — não gira junto com o orbe, como na referência
  float g = clamp(0.5 + vNdc.y * 0.52 - vNdc.x * 0.18, 0.0, 1.0);
  vec3 tint = mix(uDeep, uBright, g);

  float glow = 0.34 + fres * 0.66 + vAmp * 1.1;

  // a malha de trás aparece mais tênue, dando profundidade ao volume.
  // a transição é suave na silhueta, senão a borda do orbe ganha um degrau
  float front = smoothstep(-0.12, 0.12, vFacing);
  float alpha = uAlpha * mix(uBack, 1.0, front);

  gl_FragColor = vec4(tint * glow, clamp(glow, 0.0, 1.0) * alpha);
}
`

/**
 * Subdivisão em função de quantos pixels a malha realmente tem para ocupar.
 *
 * O que importa é a área do triângulo na tela, não a contagem. Uma
 * subdivisão fixa que fica boa num tamanho passa do ponto no outro: as
 * arestas ficam mais juntas que o pixel, cada uma some por transparência e
 * o conjunto lê como textura granulada em vez de malha.
 *
 * O icosaedro tem 20·(detail+1)² triângulos e o orbe cobre um círculo de
 * raio ≈0.39·largura, então manter uma área alvo por triângulo dá
 * detail+1 ∝ largura. A constante sai de ~3.7 px² por triângulo: a malha
 * continua fina como a referência, mas cada aresta ainda cai num pixel
 * seu. Na janela de 320 px a subdivisão fixa em 60 dava menos de 1 px².
 */
function detailFor(cssWidth, pixelRatio) {
  const px = cssWidth * pixelRatio
  return Math.max(10, Math.min(52, Math.round(0.0800 * px) - 1))
}

export default function Orb({ sample, bands, className }) {
  const mountRef = useRef(null)

  useEffect(() => {
    const mount = mountRef.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(0, 0, 5.4)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    const dpr = Math.min(window.devicePixelRatio, 2)
    renderer.setPixelRatio(dpr)
    renderer.setClearColor(0x000000, 0)
    mount.appendChild(renderer.domElement)

    const seeds = fibonacciSeeds(bands.count)
    const { tex, data } = createBandTexture(bands.count)

    const shellU = {
      uTime:   { value: 0 },
      uBands:  { value: tex },
      uCells:  { value: bands.count },
      uReact:  { value: reduced ? 0.12 : 0.19 },
      uPeak:   { value: reduced ? 0.08 : 0.17 },
      uBreath: { value: reduced ? 0.04 : 0.10 },
      uFlow:   { value: reduced ? 0.00 : 0.06 },
      uDeep:   { value: new THREE.Color(0x9d5cf0) },  // violeta — baixo-direita
      uBright: { value: new THREE.Color(0x84dff2) },  // ciano — alto-esquerda
      // uAlpha subiu de 0.62: a malha de trás não soma mais brilho por cima
      // da da frente, então o orbe inteiro ficaria mais apagado sem isso
      uAlpha:  { value: 0.82 },
      uBack:   { value: 0.18 },
      uPower:  { value: 2.6 },
    }

    // `side` não faz diferença aqui: em wireframe a malha vira gl.LINES e
    // linhas nunca são culled. Quem separa frente de trás é o vFacing do
    // vertex shader, ponderado por uBack.
    const shellMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: VERT,
      fragmentShader: FRAG,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    })

    /**
     * Passagem só de profundidade, a mesma malha sólida e invisível.
     *
     * Sem ela não há nada que decida qual aresta está na frente: as linhas
     * são finas e não preenchem o buffer de profundidade, então quando uma
     * saliência passa por cima de outra parte da superfície as duas
     * desenham por igual e o cruzamento vira aquele emaranhado de
     * triângulos. Preenchendo a profundidade com a superfície fechada
     * antes, o que está atrás simplesmente não passa.
     *
     * O polygonOffset empurra essa superfície um tico para longe, senão ela
     * disputa a profundidade com as próprias arestas que deveria deixar
     * passar e o wireframe pisca.
     */
    const depthMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: VERT,
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: 1.0,
      polygonOffsetUnits: 1.0,
    })

    const group = new THREE.Group()
    scene.add(group)

    let geo = null
    let shell = null
    let depthPass = null
    let detail = 0

    const buildGeometry = (next) => {
      detail = next
      if (shell) {
        group.remove(shell, depthPass)
        geo.dispose()
      }
      // detail é subdivisão linear: 20·(detail+1)² triângulos
      geo = new THREE.IcosahedronGeometry(1.55, detail)
      assignCells(geo, seeds)

      depthPass = new THREE.Mesh(geo, depthMat)
      shell = new THREE.Mesh(geo, shellMat)
      depthPass.renderOrder = 0   // profundidade antes das linhas
      shell.renderOrder = 1
      group.add(depthPass, shell)
    }

    buildGeometry(detailFor(mount.clientWidth || 320, dpr))

    const resize = () => {
      const w = mount.clientWidth || 1
      const h = mount.clientHeight || 1
      // atualiza também o CSS do canvas — sem isso, em telas com
      // devicePixelRatio > 1 o canvas estoura o contêiner e o orbe
      // aparece deslocado para a direita
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()

      // remalhar custa uns centésimos e só acontece na troca de tamanho
      const next = detailFor(w, dpr)
      if (next !== detail) buildGeometry(next)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(mount)

    const clock = new THREE.Clock()
    let raf

    const tick = () => {
      const t = clock.getElapsedTime()
      const m = sample()

      // envia as faixas para a GPU
      const v = bands.values
      for (let i = 0; i < bands.count; i++) {
        data[i * 4] = Math.min(255, Math.round(v[i] * 255))
      }
      tex.needsUpdate = true

      shellU.uTime.value = t

      if (!reduced) {
        const push = 1 + m.level * 1.8
        group.rotation.y += 0.0020 * push
        group.rotation.x += 0.0008 * push
      }
      group.scale.setScalar(1 + m.bass * 0.05)

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    tick()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      geo.dispose()
      tex.dispose()
      shellMat.dispose()
      depthMat.dispose()
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
