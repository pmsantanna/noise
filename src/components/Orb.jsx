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
uniform float     uReact;   // quanto a faixa empurra a célula para fora
uniform float     uBreath;  // deformação de fundo, para não morrer no silêncio
uniform float     uBlend;   // largura da zona de costura entre células

attribute float aCellA;
attribute float aCellB;
attribute float aDepth;

varying float vFacing;
varying float vDepth;
varying float vAmp;
varying vec2  vNdc;

${SNOISE}

float bandAt(float i) {
  return texture2D(uBands, vec2((i + 0.5) / uCells, 0.5)).r;
}

void main() {
  float ampA = bandAt(aCellA);
  float ampB = bandAt(aCellB);

  // fundo da célula usa só a própria faixa; perto da fronteira, mistura com
  // a vizinha. É isso que mantém a malha inteira quando duas faixas
  // adjacentes têm energias muito diferentes.
  float w   = smoothstep(0.0, uBlend, aDepth);
  float amp = mix(mix(ampA, ampB, 0.5), ampA, w);

  // três oitavas de ruído em movimento: ondulação larga, dobras médias e um
  // tremor fino — mantém a superfície fluida mesmo no silêncio
  float n1 = snoise(position * 1.05 + vec3(0.0, uTime * 0.22, uTime * 0.10));
  float n2 = snoise(position * 2.30 + vec3(uTime * 0.16, 0.0, -uTime * 0.24));
  float n3 = snoise(position * 4.80 + vec3(-uTime * 0.30, uTime * 0.12, 0.0));
  float breath = n1 * 0.60 + n2 * 0.28 + n3 * 0.12;

  vec3 pos = position + normal * (breath * uBreath + amp * uReact);

  vDepth = aDepth;
  vAmp   = amp;

  // Facing calculado aqui, não com gl_FrontFacing no fragment.
  //
  // Com wireframe o Three desenha gl.LINES, e em GLES o culling só vale para
  // triângulos: as arestas do hemisfério de trás são rasterizadas de todo
  // jeito, e gl_FrontFacing é sempre true fora de triângulos. Era por isso
  // que a malha de trás vinha com brilho cheio por cima da da frente,
  // dobrando cada aresta. Com o produto escalar entre a direção da câmera e
  // a normal, o lado oposto fica identificável em qualquer primitiva.
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vFacing = dot(normalize(-mv.xyz), normalize(normalMatrix * normal));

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
uniform float uSeam;    // espessura do brilho na fronteira

varying float vFacing;
varying float vDepth;
varying float vAmp;
varying vec2  vNdc;

void main() {
  // abs() porque o silhueta é onde a normal fica perpendicular à visão,
  // dos dois lados do orbe
  float fres = pow(1.0 - abs(vFacing), uPower);

  // 1 na fronteira da célula, 0 no miolo
  float seam = 1.0 - smoothstep(0.0, uSeam, vDepth);

  // gradiente diagonal fixo na tela: ciano no alto à esquerda, violeta
  // embaixo à direita — não gira junto com o orbe, como na referência
  float g = clamp(0.5 + vNdc.y * 0.52 - vNdc.x * 0.18, 0.0, 1.0);
  vec3 tint = mix(uDeep, uBright, g);

  float glow = 0.34 + fres * 0.66 + vAmp * 1.1 + seam * 0.12;

  // a malha de trás aparece mais tênue, dando profundidade ao volume.
  // a transição é suave na silhueta, senão a borda do orbe ganha um degrau
  float front = smoothstep(-0.12, 0.12, vFacing);
  float alpha = uAlpha * mix(uBack, 1.0, front);

  gl_FragColor = vec4(tint * glow, clamp(glow, 0.0, 1.0) * alpha);
}
`

export default function Orb({ sample, bands, className }) {
  const mountRef = useRef(null)

  useEffect(() => {
    const mount = mountRef.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(0, 0, 5.4)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0x000000, 0)
    mount.appendChild(renderer.domElement)

    // --- geometria e células ---
    // detail é subdivisão linear: 20·(detail+1)² triângulos. 60 dá ~74k —
    // a malha densa e fina da referência
    const geo = new THREE.IcosahedronGeometry(1.55, 60)
    const seeds = fibonacciSeeds(bands.count)
    assignCells(geo, seeds)

    const { tex, data } = createBandTexture(bands.count)

    const shellU = {
      uTime:   { value: 0 },
      uBands:  { value: tex },
      uCells:  { value: bands.count },
      uReact:  { value: 0.34 },
      uBreath: { value: reduced ? 0.06 : 0.22 },
      uBlend:  { value: 0.40 },
      uSeam:   { value: 0.14 },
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
    const shell = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: VERT,
      fragmentShader: FRAG,
      wireframe: true,
      transparent: true,
      depthWrite: false,
    }))

    const group = new THREE.Group()
    group.add(shell)
    scene.add(group)

    const resize = () => {
      const w = mount.clientWidth || 1
      const h = mount.clientHeight || 1
      // atualiza também o CSS do canvas — sem isso, em telas com
      // devicePixelRatio > 1 o canvas estoura o contêiner e o orbe
      // aparece deslocado para a direita
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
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
      shell.material.dispose()
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
