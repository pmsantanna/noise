import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { fibonacciSeeds, assignCells, createBandTexture } from './voronoi'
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

/* O vertex do Hexcore é um corpo só, parametrizado.
 *
 * A casca e os espinhos usam a mesma malha e o mesmo recorte de furo no
 * fragment; com dois vertex separados, qualquer ajuste que divergisse
 * entre eles faria a tampa não encaixar mais no furo de onde saiu. O
 * trecho `lift` é o único ponto de diferença: vazio na casca,
 * deslocamento para fora nos espinhos.
 */
const hexVert = (lift) => `
uniform float     uTime;
uniform sampler2D uBands;
uniform float     uCells;
uniform float     uReact;
uniform float     uPeak;
uniform float     uBreath;
uniform float     uLive;
uniform float     uPulse;
uniform float     uSpike;
uniform vec3      uSeed;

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
varying float vRoom;     // até onde esta célula pode abrir sem romper
varying float vPhase;    // sorteio da célula, em radianos
varying float vPetal;    // eixo do furo, apontando para o miolo do cacho
varying float vGroup;    // regime local: 0 = furos miúdos, 1 = furões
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
  vec3  pos = n * (radius + breath * uBreath + push);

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
   * O uSeed desloca o ruído e o sorteio a cada montagem: o desenho dos
   * cachos sai diferente em cada sessão, em vez de ser sempre o mesmo
   * mapa congelado no hash.
   *
   * Calculado aqui e não no fragment porque aCenter é constante no
   * triângulo: o valor atravessa a interpolação intacto e sai de graça,
   * em vez de custar um ruído por pixel.
   */
  vec3  c = normalize(aCenter);
  float sorteio = fract(sin(dot(c + uSeed, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float agrupa  = snoise(c * 1.35 + uSeed);

  /* O regime vai para uma varying própria porque o fragment precisa dele
   * duas vezes: no alongamento da pétala e na densidade de satélites. A
   * rampa é mais curta que antes de propósito — o smoothstep largo diluía
   * os grupos numa transição contínua e os furões nunca liam como região,
   * só como células avulsas um pouco maiores. */
  vGroup     = smoothstep(-0.35, 0.45, agrupa);
  vHoleScale = 0.42 + 0.58 * vGroup + 0.18 * sorteio;
  vPhase     = sorteio * 6.2831853;

  /* Eixo da pétala: o gradiente do próprio agrupamento, projetado no
   * plano tangente. Apontando cada furo para onde o regime cresce, os
   * furos de um mesmo cacho convergem para o miolo dele — é o que arma as
   * rosetas da referência sem precisar de uma lista de flores. A base
   * tangente é a mesma que o fragment reconstrói, senão o ângulo passado
   * aqui não significa nada lá. */
  vec3 cima = abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 e1g = normalize(cross(cima, c));
  vec3 e2g = cross(c, e1g);
  float ga = snoise(normalize(c + e1g * 0.15) * 1.35 + uSeed) - agrupa;
  float gb = snoise(normalize(c + e2g * 0.15) * 1.35 + uSeed) - agrupa;
  vPetal = atan(gb, ga);

  ${lift}

  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`

const HEX_VERT = hexVert('')

/* Espinho: a tampa sobe pelo eixo da própria célula, mais no centro do
 * que na beirada — o disco vira cone e a ponta atravessa a silhueta. O
 * deslocamento é pelo eixo c, não pela normal do vértice, para o pedaço
 * subir inteiro na direção do furo de onde saiu, como se tivesse acabado
 * de ser arrancado dele. O piso de 0.10 mantém a tampa descolada da casca
 * mesmo na base do cone: é a fresta que deixa a luz do núcleo contornar o
 * espinho. */
const SPIKE_VERT = hexVert(`
  float angC = acos(clamp(dot(n, c), -1.0, 1.0));
  float cone = 1.0 - smoothstep(0.0, max(aRoom, 0.06), angC);
  float subir = uSpike * (0.45 + 0.55 * sorteio)
              * (0.40 + 0.60 * uLive + uPulse * 0.7);
  pos += c * subir * (0.10 + 0.90 * cone * cone);
`)

/* O recorte do furo, compartilhado.
 *
 * A casca descarta o que está dentro do furo; o espinho descarta o que
 * está fora. Os dois lados do boolean precisam medir exatamente o mesmo
 * furo, então a conta mora num chunk só, incluído nos dois fragments
 * depois das declarações de varyings — qualquer cópia divergiria no
 * primeiro ajuste e a tampa deixaria de encaixar no furo.
 */
const CARVE = `
/* A base tangente vira de repente perto dos polos, mas cada furo é
 * independente: virar só gira os lóbulos daquele furo, não deixa costura
 * como deixaria num campo contínuo. */
void baseTangente(vec3 c, out vec3 e1, out vec3 e2) {
  vec3 cima = abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  e1 = normalize(cross(cima, c));
  e2 = cross(c, e1);
}

float furoPrincipal(vec3 d, vec3 c, vec3 e1, vec3 e2, out float raio) {
  // ângulo até o centro da célula, por pixel: é o que dá a borda redonda
  float ang = acos(clamp(dot(d, c), -1.0, 1.0));

  vec3  t  = d - c * dot(d, c);
  float phi = atan(dot(t, e2), dot(t, e1));

  /* Deformação do furo.
   *
   * A pétala é o harmônico de 2 alinhado com vPetal: sempre convexa,
   * sempre redonda, mas esticada na direção do miolo do cacho. A
   * amplitude cresce com o regime — nos furões a elipse chega perto de
   * 3:1 e lê como pétala; nos miúdos ela quase some e o furo fica
   * redondo, como os pontinhos da referência. O harmônico de 2 na fase
   * sorteada e o traço de 3 continuam só para tirar a perfeição sem
   * impor forma.
   */
  float lobo = 1.0
    + (0.09 + 0.30 * vGroup) * cos(2.0 * (phi - vPetal))
    + 0.060 * cos(2.0 * (phi - vPhase))
    + 0.028 * sin(3.0 * phi + vPhase * 1.7);

  // cada faixa abre o seu próprio furo, sobre o tamanho sorteado da célula
  raio = (uHole * (0.30 + 0.70 * uLive) + vCellBand * uHoleAmp) * vHoleScale * lobo;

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
  float piso = uHoleMin * (0.45 + 0.55 * uLive);
  raio = clamp(raio, piso, vRoom);

  // distância com sinal até a borda do furo: negativo é dentro
  return ang - raio;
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
varying float vRoom;
varying float vPhase;
varying float vPetal;
varying float vGroup;
varying vec3  vNrm;
varying vec3  vView;

${CARVE}

void main() {
  vec3 c = normalize(vCenter);
  vec3 d = normalize(vDir);

  vec3 e1, e2;
  baseTangente(c, e1, e2);

  float raio;
  float sinal = furoPrincipal(d, c, e1, e2, raio);

  /* Satélites.
   *
   * Um furo por célula distribui buracos regularmente demais. Na
   * referência os furos vêm em cachos: um grande com miúdos em volta. Cada
   * célula abre furos menores, deslocados do centro, e quantos ela abre
   * sai do seu próprio sorteio — então há regiões cheias de miúdos e
   * regiões só com o furo grande.
   *
   * O deslocamento somado ao raio fica dentro do raio da célula, senão o
   * satélite invade a vizinha e come a trave entre as duas.
   */
  float raioSat = max(0.035, raio * 0.32);
  float dist = raio + raioSat + 0.010;   // encostado no furo principal

  /* Só cabe onde o furo principal é pequeno; num furo grande o satélite
   * passaria da trave e a comeria. Como o furo segue a faixa daquela
   * célula, quem ganha cacho são as faixas quietas — e sai daí, de graça,
   * o desenho da referência: miúdos agrupados numas regiões, furo grande
   * sozinho nas outras. */
  bool cabe = (dist + raioSat) < vRoom;

  if (cabe && vPhase > 1.2) {
    float psi = vPhase * 2.1;
    vec3 s1 = normalize(c * cos(dist) + (e1 * cos(psi) + e2 * sin(psi)) * sin(dist));
    sinal = min(sinal, acos(clamp(dot(d, s1), -1.0, 1.0)) - raioSat);
  }
  if (cabe && vPhase > 3.4) {
    float psi = vPhase * 2.1 + 2.35;
    vec3 s2 = normalize(c * cos(dist) + (e1 * cos(psi) + e2 * sin(psi)) * sin(dist));
    sinal = min(sinal, acos(clamp(dot(d, s2), -1.0, 1.0)) - raioSat * 0.82);
  }

  /* O terceiro miúdo só existe no regime de furos pequenos. É o que
   * separa visivelmente os dois mundos: o cacho de miúdos fica denso de
   * verdade, enquanto a região de furões segue com o furo grande soberano
   * e no máximo um vizinho. */
  if (cabe && vGroup < 0.40 && vPhase > 2.1) {
    float psi = vPhase * 3.3 + 4.1;
    vec3 s3 = normalize(c * cos(dist) + (e1 * cos(psi) + e2 * sin(psi)) * sin(dist));
    sinal = min(sinal, acos(clamp(dot(d, s3), -1.0, 1.0)) - raioSat * 0.66);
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
           + iris * (fres * 0.42 + rim * (0.45 + uLive * 0.40) + vBand * 0.55);

  // a face interna, vista pelos furos, recebe a luz do núcleo. Fica mais
  // clara que a trave — é isso que dá o contraste da referência, casca
  // escura com luz atravessando
  if (!gl_FrontFacing) cor += uBright * (0.10 + vBand * 0.30);

  gl_FragColor = vec4(cor, 1.0);
}
`

/* Espinhos: o outro lado do boolean.
 *
 * A casca descarta o interior do furo; esta passagem descarta todo o
 * resto e fica só com o pedaço arrancado — a mesma malha, o mesmo recorte,
 * invertido. Encolhido em relação ao furo e levantado em cone pelo vertex,
 * o pedaço flutua sobre a abertura de onde saiu: por dentro do disco a luz
 * do núcleo contorna a tampa, e na silhueta as pontas dão a coroa pontuda
 * da referência, girando junto com o orbe porque são casca, não aura.
 */
const SPIKE_FRAG = `
uniform vec3  uDeep;
uniform vec3  uBright;
uniform float uLive;
uniform float uHole;
uniform float uHoleAmp;
uniform float uHoleMin;

varying vec3  vDir;
varying vec3  vCenter;
varying float vBand;
varying float vCellBand;
varying float vHoleScale;
varying float vRoom;
varying float vPhase;
varying float vPetal;
varying float vGroup;
varying vec3  vNrm;
varying vec3  vView;

${CARVE}

void main() {
  /* Só parte das células segura o seu pedaço. Todas segurando, cada furo
   * ganha um miolo escuro e o conjunto lê como colmeia de olhos; na
   * referência a maioria das aberturas é vazada, com luz limpa. O corte no
   * sorteio deixa ~60% dos furos escancarados e concentra os espinhos nos
   * outros — e como o mesmo sorteio dita a altura no vertex, quem segura
   * são justamente as tampas que sobem mais. */
  if (vPhase < 2.6) discard;

  vec3 c = normalize(vCenter);
  vec3 d = normalize(vDir);

  vec3 e1, e2;
  baseTangente(c, e1, e2);

  float raio;
  float sinal = furoPrincipal(d, c, e1, e2, raio);

  /* A tampa é menor que o furo que a pariu. Do mesmo tamanho, ela
   * taparia a abertura e o núcleo sumiria de novo atrás da casca; o corte
   * proporcional deixa um anel de luz em volta de cada espinho. O piso
   * absoluto evita que em furos minúsculos a tampa encolha a menos de um
   * pixel e vire cintilação. */
  float corte = max(raio * 0.42, 0.030);
  if (sinal > -corte) discard;

  vec3  nrm = normalize(vNrm) * (gl_FrontFacing ? 1.0 : -1.0);
  float fres = pow(1.0 - abs(dot(normalize(vView), nrm)), 2.2);

  // 0 na beirada da tampa, crescendo para o miolo do espinho
  float borda = -sinal - corte;
  float rim = 1.0 - smoothstep(0.0, 0.05, borda);

  float luz = max(0.0, dot(nrm, normalize(vec3(0.42, 0.78, 0.55))));
  vec3  pedra = vec3(0.052, 0.046, 0.062) * (0.30 + luz * 0.95);

  vec3 iris = mix(uDeep, uBright, fres);

  // a beirada acesa contra o furo iluminado é o que desenha o espinho
  // como recorte, e não como mancha escura sobre o núcleo
  vec3 cor = pedra
           + iris * (fres * 0.50 + rim * (0.40 + uLive * 0.35) + vBand * 0.30);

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
  float franja = 0.045 * sin(a * 3.0 + uTime * 0.35)
               + 0.030 * sin(a * 5.0 - uTime * 0.23);

  /* As pontas.
   *
   * Seno elevado a potência alta é uma agulha: quase zero na volta toda,
   * salvo um pico estreito por período. Três famílias em frequências que
   * não dividem uma à outra, cada uma girando no seu passo, para os picos
   * se encontrarem e se soltarem em vez de formarem uma coroa fixa de
   * engrenagem. Elas crescem com o som — no silêncio a aura volta a ser
   * quase só o halo.
   */
  float pontas = 0.16 * pow(max(0.0, sin(a * 9.0  + uTime * 0.19)), 6.0)
               + 0.12 * pow(max(0.0, sin(a * 13.0 - uTime * 0.26 + 1.7)), 8.0)
               + 0.08 * pow(max(0.0, sin(a * 21.0 + uTime * 0.33 + 0.6)), 10.0);
  pontas *= 0.50 + 0.50 * uLive + 0.45 * uPulse;

  // borda do orbe em coordenada do quadro; o alcance abre com o som
  float borda = 0.66;
  float alcance = 0.30 + 0.16 * uLive + 0.10 * uPulse;

  float f = smoothstep(borda + alcance + franja + pontas, borda - 0.10, d);
  f *= f;                       // cai rápido, senão vira névoa chapada

  // e some para dentro: quem preenche o miolo é o orbe
  f *= smoothstep(borda - 0.34, borda - 0.02, d);

  // dentro de uma agulha a aura acende mais, senão a ponta estendida fica
  // com a mesma queda do halo e some antes de ler como raio
  float i = uAura * (0.34 + uPulse * 0.75 + uLive * 0.45) * f * (1.0 + pontas * 2.2);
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
      uAura:    { value: reduced ? 0.55 : 1.0 },
      uPulse:   { value: 0 },
      // altura máxima do espinho; com movimento reduzido ele quase não sai
      // da casca, mas o recorte da tampa continua lá
      uSpike:   { value: reduced ? 0.10 : 0.20 },
      // sorteado na montagem: cada sessão ganha o seu mapa de cachos
      uSeed:    { value: new THREE.Vector3(Math.random() * 7, Math.random() * 7, Math.random() * 7) },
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

    // os pedaços arrancados dos furos, levantados em espinho: opacos e com
    // profundidade, como a casca — o buffer decide sozinho o que aparece
    // pelos furos e o que a própria casca esconde
    const spikeMat = new THREE.ShaderMaterial({
      uniforms: shellU,
      vertexShader: SPIKE_VERT,
      fragmentShader: SPIKE_FRAG,
      side: THREE.DoubleSide,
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
    let spikes = null
    let detail = 0

    const buildGeometry = (next) => {
      detail = next
      if (shell) {
        group.remove(shell, depthPass, plates, spikes)
        geo.dispose()
      }
      // detail é subdivisão linear: 20·(detail+1)² triângulos
      geo = new THREE.IcosahedronGeometry(1.55, detail)
      assignCells(geo, seeds)

      depthPass = new THREE.Mesh(geo, depthMat)
      shell = new THREE.Mesh(geo, shellMat)
      plates = new THREE.Mesh(geo, hexMat)   // a casca furada, mesma malha
      spikes = new THREE.Mesh(geo, spikeMat) // e o negativo dela, em espinhos
      depthPass.renderOrder = 0   // profundidade antes das linhas
      shell.renderOrder = 1
      group.add(depthPass, shell, plates, spikes)
      applySkin()
    }

    // as duas peles dividem geometria e uniformes; trocar é só ligar e
    // desligar objetos, sem reconstruir nada
    const applySkin = () => {
      const hex = skinRef.current === 'hexcore'
      if (shell) shell.visible = !hex
      if (depthPass) depthPass.visible = !hex
      if (plates) plates.visible = hex
      if (spikes) spikes.visible = hex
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
      aura.geometry.dispose()
      shellMat.dispose()
      depthMat.dispose()
      hexMat.dispose()
      spikeMat.dispose()
      auraMat.dispose()
      coreMat.dispose()
      renderer.dispose()
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
