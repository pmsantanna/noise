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

/**
 * O plástico do estojo (acrílico/policarbonato).
 *
 * Média e Alta: `transmission` de verdade, com os valores da spec. A
 * transmissão nativa do three é usada no lugar do MeshTransmissionMaterial
 * do drei porque ela preserva o alfa do que está atrás: numa janela
 * transparente o "atrás" do estojo é a área de trabalho, e o material do
 * drei força alfa 1 e pinta esse vazio de preto.
 *
 * `thickness` está nas unidades da cena (1 = 100 mm). O 0,6 da spec
 * pressupõe outra escala: aqui ele viraria 60 mm de acrílico, e a refração
 * em espaço de tela deslocaria o disco para fora do lugar — um disco
 * fantasma ao lado do real. 0,02–0,03 é a parede de verdade (2–3 mm).
 *
 * Baixa: nada de passe de transmissão — opacidade 0,25 e o reflexo do
 * ambiente. Bem mais barato, e de longe quase igual.
 */
export function criarPlastico({ qualidade, riscos, espessura = 0.03, opaco = false }) {
  const comum = {
    roughness: 0.05,
    ior: 1.49,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    specularIntensity: 1,
    envMapIntensity: 1.2,
    color: new THREE.Color(opaco ? '#e7ecf6' : '#ffffff'),
  }
  if (riscos) {
    comum.clearcoatNormalMap = riscos
    comum.clearcoatNormalScale = new THREE.Vector2(0.18, 0.18)
  }

  if (qualidade === 'low') {
    return new THREE.MeshPhysicalMaterial({
      ...comum,
      transparent: true,
      opacity: opaco ? 0.55 : 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  }

  const m = new THREE.MeshPhysicalMaterial({
    ...comum,
    transmission: opaco ? 0.55 : 1,
    thickness: espessura,
    attenuationColor: new THREE.Color('#eef3ff'),
    attenuationDistance: 4,
    roughness: opaco ? 0.22 : comum.roughness,
  })

  /* De frente, acrílico reflete uns 4% — numa janela transparente, um
   * estojo quase invisível. Duas correções de leitura, não de física:
   * - borda de Fresnel: onde a superfície foge da vista (as quinas, as
   *   paredes de lado) ela acende, que é como um estojo de CD se desenha
   *   contra qualquer fundo;
   * - um piso de alfa, para o corpo escurecer um tico o que está atrás e
   *   ler como plástico, não como vidro perfeito. */
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
{
  float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 4.0);
  outgoingLight += vec3(0.85, 0.9, 1.0) * rim * 0.55;
  diffuseColor.a = max(diffuseColor.a, 0.07 + rim * 0.35);
}
#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => `noise-plastic-${opaco ? 'o' : 't'}`
  return m
}
