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
    raio: 0.6,            // 120 mm
    furo: 0.075,          // 15 mm
    espessura: 0.020,     // 2 mm (o real é 1,2: de lado, a parede sumia; acima disso vira bolacha de chope)
    quina: 0.005,         // raio do arredondado da borda de fora
    centroX: 0.04,
    empilhar: { centro: 0.163, largura: 0.008, altura: 0.0015 },
    metal: { dentro: 0.172, fora: 0.588 },
    trilhas: { dentro: 0.23, fora: 0.582 },
    rotulo: { dentro: 0.185, fora: 0.57, espessura: 0.0025, bisel: 0.0006 },
    miolo: 0.172,
  },

  hub: {
    raio: 0.2,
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

  // o miolo da bandeja: a moldura interna com entalhes que segura o
  // encarte e dá ao estojo aquelas linhas paralelas todas
  interno: {
    recuo: 0.062,         // da borda de fora até a moldura interna
    largura: 0.022,       // espessura da moldura interna
    altura: 0.03,
    entalheTopo: 0.24,    // vão no meio de cima e de baixo (o dedo entra ali)
    entalheLado: 0.18,    // vão no meio da direita
    trava: { largura: 0.07, altura: 0.25, x: 0.035 },  // trava retangular da lombada
    abasDisco: 4,         // abas que encostam na borda do disco
  },
  bisel: 0.006,           // raio das quinas extrudadas: é ele que pega a luz

  aberturaGraus: 105,
}

/** Alturas em Z derivadas das medidas: quem fica na frente de quem. */
export function camadas(D = CASE_DIMENSIONS) {
  const fundo = -D.espessura / 2
  const baseFrente = fundo + D.base
  const tampaFundo = D.espessura / 2 - D.tampa
  // meio milímetro de folga sobre o hub: o disco apoia, não afunda nele
  const discoFundo = baseFrente + D.hub.altura + 0.0005
  return {
    fundo,
    baseFrente,
    encarte: baseFrente + 0.0015,
    hubFundo: baseFrente,
    discoFundo,
    discoFrente: discoFundo + D.disco.espessura,
    rotuloFrente: discoFundo + D.disco.espessura + D.disco.rotulo.espessura,
    paredeAltura: tampaFundo - baseFrente,
    tampaFundo,
    tampaFrente: D.espessura / 2,
    dobradicaZ: D.espessura / 2 - D.tampa / 2,
  }
}
