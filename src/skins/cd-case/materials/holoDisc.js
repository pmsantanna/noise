import * as THREE from 'three'
import { CASE_DIMENSIONS } from '../dimensions'

/* Paleta espectral suave: o arco-íris de um CD sob luz branca, sem o
 * verde berrante de um HSV puro. */
const ESPECTRO = /* glsl */ `
vec3 espectro(float t) {
  vec3 a = vec3(0.55, 0.52, 0.56);
  vec3 b = vec3(0.45, 0.45, 0.45);
  vec3 c = vec3(1.0, 1.0, 1.0);
  vec3 d = vec3(0.0, 0.33, 0.67);
  return clamp(a + b * cos(6.28318 * (c * t + d)), 0.0, 1.0);
}
float grao(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
`

/**
 * O material do disco: metal espelhado, iridescência nativa e, por cima,
 * a difração das trilhas.
 *
 * A difração é a parte que faz o CD ser um CD. As trilhas são círculos;
 * a cor depende do ângulo entre a tangente da trilha e a direção da luz
 * vista dali, mais um termo do raio (a fórmula da spec, com a bissetriz
 * luz-olho no lugar da vista pura, para o arco-íris virar faixas e o
 * resto do disco ficar com a cor da base):
 *
 *   hue = fract(dot(tangenteRadial, h) * k + raio * k2)
 *
 * Como as trilhas são simétricas em volta do centro, o arco-íris não gira
 * com o disco — fica parado em relação à luz, como num disco de verdade.
 * O que gira com ele é o grão de micro-brilho, que acende com os agudos.
 *
 * O grave estica o teto da espessura do filme fino da iridescência
 * (`iridescenceThicknessRange`), e o arco-íris "respira" com a música.
 */
export function criarMaterialDisco(variante, D = CASE_DIMENSIONS) {
  const uniforms = {
    uHolo: { value: variante.holo },
    uTreble: { value: 0 },
    uGiro: { value: 0 },
    uMiolo: { value: D.disco.miolo },
    uRaio: { value: D.disco.raio },
  }

  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(variante.cor),
    metalness: variante.metalness,
    roughness: variante.roughness,
    iridescence: variante.iridescence,
    iridescenceIOR: variante.iridescenceIOR,
    iridescenceThicknessRange: [...variante.faixa],
    clearcoat: 0.6,
    clearcoatRoughness: 0.08,
    envMapIntensity: variante.ambiente ?? 1.2,
  })

  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vTrilha;
varying float vRaioDisco;
varying vec2 vPlano;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vRaioDisco = length(position.xy);
vPlano = position.xy;
vTrilha = normalize((modelViewMatrix * vec4(-position.y, position.x, 0.0, 0.0)).xyz + 1e-6);`)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uHolo;
uniform float uTreble;
uniform float uGiro;
uniform float uMiolo;
uniform float uRaio;
varying vec3 vTrilha;
varying float vRaioDisco;
varying vec2 vPlano;
${ESPECTRO}`)
      .replace('#include <opaque_fragment>', `
{
  vec3 olhar = normalize(vViewPosition);
  vec3 trilha = normalize(vTrilha);
  float dados = smoothstep(uMiolo, uMiolo + 0.012, vRaioDisco) * (1.0 - smoothstep(uRaio - 0.008, uRaio, vRaioDisco));

  // Difração das trilhas: cada luz acende uma faixa onde a tangente da
  // trilha fica perpendicular à bissetriz luz-olho — num disco de trilhas
  // circulares, isso é um diâmetro, e a faixa fica parada enquanto o disco
  // gira por baixo. Dentro da faixa a cor corre pelo espectro com o
  // ângulo e com o raio.
  vec3 arco = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 luz = i == 0 ? normalize(vec3(-0.55, 0.75, 0.6)) : normalize(vec3(0.7, -0.45, 0.55));
    vec3 h = normalize(luz + olhar);
    float t = dot(trilha, h);
    float faixa = exp(-t * t * 80.0);
    float hue = fract(t * 2.6 + vRaioDisco * 2.2 + float(i) * 0.37);
    arco += espectro(hue) * faixa;
  }
  // um véu fraco do arco-íris no disco todo, para não ficar morto fora das faixas
  arco += espectro(fract(dot(olhar, trilha) * 1.7 + vRaioDisco * 3.0)) * 0.05;
  outgoingLight += arco * uHolo * dados;

  // micro-brilho nas trilhas: grão preso ao disco, aceso pelos agudos
  float ang = atan(vPlano.y, vPlano.x);
  float g = grao(vec2(floor(vRaioDisco * 700.0), floor(ang * 140.0)));
  float faisca = step(0.996 - uTreble * 0.012, g) * uTreble;
  outgoingLight += vec3(faisca) * dados * 1.6;
}
#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'noise-holo-disc'

  return { material: m, uniforms }
}

/** O miolo transparente do disco: policarbonato, sem dados. */
export function criarMaterialMiolo() {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f4f7fb'),
    metalness: 0,
    roughness: 0.08,
    transparent: true,
    opacity: 0.45,
    clearcoat: 1,
    envMapIntensity: 1.1,
  })
}
