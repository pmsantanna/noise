import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { fibonacciSeeds, assignCells, voronoiCorners, spreadPick, spikeRig, createBandTexture } from './voronoi'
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
 * Pele Hexcore: uma casca só, furada.
 *
 * A primeira versão eram placas soltas flutuando. Errado: na referência a
 * estrutura é contínua, e é justamente por ser contínua que se enxerga a
 * face interna do outro lado através dos furos. Placas separadas não têm
 * "outro lado".
 *
 * Então nada de recortar geometria. A casca é a mesma malha fechada, e o
 * buraco é aberto no fragment: cada célula descarta os pixels em volta da
 * sua semente. O que sobra entre os furos são as traves, e elas continuam
 * ligadas porque nunca foram separadas.
 *
 * O teste do furo é feito por ângulo até o centro da célula, calculado por
 * pixel — não por um valor interpolado nos vértices. É a diferença entre
 * uma borda redonda e um polígono denteado com o número de lados que a
 * subdivisão der.
 * ------------------------------------------------------------------- */

/** Quantos espinhos. Precisa casar com o tamanho do array de uniformes. */
const SPIKES = 18

const HEX_VERT = `
#define SPIKES ${SPIKES}
uniform float     uTime;
uniform sampler2D uBands;
uniform float     uCells;
uniform float     uReact;
uniform float     uPeak;
uniform float     uBreath;
uniform float     uLive;
uniform vec3      uSpike[SPIKES];
uniform float     uSpikeAmp[SPIKES];  // estado da mola de cada ponta
uniform float     uSpikeLen;   // altura da ponta
uniform float     uSpikeW;     // meia-largura angular da ponta
uniform float     uArmLen;     // altura da puxada larga que forma o braço
uniform float     uArmW;       // meia-largura angular do braço
uniform float     uShrink;     // o quanto a casca encolhe conforme as pontas sobem
uniform float     uSpikeMean;  // média das pontas: quanto foi puxado no total

attribute vec4  aCells;
attribute vec4  aCellsB;
attribute vec4  aWeights;
attribute vec4  aWeightsB;
attribute float aPlate;
attribute vec3  aCenter;
attribute float aRoom;

varying vec3  vDir;      // direção do vértice na esfera
varying vec3  vCenter;   // direção da semente dona
varying float vBand;     // campo suave das seis faixas — sombreamento
varying float vCellBand; // faixa dura da célula — só o tamanho do furo
varying float vHoleScale;// tamanho próprio do furo desta célula
varying float vCacho;    // 1 onde a célula faz cacho de miúdos
varying float vRoom;     // até onde esta célula pode abrir sem romper
varying float vPhase;    // orientação própria dos lóbulos
varying float vSpike;    // proximidade da base de um espinho
varying vec3  vNrm;
varying vec3  vView;

${SNOISE}

float bandAt(float i) {
  return texture2D(uBands, vec2((i + 0.5) / uCells, 0.5)).r;
}

void main() {
  float radius = length(position);
  vec3  n = position / radius;

  // a casca se deforma como no arame: campo suave de seis faixas, para o
  // volume não ganhar vinco entre células vizinhas
  float amp = dot(aWeights,  vec4(bandAt(aCells.x),  bandAt(aCells.y),
                                  bandAt(aCells.z),  bandAt(aCells.w)))
            + dot(aWeightsB, vec4(bandAt(aCellsB.x), bandAt(aCellsB.y),
                                  bandAt(aCellsB.z), bandAt(aCellsB.w)));

  float n1 = snoise(position * 0.90 + vec3(0.0, uTime * 0.22, uTime * 0.10));
  float n2 = snoise(position * 1.75 + vec3(uTime * 0.16, 0.0, -uTime * 0.24));
  float breath = (n1 * 0.80 + n2 * 0.20) * uLive;

  float push = amp * uReact + amp * amp * amp * uPeak;

  /* Espinhos.
   *
   * Dois raios de influência a partir do mesmo ponto. O estreito, elevado
   * ao cubo, é o que levanta o bico: com queda cúbica a ponta fecha em
   * cúspide em vez de cúpula. O largo é uma máscara passada ao fragment
   * para encolher os furos em volta — sem ela, o furo da célula vizinha
   * comeria a lateral do espinho e ele nasceria rasgado.
   */
  /* Membrana, não esfera com pregos.
   *
   * Duas influências por ponta. A larga forma o braço: alcança quase até
   * a ponta vizinha, então a casca inteira é puxada, não só a vizinhança
   * imediata. A estreita, ao cubo, fecha o bico.
   *
   * E o volume tem de sair de algum lugar. uShrink encolhe a casca toda na
   * proporção do que as pontas estão puxando, então a superfície entre
   * dois braços afunda em vez de continuar esférica. É essa concavidade
   * que faz a silhueta virar estrela em vez de bola espetada — na
   * referência não há um único trecho convexo entre as pontas.
   */
  float braco = 0.0;
  float bico = 0.0;
  float base = 0.0;
  for (int i = 0; i < SPIKES; i++) {
    vec3  s = uSpike[i];
    float amp = uSpikeAmp[i];
    float a = acos(clamp(dot(n, s), -1.0, 1.0));

    float l = max(0.0, 1.0 - a / uArmW);
    braco = max(braco, l * l * amp);

    // esticando, afina; recolhendo, engrossa. É o que separa um jato de
    // líquido de um cone de borracha crescendo
    float w = uSpikeW * (1.0 - 0.34 * clamp(amp, 0.0, 1.0));
    float t = max(0.0, 1.0 - a / w);
    bico = max(bico, t * t * t * amp);

    base = max(base, max(0.0, 1.0 - a / (uSpikeW * 1.9)));
  }

  float alturaBico = braco * uArmLen + bico * uSpikeLen - uShrink * uSpikeMean;

  vec3  pos = n * (radius + breath * uBreath + push + alturaBico);

  vSpike  = base;
  vDir    = n;
  vCenter = aCenter;
  vNrm    = normalize(normalMatrix * n);

  /* Duas leituras da mesma música, e elas não podem ser a mesma varying.
   *
   * O tamanho do furo é por célula, então vem da faixa dura — furo é uma
   * coisa só, não tem gradiente por dentro.
   *
   * O sombreamento tem que vir do campo suave. aCenter é constante no
   * triângulo, então a faixa dura salta de valor na divisa entre células;
   * usada no brilho, ela desenha um degrau serrilhado atravessando a
   * esfera, exatamente onde uma célula alta encosta numa baixa.
   */
  vCellBand = bandAt(aPlate);
  vBand     = amp;
  vRoom     = aRoom;

  /* Tamanho do furo, por célula.
   *
   * Furos todos do mesmo tamanho leem como padrão industrial. Na
   * referência há regiões de furo grande e regiões de furo miúdo, então
   * são dois termos: um ruído de frequência baixa, que agrupa células
   * vizinhas num mesmo regime, e um sorteio por célula, que quebra a
   * regularidade dentro do grupo. Só ruído daria manchas suaves demais;
   * só sorteio, sal e pimenta.
   *
   * Calculado aqui e não no fragment porque aCenter é constante no
   * triângulo: o valor atravessa a interpolação intacto e sai de graça,
   * em vez de custar um ruído por pixel.
   */
  vec3  c = normalize(aCenter);
  float sorteio = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float agrupa  = snoise(c * 1.35);

  /* Região de furo grande, ou região de cacho.
   *
   * A tentativa anterior deixava o satélite caber só onde o furo saía
   * pequeno por acaso. Com os furos rodando perto do teto, quase nunca
   * cabia, e os cachos sumiram.
   *
   * Agora a escolha é explícita e vem do mesmo ruído que agrupa as
   * células vizinhas: onde ele está baixo, a célula abre um furo miúdo e
   * sobra espaço para os satélites; onde está alto, abre um furo grande e
   * fica sozinha. O resultado é o da referência — bolsões de miudinhos
   * entre os buracos grandes — em vez de miúdos espalhados ao acaso.
   */
  float cacho = smoothstep(0.10, -0.45, agrupa);
  float grande = 0.92 + 0.20 * sorteio;
  float miudo  = 0.24 + 0.10 * sorteio;

  vHoleScale = mix(grande, miudo, cacho);
  vCacho     = cacho;
  vPhase     = sorteio * 6.2831853;

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`

const HEX_FRAG = `
uniform vec3  uDeep;
uniform vec3  uBright;
uniform float uLive;
uniform float uHole;     // raio do furo em repouso, em radianos
uniform float uHoleAmp;  // o quanto a faixa abre mais
uniform float uHoleMin;  // piso, para o furo não degenerar

varying vec3  vDir;
varying vec3  vCenter;
varying float vBand;
varying float vCellBand;
varying float vHoleScale;
varying float vCacho;
varying float vRoom;
varying float vSpike;
varying float vPhase;
varying vec3  vNrm;
varying vec3  vView;

void main() {
  vec3 c = normalize(vCenter);
  vec3 d = normalize(vDir);

  // ângulo até o centro da célula, por pixel: é o que dá a borda redonda
  float ang = acos(clamp(dot(d, c), -1.0, 1.0));

  /* Ângulo em volta do centro da célula, para deformar o furo.
   *
   * A base tangente vira de repente perto dos polos, mas cada furo é
   * independente: virar só gira os lóbulos daquele furo, não deixa
   * costura como deixaria num campo contínuo.
   */
  vec3  cima = abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3  e1 = normalize(cross(cima, c));
  vec3  e2 = cross(c, e1);
  vec3  t  = d - c * dot(d, c);
  float phi = atan(dot(t, e2), dot(t, e1));

  /* Deformação do furo.
   *
   * Praticamente só o harmônico de 2, que é uma elipse: sempre convexa,
   * sempre redonda. Os de 3 e 5 é que davam as formas quadriculares — um
   * harmônico de ordem k desenha um polígono arredondado de k lados, e em
   * amplitude alta o polígono aparece antes do círculo. Ficam só como um
   * traço, para tirar a perfeição sem impor forma.
   */
  float lobo = 1.0
    + 0.115 * cos(2.0 * (phi - vPhase))
    + 0.028 * sin(3.0 * phi + vPhase * 1.7);

  // cada faixa abre o seu próprio furo, sobre o tamanho sorteado da célula
  float raio = (uHole * (0.30 + 0.70 * uLive) + vCellBand * uHoleAmp) * vHoleScale * lobo;

  /* Piso e teto no raio.
   *
   * O piso porque os lóbulos são multiplicativos: num furo pequeno o
   * harmônico pesa mais que o próprio raio e a forma degenera — deixa de
   * ser um círculo deformado e vira um respingo. Ele acompanha uLive para
   * o silêncio continuar fechando a casca.
   *
   * O teto é vRoom, calculado por célula: metade da distância até a
   * vizinha mais próxima, menos a margem da trave. Um teto único para
   * todas rompia a malha, porque a espiral de Fibonacci não espaça as
   * sementes uniformemente e os pares mais apertados se encontravam.
   */
  // o piso cede nas células de cacho: ali o furo central é miúdo de
  // propósito, para sobrar trave entre ele e os satélites
  float piso = uHoleMin * (0.45 + 0.55 * uLive) * mix(1.0, 0.55, vCacho);
  raio = clamp(raio, piso, vRoom);

  // o furo recua na base do espinho, senão a célula vizinha o rasgaria
  raio *= 1.0 - 0.95 * vSpike;

  // distância com sinal até a borda do furo: negativo é dentro
  float sinal = ang - raio;

  /* Satélites.
   *
   * Um furo por célula distribui buracos regularmente demais. Na
   * referência os furos vêm em cachos: um grande com miúdos em volta. Cada
   * célula abre até dois furos menores, deslocados do centro, e quantos
   * ela abre sai do seu próprio sorteio — então há regiões cheias de
   * miúdos e regiões só com o furo grande.
   *
   * O deslocamento somado ao raio fica dentro do raio da célula, senão o
   * satélite invade a vizinha e come a trave entre as duas.
   */
  /* Satélites: três em volta, só nas células de cacho.
   *
   * O tamanho e a distância saem do furo principal, que ali já é miúdo de
   * propósito, então sempre sobra trave. Espalhados a 120° com a fase
   * própria da célula, os cachos não saem todos com o mesmo desenho.
   */
  float raioSat = max(0.030, raio * 0.62) * vCacho;

  /* A folga entre o furo central e os satélites é o ponto.
   *
   * Encostados, os dois viram um buraco só em forma de fechadura, que foi
   * o que saiu na primeira tentativa. Com trave entre eles lê como o
   * cacho da referência: furos distintos, perto uns dos outros.
   */
  float dist = raio + raioSat + 0.042;

  if (vCacho > 0.15 && (dist + raioSat) < vRoom) {
    for (int k = 0; k < 3; k++) {
      // o terceiro só entra nos cachos mais cheios
      if (k == 2 && vCacho < 0.55) break;
      float psi = vPhase * 2.1 + float(k) * 2.0944;
      vec3 sk = normalize(c * cos(dist) + (e1 * cos(psi) + e2 * sin(psi)) * sin(dist));
      float rk = raioSat * (k == 1 ? 0.82 : 1.0);
      sinal = min(sinal, acos(clamp(dot(d, sk), -1.0, 1.0)) - rk);
    }
  }

  if (sinal < 0.0) discard;

  // gl_FrontFacing vale aqui: isto são triângulos, não linhas
  vec3  nrm = normalize(vNrm) * (gl_FrontFacing ? 1.0 : -1.0);
  float fres = pow(1.0 - abs(dot(normalize(vView), nrm)), 2.2);

  /* 1 na beirada de qualquer um dos furos, caindo para dentro da trave.
   *
   * A largura encolhe junto com a trave. Fixa, ela vazaria a divisa quando
   * o furo é grande, e o brilho saltaria contra a célula vizinha, que tem
   * outro raio — de novo o degrau serrilhado.
   */
  // a folga até a trave é o que sobra de vRoom; o halo cabe nela
  float rimW = clamp((vRoom - raio) * 0.60 + 0.006, 0.006, 0.045);
  float rim = 1.0 - smoothstep(0.0, rimW, sinal);

  float luz = max(0.0, dot(nrm, normalize(vec3(0.42, 0.78, 0.55))));
  vec3  pedra = vec3(0.052, 0.046, 0.062) * (0.35 + luz * 1.05);

  // a irisação da referência: a cor vira ao longo do ângulo de visada
  vec3 iris = mix(uDeep, uBright, fres);

  vec3 cor = pedra
           + iris * (fres * 0.42 + rim * (0.45 + uLive * 0.40) + vBand * 0.55)
           + uBright * vSpike * vSpike * (0.10 + uLive * 0.22);   // o bico acende

  // a face interna, vista pelos furos, recebe a luz do núcleo. Fica mais
  // clara que a trave — é isso que dá o contraste da referência, casca
  // escura com luz atravessando
  if (!gl_FrontFacing) cor += uBright * (0.10 + vBand * 0.30);

  gl_FragColor = vec4(cor, 1.0);
}
`

/* Aura: a energia em volta.
 *
 * Não é geometria com brilho, é um quadro chapado atrás do orbe. Um halo
 * feito de casca luminosa teria que ser maior que o orbe e apareceria por
 * dentro dos furos, denunciando a esfera falsa; chapado e desenhado antes
 * de tudo, ele só emoldura.
 *
 * Fica fora do grupo que gira. Preso ao grupo, a irregularidade da borda
 * giraria junto e a aura viraria um objeto sólido girando, em vez de um
 * campo parado em volta.
 */
const AURA_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const AURA_FRAG = `
uniform vec3  uDeep;
uniform vec3  uBright;
uniform float uLive;
uniform float uPulse;
uniform float uTime;
uniform float uAura;

varying vec2 vUv;

void main() {
  vec2  p = (vUv - 0.5) * 2.0;
  float d = length(p);
  float a = atan(p.y, p.x);

  // a borda respira em harmônicos lentos: disco perfeito lê como lente
  // suja, não como energia
  float franja = 0.055 * sin(a * 3.0 + uTime * 0.35)
               + 0.035 * sin(a * 5.0 - uTime * 0.23)
               + 0.020 * sin(a * 9.0 + uTime * 0.51);

  // borda do orbe em coordenada do quadro; o alcance abre com o som
  float borda = 0.66;
  float alcance = 0.30 + 0.16 * uLive + 0.10 * uPulse;

  float f = smoothstep(borda + alcance + franja, borda - 0.10, d);
  f *= f;                       // cai rápido, senão vira névoa chapada

  // e some para dentro: quem preenche o miolo é o orbe
  f *= smoothstep(borda - 0.34, borda - 0.02, d);

  float i = uAura * (0.30 + uPulse * 0.75 + uLive * 0.45) * f;
  vec3  cor = mix(uBright, uDeep, smoothstep(borda - 0.05, borda + 0.34, d));

  gl_FragColor = vec4(cor, i);
}
`

/* Núcleo: a luz que aparece pelos furos. Aditivo e sem escrever
 * profundidade, então a casca o esconde e as aberturas o revelam. */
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

    // os espinhos nascem nas junções de três células, o ponto da treliça
    // mais distante de qualquer semente — e portanto fora de todo furo
    const cantos = spreadPick(voronoiCorners(seeds), SPIKES)
    const rig = spikeRig(cantos, seeds)

    // estado da física de cada ponta: comprimento e velocidade
    const bicoLen = new Float32Array(SPIKES)
    const bicoVel = new Float32Array(SPIKES)
    const bicoPrev = new Float32Array(SPIKES)
    const eixoBico = cantos.map((c) => c.clone())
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
      uHole:    { value: 0.225 },
      uHoleAmp: { value: 0.050 },
      uHoleMin: { value: 0.105 },
      uSpike:    { value: eixoBico },
      uSpikeAmp: { value: new Array(SPIKES).fill(0) },
      uSpikeLen:  { value: reduced ? 0.40 : 0.78 },
      uSpikeW:    { value: 0.165 },
      uArmLen:    { value: reduced ? 0.24 : 0.50 },
      uArmW:      { value: 0.66 },
      uShrink:    { value: reduced ? 0.18 : 0.38 },
      uSpikeMean: { value: 0 },
      uAura:    { value: reduced ? 0.55 : 1.0 },
      uPulse:   { value: 0 },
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

    /* transparent: false de propósito, apesar de a aura ser translúcida.
     *
     * O three separa a cena em fila opaca e fila transparente, e desenha a
     * transparente inteira depois da opaca — entre filas, renderOrder não
     * decide nada. Marcada como transparente, a aura saía por cima do orbe
     * e somava sobre ele, lavando a casca de branco. Na fila opaca, com
     * renderOrder -1, ela pinta o fundo antes e o orbe a cobre.
     */
    const auraMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: AURA_VERT,
      fragmentShader: AURA_FRAG,
      transparent: false,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
    // 4.6 cobre o campo de visão em z=0 sem a franja encostar na borda da
    // janela, onde ela seria cortada em reta
    const aura = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), auraMat)
    aura.renderOrder = -1


    const group = new THREE.Group()
    scene.add(group)

    let geo = null
    let shell = null
    let depthPass = null
    let plates = null
    let detail = 0

    const buildGeometry = (next) => {
      detail = next
      if (shell) {
        group.remove(shell, depthPass, plates)
        geo.dispose()
      }
      // detail é subdivisão linear: 20·(detail+1)² triângulos
      geo = new THREE.IcosahedronGeometry(1.55, detail)
      assignCells(geo, seeds)

      depthPass = new THREE.Mesh(geo, depthMat)
      shell = new THREE.Mesh(geo, shellMat)
      plates = new THREE.Mesh(geo, hexMat)   // a casca furada, mesma malha
      depthPass.renderOrder = 0   // profundidade antes das linhas
      shell.renderOrder = 1
      group.add(depthPass, shell, plates)
      applySkin()
    }

    // as duas peles dividem geometria e uniformes; trocar é só ligar e
    // desligar objetos, sem reconstruir nada
    const applySkin = () => {
      const hex = skinRef.current === 'hexcore'
      // os espinhos passam do raio do orbe e sairiam pela borda da janela;
      // a pele Hexcore precisa de mais campo de visão que a de arame
      camera.position.z = hex ? 6.9 : 5.4
      if (shell) shell.visible = !hex
      if (depthPass) depthPass.visible = !hex
      if (plates) plates.visible = hex
      core.visible = hex
      aura.visible = hex
    }

    applySkinRef.current = applySkin
    buildGeometry(detailFor(mount.clientWidth || 320, dpr))
    group.add(core)
    scene.add(aura)   // fora do grupo: a aura não gira com o orbe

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

      /* Física das pontas: mola amortecida, acoplada às vizinhas.
       *
       * A mola sozinha já muda tudo — em vez de a ponta copiar a faixa
       * quadro a quadro, ela é puxada para lá e chega com inércia, passa
       * do ponto e volta. É o chicote de um jato de líquido, não uma
       * barra crescendo.
       *
       * O acoplamento com as vizinhas é o que faz virar onda: uma mola
       * puxada pela vizinha é a equação de onda discretizada, então uma
       * batida numa ponta se propaga pela casca em vez de morrer onde
       * nasceu. As vizinhas são lidas de uma cópia do quadro anterior —
       * lendo o array vivo, as primeiras pontas já veriam o valor novo das
       * outras e a perturbação atravessaria a esfera num quadro só, o que
       * não é propagação, é teletransporte.
       */
      bicoPrev.set(bicoLen)
      let somaBico = 0
      for (let i = 0; i < SPIKES; i++) {
        const faixa = v[Math.min(bands.count - 1, Math.round(rig.band[i]))] || 0
        let acel = (faixa - bicoPrev[i]) * 0.115
        for (const j of rig.neighbours[i]) acel += (bicoPrev[j] - bicoPrev[i]) * 0.055
        bicoVel[i] = (bicoVel[i] + acel) * 0.905
        bicoLen[i] = Math.max(0, Math.min(1.7, bicoLen[i] + bicoVel[i]))
        shellU.uSpikeAmp.value[i] = 0.14 + bicoLen[i]

        somaBico += bicoLen[i]

        // o eixo balança devagar: ponta de líquido não fica a prumo
        const b = eixoBico[i]
        b.copy(cantos[i])
         .addScaledVector(rig.t1[i], 0.055 * Math.sin(t * 0.61 + i * 1.7))
         .addScaledVector(rig.t2[i], 0.055 * Math.cos(t * 0.47 + i * 2.3))
         .normalize()
      }

      // quanto a casca encolhe: o que sobe nas pontas sai daqui
      const mediaBico = somaBico / SPIKES
      shellU.uSpikeMean.value = mediaBico

      // o núcleo pulsa no grave e respira devagar quando não há nada tocando
      shellU.uPulse.value = m.bass * 0.9 + 0.06 * (1 + Math.sin(t * 0.9))
      core.scale.setScalar(1 + m.bass * 0.10 - 0.26 * mediaBico)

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
      aura.geometry.dispose()
      shellMat.dispose()
      depthMat.dispose()
      hexMat.dispose()
      auraMat.dispose()
      coreMat.dispose()
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
