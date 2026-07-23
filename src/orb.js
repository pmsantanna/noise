import * as THREE from '../node_modules/three/build/three.module.js';

/* ============================================================
 *  Orbe de ruído reativo a áudio
 *  - Deslocamento por simplex noise calculado no vertex shader
 *    (GPU) → milhares de vértices sem custo de CPU por frame.
 *  - Espectro de frequências enviado como textura 1D e amostrado
 *    por vértice: cada faixa do orbe responde à sua banda real.
 * ============================================================ */

const NUM_BANDS = 64;        // resolução do espectro enviado ao shader
const DETAIL = 80;           // subdivisões do icosaedro (~128k triângulos, GPU)
const FMIN = 32;             // Hz — limite inferior do mapeamento log
const FMAX = 14000;          // Hz — limite superior

// ---------- cena ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 0); // fundo do canvas 100% transparente

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 0, 3.4);
camera.lookAt(0, 0, 0); // orbe na origem → centro exato da janela

// ---------- espectro como textura 1D ----------
const spectrumData = new Float32Array(NUM_BANDS);
const spectrumTex = new THREE.DataTexture(
  spectrumData, NUM_BANDS, 1, THREE.RedFormat, THREE.FloatType
);
spectrumTex.minFilter = THREE.LinearFilter;
spectrumTex.magFilter = THREE.LinearFilter;
spectrumTex.needsUpdate = true;

// ---------- shaders ----------
const NOISE_GLSL = /* glsl */ `
// Simplex noise 3D — Ashima Arts (MIT)
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))
        +i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
`;

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uTreble;
uniform sampler2D uSpectrum;
varying vec3 vPos;
varying float vDisp;

${NOISE_GLSL}

void main() {
  vec3 n = normalize(position);

  // coordenada de amostragem do espectro: ângulo polar (0 = topo, 1 = base),
  // levemente distorcida por ruído para as bandas se espalharem organicamente
  float lat = acos(clamp(n.y, -1.0, 1.0)) / 3.14159265;
  float warp = 0.12 * snoise(n * 2.0 + uTime * 0.15);
  float band = texture2D(uSpectrum, vec2(clamp(lat + warp, 0.0, 1.0), 0.5)).r;

  // três oitavas de ruído — grave move formas largas, agudo o detalhe fino
  float slow = snoise(n * 1.6 + vec3(0.0, uTime * 0.22, 0.0));
  float mid  = snoise(n * 4.5 + vec3(uTime * 0.45));
  float fine = snoise(n * 9.0 - vec3(uTime * 0.8));

  float disp =
      0.05 * slow                 // respiração base (sempre viva)
    + uBass   * 0.28 * slow
    + uMid    * 0.14 * mid
    + uTreble * 0.07 * fine
    + band    * 0.18 * (0.6 * mid + 0.4 * fine); // resposta local à banda real

  vec3 p = n * (1.0 + disp);
  vPos = p;
  vDisp = disp;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uLevel;
varying vec3 vPos;
varying float vDisp;

void main() {
  // gradiente da referência: ciano no topo-esquerda → violeta na base-direita
  float t = clamp(0.5 + 0.42 * (vPos.x - vPos.y), 0.0, 1.0);
  vec3 cyan   = vec3(0.30, 0.78, 0.95);
  vec3 violet = vec3(0.62, 0.35, 0.92);
  vec3 color  = mix(cyan, violet, t);

  // picos e nível geral clareiam o wireframe
  color += vDisp * 0.35 + uLevel * 0.15;

  gl_FragColor = vec4(color, 0.62);
}
`;

const uniforms = {
  uTime: { value: 0 },
  uBass: { value: 0 },
  uMid: { value: 0 },
  uTreble: { value: 0 },
  uLevel: { value: 0 },
  uSpectrum: { value: spectrumTex },
};

const orb = new THREE.Mesh(
  new THREE.IcosahedronGeometry(1, DETAIL),
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    wireframe: true,
    transparent: true,
    depthWrite: false,
  })
);
scene.add(orb);

// ---------- áudio ----------
let analyser = null;
let freqBytes = null;
let binHz = 0;
let demoMode = true;

async function initAudio() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.75;
    src.connect(analyser);
    freqBytes = new Uint8Array(analyser.frequencyBinCount);
    binHz = ctx.sampleRate / analyser.fftSize;
    demoMode = false;
    document.getElementById('micState').classList.add('live');
  } catch {
    demoMode = true; // sem microfone → animação demo
  }
}
initAudio();

// médias suavizadas das três regiões do espectro
const smooth = { bass: 0, mid: 0, treble: 0, level: 0 };
const lerp = (a, b, k) => a + (b - a) * k;

function bandAverage(loHz, hiHz) {
  const lo = Math.max(1, Math.floor(loHz / binHz));
  const hi = Math.min(freqBytes.length - 1, Math.ceil(hiHz / binHz));
  let sum = 0;
  for (let i = lo; i <= hi; i++) sum += freqBytes[i];
  return sum / ((hi - lo + 1) * 255);
}

function updateSpectrum(time) {
  if (!demoMode && analyser) {
    analyser.getByteFrequencyData(freqBytes);

    // 64 bandas em escala logarítmica (percepção musical correta)
    for (let b = 0; b < NUM_BANDS; b++) {
      const f0 = FMIN * Math.pow(FMAX / FMIN, b / NUM_BANDS);
      const f1 = FMIN * Math.pow(FMAX / FMIN, (b + 1) / NUM_BANDS);
      const raw = bandAverage(f0, f1);
      // compensação de inclinação: agudos têm menos energia natural
      const tilt = 1.0 + 1.6 * (b / NUM_BANDS);
      spectrumData[b] = lerp(spectrumData[b], Math.min(1, raw * tilt), 0.35);
    }

    smooth.bass   = lerp(smooth.bass,   bandAverage(32, 250),    0.25);
    smooth.mid    = lerp(smooth.mid,    bandAverage(250, 2000),  0.25);
    smooth.treble = lerp(smooth.treble, bandAverage(2000, 12000), 0.25);
    smooth.level  = lerp(smooth.level, (smooth.bass + smooth.mid + smooth.treble) / 3, 0.2);
  } else {
    // modo demo: espectro sintético em movimento
    for (let b = 0; b < NUM_BANDS; b++) {
      const x = b / NUM_BANDS;
      const v =
        0.35 * Math.max(0, Math.sin(time * 1.7 + x * 9.0)) * (1 - x) +
        0.25 * Math.max(0, Math.sin(time * 2.9 + x * 17.0)) * x +
        0.10 * Math.abs(Math.sin(time * 0.8 + x * 4.0));
      spectrumData[b] = lerp(spectrumData[b], v, 0.3);
    }
    smooth.bass   = lerp(smooth.bass,   0.30 + 0.25 * Math.max(0, Math.sin(time * 1.9)), 0.15);
    smooth.mid    = lerp(smooth.mid,    0.20 + 0.15 * Math.max(0, Math.sin(time * 3.1 + 1.3)), 0.15);
    smooth.treble = lerp(smooth.treble, 0.12 + 0.10 * Math.max(0, Math.sin(time * 4.7 + 2.1)), 0.15);
    smooth.level  = (smooth.bass + smooth.mid + smooth.treble) / 3;
  }
  spectrumTex.needsUpdate = true;
}

// ---------- redimensionamento (mantém o orbe no centro) ----------
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // ajusta a distância para o orbe caber sempre, em qualquer proporção
  camera.position.z = 3.4 / Math.min(1, camera.aspect);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- loop ----------
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  updateSpectrum(t);

  uniforms.uTime.value = t;
  uniforms.uBass.value = smooth.bass;
  uniforms.uMid.value = smooth.mid;
  uniforms.uTreble.value = smooth.treble;
  uniforms.uLevel.value = smooth.level;

  orb.rotation.y = t * 0.12;
  orb.rotation.x = Math.sin(t * 0.07) * 0.15;

  renderer.render(scene, camera);
}
animate();

// ---------- HUD: regulador de opacidade do fundo + janelas ----------
const hud = {
  slider: document.getElementById('bgAlpha'),
  value: document.getElementById('bgAlphaVal'),
  btnQuit: document.getElementById('btnQuit'),
  btnMin: document.getElementById('btnMin'),
};

hud.slider.addEventListener('input', () => {
  const pct = Number(hud.slider.value);
  document.documentElement.style.setProperty('--bg-alpha', String(pct / 100));
  hud.value.textContent = `${pct}%`;
});

hud.btnQuit.addEventListener('click', () => window.app?.quit());
hud.btnMin.addEventListener('click', () => window.app?.minimize());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.app?.quit();
});

// painel aparece ao mover o mouse e some após 2.5s parado
let hudTimer = null;
window.addEventListener('mousemove', () => {
  document.body.classList.add('hud-visible');
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => document.body.classList.remove('hud-visible'), 2500);
});
