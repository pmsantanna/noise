import * as THREE from 'three'
import { mulberry32 } from '../stickers/layout'

/**
 * Riscos de plástico usado, como normal map desenhado em canvas.
 *
 * Linhas finas e aleatórias com semente fixa — o mesmo estojo em toda
 * execução. Cada risco é um par de traços um pouco acima e um pouco
 * abaixo do azul neutro do normal map (128, 128, 255), o que vira um sulco
 * que pega a luz só de alguns ângulos. Intensidade baixa: é para se sentir,
 * não para se ver.
 */
export function texturaRiscos(seed = 1997, tamanho = 512) {
  const c = document.createElement('canvas')
  c.width = c.height = tamanho
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'rgb(128,128,255)'
  ctx.fillRect(0, 0, tamanho, tamanho)

  const rnd = mulberry32(seed)
  for (let i = 0; i < 140; i++) {
    const x = rnd() * tamanho
    const y = rnd() * tamanho
    const a = rnd() * Math.PI
    const len = 20 + rnd() * 160
    const dx = Math.cos(a) * len
    const dy = Math.sin(a) * len
    const nx = -Math.sin(a)
    const ny = Math.cos(a)
    const forca = 6 + rnd() * 18
    ctx.lineWidth = 0.6 + rnd() * 0.8
    ctx.strokeStyle = `rgba(${128 + nx * forca}, ${128 + ny * forca}, 255, 0.85)`
    ctx.beginPath()
    ctx.moveTo(x + nx * 0.6, y + ny * 0.6)
    ctx.lineTo(x + dx + nx * 0.6, y + dy + ny * 0.6)
    ctx.stroke()
    ctx.strokeStyle = `rgba(${128 - nx * forca}, ${128 - ny * forca}, 255, 0.85)`
    ctx.beginPath()
    ctx.moveTo(x - nx * 0.6, y - ny * 0.6)
    ctx.lineTo(x + dx - nx * 0.6, y + dy - ny * 0.6)
    ctx.stroke()
  }

  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1.5, 1.5)
  return t
}

/* A leitura do plástico, de dentro para fora de cada aresta:
 * - corpo quase invisível (piso de alfa baixo): o que está atrás passa;
 * - onde a superfície começa a fugir da vista, uma faixa cinza — o
 *   escurecimento que a espessura do acrílico dá nas quinas;
 * - na borda mesmo, branco: o Fresnel que desenha cada degrau.
 * Mais o reflexo das faixas de luz do ambiente, que já vem do material.
 * É estilização para ler bem sobre qualquer fundo — inclusive a área de
 * trabalho, onde o acrílico de verdade (4% de reflexo de frente) sumiria. */
const LEITURA = /* glsl */ `
{
  float nv = abs(dot(normal, normalize(vViewPosition)));
  float rim = 1.0 - nv;
  // linha escura fina antes da borda, branco na borda
  float faixa = smoothstep(0.55 - uLimiar, 0.75 - uLimiar, rim) * (1.0 - smoothstep(0.82 - uLimiar, 0.93 - uLimiar * 0.5, rim));
  float borda = smoothstep(0.88, 0.99, rim);
  float brilho = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
  outgoingLight = mix(outgoingLight, vec3(0.16, 0.18, 0.22), faixa * uCinza);
  outgoingLight += vec3(0.95, 0.97, 1.0) * borda * uBranco;
  // reflexo forte do ambiente (as faixas de luz) aparece; reflexo fraco some
  float reflexo = smoothstep(0.5, 1.0, brilho);
  diffuseColor.a = clamp(uPiso + faixa * 0.7 * uCinza + borda * 0.9 + reflexo * 0.55, 0.0, 1.0);
}
`

function comLeitura(m, chave, { piso, cinza = 1, branco = 1, limiar = 0 }) {
  const uniforms = { uPiso: { value: piso }, uCinza: { value: cinza }, uBranco: { value: branco }, uLimiar: { value: limiar } }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uPiso;
uniform float uCinza;
uniform float uBranco;
uniform float uLimiar;`)
      .replace('#include <opaque_fragment>', `${LEITURA}
#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => `noise-plastic-${chave}`
  return m
}

/**
 * O plástico do estojo (acrílico/policarbonato).
 *
 * Dois modos:
 *
 * `vidro` — bandeja, hub, miolo do disco, dobradiça. Transparente e sem
 * escrita de profundidade, então as camadas aparecem umas através das
 * outras: a moldura interna através da tampa, o hub através do furo do
 * disco. É o que dá o emaranhado de linhas claras de um estojo de verdade.
 *
 * `limiar` antecipa a linha cinza para superfícies menos inclinadas: o hub,
 * visto de frente, só mostra os anéis concêntricos assim.
 *
 * `fosco` — o fundo da bandeja: o mesmo vidro com um véu claro por cima,
 * o plástico visto de frente com a luz atravessando.
 *
 * `tampa` — Média e Alta: `transmission` de verdade, para o disco aparecer
 * refratado através dela. A transmissão nativa do three é usada no lugar do
 * MeshTransmissionMaterial do drei porque preserva o alfa do que está
 * atrás (o drei força alfa 1 e pinta de preto a área de trabalho por trás
 * do estojo). Sem escrita de profundidade também: sem isso, tudo que é
 * transparente atrás dela sumiria no teste de profundidade. Na Baixa, a
 * tampa vira `vidro` e o passe de transmissão some.
 *
 * `thickness` está nas unidades da cena (1 = 100 mm). O 0,6 da spec viraria
 * 60 mm de acrílico e a refração em espaço de tela desenharia um disco
 * fantasma ao lado do real; 0,02 é a parede de verdade.
 */
export function criarPlastico({ qualidade, riscos, modo = 'vidro', piso = 0.05, cor = '#f4f7ff', limiar = 0 }) {
  const comum = {
    color: new THREE.Color(cor),
    roughness: 0.06,
    metalness: 0,
    ior: 1.49,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    specularIntensity: 1,
    envMapIntensity: 1.5,
    depthWrite: false,
  }
  if (riscos) {
    comum.clearcoatNormalMap = riscos
    comum.clearcoatNormalScale = new THREE.Vector2(0.18, 0.18)
  }

  if (modo === 'tampa' && qualidade !== 'low') {
    const m = new THREE.MeshPhysicalMaterial({
      ...comum,
      transmission: 1,
      thickness: 0.02,
      attenuationColor: new THREE.Color('#eef3ff'),
      attenuationDistance: 4,
    })
    return comLeitura(m, 'tampa', { piso: 0.04 })
  }

  const fosco = modo === 'fosco'
  const m = new THREE.MeshPhysicalMaterial({
    ...comum,
    transparent: true,
    opacity: 0.001,   // o alfa real sai do shader (LEITURA)
    side: fosco ? THREE.FrontSide : THREE.DoubleSide,
    roughness: fosco ? 0.35 : comum.roughness,
    emissive: new THREE.Color(fosco ? '#e9eef7' : '#000000'),
    emissiveIntensity: fosco ? 0.45 : 0,
  })
  return comLeitura(m, `${modo}-${piso}-${limiar}`, { piso, limiar })
}
