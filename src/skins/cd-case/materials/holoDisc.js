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
 * a cor depende do ângulo entre a vista e a tangente da trilha naquele
 * ponto, mais um termo do raio:
 *
 *   hue = fract(dot(viewDir, tangenteRadial) * k + raio * k2)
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
    envMapIntensity: 1.35,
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
  float d = dot(olhar, normalize(vTrilha));
  float hue = fract(d * 2.3 + vRaioDisco * 3.1);
  vec3 arco = espectro(hue);

  // só na área de dados, e mais forte onde a trilha corre de lado para a vista
  float dados = smoothstep(uMiolo, uMiolo + 0.012, vRaioDisco) * (1.0 - smoothstep(uRaio - 0.008, uRaio, vRaioDisco));
  float forca = pow(1.0 - abs(d), 3.0);
  outgoingLight += arco * uHolo * dados * (0.18 + 0.82 * forca);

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
