/**
 * Todas as medidas do estojo num lugar só.
 *
 * Unidade: 1 = 100 mm. Um estojo de CD de verdade (jewel case) tem
 * 142 × 125 × 10 mm e o disco tem 120 mm com furo de 15 mm; é daí que vêm
 * os números. Ajustar a proporção é mexer aqui, não caçar constante pela
 * cena.
 *
 * Eixos: o estojo fica de frente para a câmera, no plano XY, com a
 * espessura em Z (+Z aponta para quem olha). A dobradiça fica na lateral
 * esquerda; a tampa é a face da frente.
 */
export const CASE_DIMENSIONS = {
  largura: 1.42,
  altura: 1.25,
  espessura: 0.104,
  raioCanto: 0.014,

  base: 0.014,            // placa do fundo da bandeja
  parede: 0.018,          // espessura das paredes laterais da bandeja
  tampa: 0.016,           // placa da tampa
  bordaTampa: 0.035,      // largura da borda em relevo da tampa
  relevo: 0.006,          // altura da borda em relevo

  disco: {
    raio: 0.6,
    furo: 0.075,
    miolo: 0.17,          // anel transparente do centro, sem dados
    espessura: 0.012,
    centroX: 0.04,        // a lombada empurra o disco um pouco para a direita
  },

  hub: {
    raio: 0.115,
    altura: 0.012,
    dentes: 12,
  },

  dobradica: {
    raio: 0.022,
    comprimento: 0.15,
    y: 0.44,              // ± a partir do centro
  },

  abas: {
    largura: 0.018,
    altura: 0.13,
    profundidade: 0.03,
    y: [-0.32, 0.32],
  },

  encarte: { largura: 1.3, altura: 1.17 },

  aberturaGraus: 105,
}

/** Alturas em Z derivadas das medidas: quem fica na frente de quem. */
export function camadas(D = CASE_DIMENSIONS) {
  const fundo = -D.espessura / 2
  const baseFrente = fundo + D.base
  const tampaFundo = D.espessura / 2 - D.tampa
  const discoFundo = baseFrente + D.hub.altura
  return {
    fundo,
    baseFrente,
    encarte: baseFrente + 0.0015,
    hubFundo: baseFrente,
    discoFundo,
    discoFrente: discoFundo + D.disco.espessura,
    paredeAltura: tampaFundo - baseFrente,
    tampaFundo,
    tampaFrente: D.espessura / 2,
    dobradicaZ: D.espessura / 2 - D.tampa / 2,
  }
}
