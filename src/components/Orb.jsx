import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { fibonacciSeeds, assignCells, plateGeometry, createBandTexture } from './voronoi'
import { paletteAt } from '../themes'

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
uniform float     uBreath;  // ruído de fundo, para o desenho não se repetir
uniform float     uLive;    // 0 no silêncio, 1 tocando — porta do ruído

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

void main() {
  float radius = length(position);
  vec3  n = position / radius;

  // média ponderada das seis faixas mais próximas: campo contínuo, sem
  // fronteira de célula para virar vinco na superfície
  float amp = dot(aWeights,  vec4(bandAt(aCells.x),  bandAt(aCells.y),
                                  bandAt(aCells.z),  bandAt(aCells.w)))
            + dot(aWeightsB, vec4(bandAt(aCellsB.x), bandAt(aCellsB.y),
                                  bandAt(aCellsB.z), bandAt(aCellsB.w)));

  /* Ruído de fundo, mas só enquanto há som.
   *
   * Ele existe para o desenho não se repetir: sem isso, duas passagens da
   * mesma faixa dão exatamente a mesma forma. Deixá-lo ligado o tempo todo
   * é o que fazia o orbe ondular sozinho no silêncio, quando ele deveria
   * ser só uma esfera. uLive vem do pico das faixas, então é zero sem
   * áudio e a superfície fecha numa esfera limpa.
   *
   * As oitavas altas são o que enruga: entram mais graves e com menos peso
   * do que as largas, senão a superfície ganha textura de casca.
   */
  float n1 = snoise(position * 0.90 + vec3(0.0, uTime * 0.22, uTime * 0.10));
  float n2 = snoise(position * 1.75 + vec3(uTime * 0.16, 0.0, -uTime * 0.24));
  float n3 = snoise(position * 3.10 + vec3(-uTime * 0.30, uTime * 0.12, 0.0));
  float breath = (n1 * 0.78 + n2 * 0.18 + n3 * 0.04) * uLive;

  // o termo cúbico só sai do chão quando a faixa está mesmo forte: o
  // repouso fica mais liso e o pico sobe bem mais alto que antes
  float push = amp * uReact + amp * amp * amp * uPeak;

  vec3 pos = n * (radius + breath * uBreath + push);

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
  vFacing = dot(normalize(-mv.xyz), normalize(normalMatrix * n));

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

/* ---------------------------------------------------------------------
 * Pele Hexcore: a casca se parte em placas que flutuam e giram, com o
 * núcleo aceso vazando pelas fendas.
 *
 * As células saem hexagonais de graça. Distribuir N pontos numa esfera por
 * espiral de Fibonacci e tomar as células de Voronoi dá quase só hexágonos
 * — com exatamente doze pentágonos, que a topologia da esfera exige, do
 * mesmo jeito que numa bola de futebol.
 *
 * Rigidez é o ponto delicado. Uma placa só lê como pedra se todos os seus
 * vértices sofrerem a mesma transformação, então tudo aqui — o quanto sobe,
 * o quanto gira, para onde encolhe — depende só do centro da célula, nunca
 * da posição do vértice.
 * ------------------------------------------------------------------- */

const HEX_VERT = `
uniform float     uTime;
uniform sampler2D uBands;
uniform float     uCells;
uniform float     uGap;    // o quanto cada placa encolhe: abre as fendas
uniform float     uLift;   // o quanto a faixa afasta a placa do centro
uniform float     uSpin;   // giro da placa em torno do próprio eixo
uniform float     uLive;

attribute float aPlate;
attribute vec3  aCenter;
attribute float aEdge;

varying float vEdge;
varying float vAmp;
varying vec3  vNrm;
varying vec3  vView;

${SNOISE}

float bandAt(float i) {
  return texture2D(uBands, vec2((i + 0.5) / uCells, 0.5)).r;
}

// Rodrigues: gira v em torno de um eixo unitário
vec3 girar(vec3 v, vec3 eixo, float a) {
  float s = sin(a), c = cos(a);
  return v * c + cross(eixo, v) * s + eixo * dot(eixo, v) * (1.0 - c);
}

void main() {
  float radius = length(position);
  vec3  n = position / radius;
  vec3  c = normalize(aCenter);

  float amp = bandAt(aPlate);

  // encolher na direção do centro da própria célula é o que abre a fenda.
  // fechada no silêncio, aberta no som — o orbe volta a ser uma casca
  // inteira quando não há nada tocando
  float fenda = uGap * (0.35 + 0.65 * uLive);
  vec3 p = normalize(mix(n, c, fenda));

  // giro próprio, com ritmo diferente por placa e sentido alternado
  float semente = snoise(c * 7.0);
  p = girar(p, c, uTime * uSpin * sign(semente) * (0.5 + abs(semente)));

  // sobe com a faixa e respira devagar; ambos constantes na placa, senão
  // ela deixaria de ser rígida
  float sobe = uLift * amp + 0.030 * snoise(c * 1.7 + uTime * 0.18) * uLive;

  vec3 pos = p * (radius + sobe);

  vEdge = aEdge;
  vAmp  = amp;
  vNrm  = normalize(normalMatrix * p);

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`

const HEX_FRAG = `
uniform vec3  uDeep;
uniform vec3  uBright;
uniform float uLive;

varying float vEdge;
varying float vAmp;
varying vec3  vNrm;
varying vec3  vView;

void main() {
  vec3  nrm = normalize(vNrm);
  float fres = pow(1.0 - abs(dot(normalize(vView), nrm)), 3.0);

  /* 1 na aresta da placa, 0 no miolo.
   *
   * A faixa é estreita de propósito. aEdge vem normalizado pelo máximo
   * global, e o máximo mora no centro da maior célula, então o valor
   * típico da superfície é baixo — com uma faixa larga o smoothstep
   * engole a placa inteira e tudo vira brasa em vez de uma runa na borda.
   */
  float runa = 1.0 - smoothstep(0.0, 0.11, vEdge);

  // a pedra é quase preta; o que se vê dela é o relevo
  float luz = max(0.0, dot(nrm, normalize(vec3(0.45, 0.75, 0.55))));
  vec3 pedra = vec3(0.052, 0.045, 0.058) * (0.40 + luz * 1.15);

  // a runa é quente e fica na junta; o miolo recebe só um leito frio, que
  // acende quando a faixa daquela placa toca
  vec3 runas = uBright * runa * (0.42 + uLive * 0.40 + vAmp * 0.85);
  vec3 leito = uDeep * (1.0 - runa) * (0.06 + vAmp * 0.55);
  vec3 borda = uBright * fres * 0.22;

  gl_FragColor = vec4(pedra + runas + leito + borda, 1.0);
}
`

/* Núcleo: a luz que aparece pelas fendas. Aditivo e sem escrever
 * profundidade, então as placas o escondem e as frestas o revelam. */
const CORE_VERT = `
varying vec3 vNrm;
varying vec3 vView;
void main() {
  vNrm = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`

const CORE_FRAG = `
uniform vec3  uBright;
uniform vec3  uDeep;
uniform float uPulse;
varying vec3 vNrm;
varying vec3 vView;
void main() {
  float face = abs(dot(normalize(vView), normalize(vNrm)));
  // mais aceso de frente: lê como uma bola de luz, não como uma casca
  float i = pow(face, 1.6) * (0.30 + uPulse * 0.85);
  gl_FragColor = vec4(mix(uDeep, uBright, face) * i, 1.0);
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

export default function Orb({ sample, bands, theme, skin, className }) {
  const mountRef = useRef(null)

  // tema e pele vão por ref, não por dependência do efeito: entrar na lista
  // faria a cena inteira ser derrubada e a geometria remalhada a cada
  // troca de cor
  const themeRef = useRef(theme)
  useEffect(() => { themeRef.current = theme }, [theme])

  const skinRef = useRef(skin)
  const applySkinRef = useRef(null)
  useEffect(() => {
    skinRef.current = skin
    if (applySkinRef.current) applySkinRef.current()
  }, [skin])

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
      uLive:   { value: 0 },
      uDeep:   { value: new THREE.Color() },  // ponta de baixo, dos graves
      uBright: { value: new THREE.Color() },  // ponta de cima, dos agudos
      // uAlpha subiu de 0.62: a malha de trás não soma mais brilho por cima
      // da da frente, então o orbe inteiro ficaria mais apagado sem isso
      uAlpha:  { value: 0.82 },
      uBack:   { value: 0.18 },
      uPower:  { value: 2.6 },

      // pele Hexcore
      uGap:    { value: reduced ? 0.06 : 0.115 },
      uLift:   { value: reduced ? 0.12 : 0.26 },
      uSpin:   { value: reduced ? 0.00 : 0.10 },
      uPulse:  { value: 0 },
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

    // placas opacas: escrevem profundidade, então elas próprias escondem o
    // que está atrás e o núcleo só aparece pelas frestas
    const hexMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: HEX_VERT,
      fragmentShader: HEX_FRAG,
      side: THREE.DoubleSide,   // as placas têm espessura zero: sem isso, sumem de costas
      depthWrite: true,
      depthTest: true,
    })

    const coreMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    })

    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55 * 0.86, 4), coreMat)
    core.renderOrder = 2

    // uma malha só, independente da subdivisão do orbe de arame
    const plates = new THREE.Mesh(plateGeometry(seeds, 1.55), hexMat)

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
      applySkin()
    }

    // as duas peles dividem geometria e uniformes; trocar é só ligar e
    // desligar objetos, sem reconstruir nada
    const applySkin = () => {
      const hex = skinRef.current === 'hexcore'
      if (shell) shell.visible = !hex
      if (depthPass) depthPass.visible = !hex
      plates.visible = hex
      core.visible = hex
    }

    applySkinRef.current = applySkin
    buildGeometry(detailFor(mount.clientWidth || 320, dpr))
    group.add(plates, core)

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
    let live = 0

    const tick = () => {
      const t = clock.getElapsedTime()
      const m = sample()

      // envia as faixas para a GPU, e de quebra descobre a mais forte
      const v = bands.values
      let loudest = 0
      for (let i = 0; i < bands.count; i++) {
        data[i * 4] = Math.min(255, Math.round(v[i] * 255))
        if (v[i] > loudest) loudest = v[i]
      }
      tex.needsUpdate = true

      // A porta do ruído sai do pico das faixas, não do nível médio: as
      // faixas já vêm normalizadas em 0..1, então qualquer áudio real abre
      // a porta sem precisar de constante de calibração, e o silêncio a
      // fecha por completo. Sobe rápido para não perder o primeiro
      // compasso, desce devagar para a superfície não estalar entre notas.
      live += (loudest - live) * (loudest > live ? 0.30 : 0.05)
      shellU.uLive.value = live

      // relógio absoluto, o mesmo que o espectro usa: com o tempo desde a
      // montagem os dois divergiriam assim que um deles remontasse
      const paleta = paletteAt(themeRef.current, performance.now() / 1000)
      shellU.uDeep.value.setRGB(paleta.deep[0], paleta.deep[1], paleta.deep[2])
      shellU.uBright.value.setRGB(paleta.bright[0], paleta.bright[1], paleta.bright[2])

      shellU.uTime.value = t

      if (!reduced) {
        const push = 1 + m.level * 1.8
        group.rotation.y += 0.0020 * push
        group.rotation.x += 0.0008 * push
      }
      group.scale.setScalar(1 + m.bass * 0.05)

      // o núcleo pulsa no grave e respira devagar quando não há nada tocando
      shellU.uPulse.value = m.bass * 0.9 + 0.06 * (1 + Math.sin(t * 0.9))
      core.scale.setScalar(1 + m.bass * 0.10)

      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    tick()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      geo.dispose()
      tex.dispose()
      core.geometry.dispose()
      plates.geometry.dispose()
      shellMat.dispose()
      depthMat.dispose()
      hexMat.dispose()
      coreMat.dispose()
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
