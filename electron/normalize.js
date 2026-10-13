/**
 * Do que o SMTC publica para artista e música de verdade.
 *
 * Spotify, YouTube Music e os players nativos entregam artista e música
 * cada um no seu campo. O YouTube comum, não: o navegador publica o título
 * do vídeo como título e o nome do canal como artista — "Daft Punk - Get
 * Lucky (Official Video)" por "DaftPunkVEVO". Buscar letra com isso não
 * acha nada, então antes vem esta limpeza.
 *
 * A função é pura e não sabe de rede nem de Electron: entra o que o SMTC
 * disse, sai o palpite e o quanto se confia nele. Quem decide se o palpite
 * vale uma busca é quem chama (confiança < 0.5 não busca).
 *
 * Regras, na ordem da spec:
 *   1. fonte confiável usa os campos como vieram;
 *   2. tira do artista VEVO, " - Topic", Official, Records;
 *   3. tira do título os blocos () e [] com palavra-chave de vídeo;
 *   4. separa feat./ft./part. num campo próprio;
 *   5. "A - B" no título: A é artista e B é música, e isso vale mais que o
 *      nome do canal;
 *   6. live e rádio (duração 0 ou mais de 20 min) viram stream, sem letra.
 */

const { isBrowser } = require('./apps')

const MAX_FAIXA_MS = 20 * 60 * 1000
const MIN_FAIXA_MS = 40 * 1000

// palavras que marcam um bloco entre parênteses como enfeite de vídeo; a
// comparação é sem acento, então "vídeo" e "video" caem na mesma
const PALAVRAS_BLOCO = [
  'official', 'oficial', 'video', 'videoclipe', 'videoclip', 'clipe', 'clip',
  'audio', 'lyric', 'lyrics', 'letra', 'visualizer', 'visualiser',
  'remaster', 'remastered', 'remasterizado', 'hd', 'hq', '4k', 'ao vivo',
  'legendado', 'legendada', 'traducao', 'music video', 'mv', 'm/v',
]

const SEPARADOR = /\s+[-–—]\s+/

/** minúsculas e sem acento, para comparar sem se importar com grafia */
function plano(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
}

function temPalavraBloco(conteudo) {
  const p = ` ${plano(conteudo).replace(/[^a-z0-9/]+/g, ' ')} `
  return PALAVRAS_BLOCO.some((k) => p.includes(` ${k} `))
}

function espacos(s) {
  return String(s || '').replace(/\s+/g, ' ').trim()
}

/** Regra 3: some com (Official Video), [Lyric Video], 【MV】 e afins. */
function tirarBlocos(titulo) {
  let removeu = false
  const limpo = titulo.replace(/\s*[(\[【]([^)\]】]*)[)\]】]/g, (bloco, dentro) => {
    if (!temPalavraBloco(dentro)) return bloco
    removeu = true
    return ' '
  })
  // o mesmo enfeite sem parênteses, pendurado no fim
  const semCauda = limpo.replace(
    /\s+(?:official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|visuali[sz]er|clipe\s+oficial|v[ií]deo\s+oficial)\s*$/i,
    () => { removeu = true; return '' },
  )
  return { texto: espacos(semCauda), removeu }
}

/**
 * Regra 4: "feat. X", "ft. X", "part. X" — dentro ou fora de parênteses.
 *
 * `part.` exige o ponto: "Part 2" é nome de música, não participação.
 */
const FEAT_BLOCO = /\s*[(\[]\s*(?:feat\.?|ft\.?|featuring|part\.)\s+([^)\]]+)[)\]]/gi
const FEAT_SOLTO = /\s+(?:feat\.?|ft\.?|featuring|part\.)\s+(.+?)(?=\s+[-–—|]\s+|\s*[(\[]|$)/gi

function tirarFeat(texto) {
  const nomes = []
  const anotar = (_m, quem) => {
    for (const n of quem.split(/\s*(?:,|&|\s+e\s+|\s+and\s+|\s+x\s+)\s*/i)) {
      const limpo = espacos(n)
      if (limpo) nomes.push(limpo)
    }
    return ''
  }
  const sem = texto.replace(FEAT_BLOCO, anotar).replace(FEAT_SOLTO, anotar)
  return { texto: espacos(sem), nomes }
}

/** Regra 2: o que sobra do nome do canal quando ele é só o artista. */
function limparCanal(canal) {
  let s = espacos(canal)
  let sufixo = null
  const regras = [
    [/\s+-\s+topic$/i, 'topic'],
    [/vevo$/i, 'vevo'],
    [/\s*\(?official(?:\s+(?:artist\s+)?channel)?\)?$/i, 'official'],
    [/\s*\(?oficial\)?$/i, 'official'],
    [/\s+records$/i, 'records'],
  ]
  for (const [re, nome] of regras) {
    if (re.test(s)) {
      s = espacos(s.replace(re, ''))
      sufixo = sufixo || nome
    }
  }
  // "DaftPunkVEVO" vira "DaftPunk"; o nome junto em CamelCase é do VEVO
  if (sufixo === 'vevo' && !/\s/.test(s)) s = s.replace(/([a-z])([A-Z])/g, '$1 $2')
  return { nome: s, sufixo }
}

function parecidos(a, b) {
  const x = plano(a).replace(/[^a-z0-9]+/g, '')
  const y = plano(b).replace(/[^a-z0-9]+/g, '')
  return Boolean(x && y && (x === y || x.includes(y) || y.includes(x)))
}

/** Arquivo solto no VLC: "01 - Artista - Música.mp3". */
function tirarArquivo(titulo) {
  return titulo
    .replace(/\.(mp3|flac|m4a|wav|ogg|opus|aac|wma|mp4|mkv|webm|avi)$/i, '')
    .replace(/^\d{1,3}[\s.\-_]+(?=\S)/, '')
}

function pareceStream(titulo) {
  return /\b(24\/7|live\s*stream|livestream|radio|r[aá]dio)\b|🔴|beats to (relax|study|sleep|chill)/i.test(titulo)
}

function pareceAnuncio(titulo, artista) {
  const t = plano(titulo).trim()
  return /^(advertisement|anuncio|publicidade|propaganda|ad|spotify)$/.test(t)
    || (plano(artista).trim() === '' && t === 'spotify')
}

/**
 * normalize(raw) → { artist, title, featuring, confidence, kind }
 *
 * `raw` é o que o SMTC (ou a Web API) entregou: `{ app, title, artist,
 * album, durationMs, trusted? }`. `trusted` força a regra 1 — a Web API do
 * Spotify sempre é confiável.
 *
 * `kind` acrescenta à spec o que a tela precisa saber além da confiança:
 * `track` (busca letra se a confiança deixar), `stream` (live, rádio) e
 * `ad` (anúncio: esconde a letra até a próxima faixa).
 */
function normalize(raw) {
  const app = (raw && raw.app) || ''
  const tituloBruto = espacos(raw && raw.title)
  const artistaBruto = espacos(raw && raw.artist)
  const album = espacos(raw && raw.album)
  const dur = Number(raw && raw.durationMs) || 0
  const navegador = isBrowser(app)

  const saida = (artist, title, featuring, confidence, kind = 'track') => ({
    artist: espacos(artist),
    title: espacos(title),
    featuring,
    confidence: Math.max(0, Math.min(1, Math.round(confidence * 100) / 100)),
    kind,
  })

  if (!tituloBruto) return saida('', '', [], 0, 'track')

  if (pareceAnuncio(tituloBruto, artistaBruto) || (dur > 0 && dur < MIN_FAIXA_MS)) {
    return saida(artistaBruto, tituloBruto, [], 0, 'ad')
  }

  /* Regra 1. Fora do navegador o app sabe o que está tocando; dentro dele,
   * um álbum preenchido é a assinatura do YouTube Music (e do Spotify e do
   * Deezer na web) — o YouTube comum não publica álbum. */
  const confiavel = Boolean(raw && raw.trusted)
    || (artistaBruto && (!navegador || album))

  if (confiavel) {
    if (dur > MAX_FAIXA_MS) return saida(artistaBruto, tituloBruto, [], 0.3, 'stream')
    // duração zero num app confiável não é stream: é app que não publica a
    // linha do tempo, e quem cuida disso é a sincronia (letra simples)
    return saida(artistaBruto, tituloBruto, [], 0.95)
  }

  // daqui para baixo é título sujo
  const ehStream = dur === 0 || dur > MAX_FAIXA_MS || pareceStream(tituloBruto)

  const canal = limparCanal(artistaBruto)
  let titulo = navegador ? tituloBruto : tirarArquivo(tituloBruto)

  const blocos = tirarBlocos(titulo)                       // regra 3
  titulo = blocos.texto
  const feat = tirarFeat(titulo)                           // regra 4
  titulo = feat.texto
  const featuring = feat.nomes

  if (ehStream) {                                          // regra 6
    return saida(canal.nome, titulo, featuring, 0.2, 'stream')
  }

  /* Regra 5. Os pedaços depois de " | " que são só enfeite ("Official
   * Video") ou o próprio canal caem fora antes; o que sobra decide. */
  let partes = titulo.split(/\s+\|\s+/).map(espacos).filter(Boolean)
  partes = partes.filter((p, i) => i === 0 || (!parecidos(p, canal.nome) && tirarBlocos(`(${p})`).texto !== ''))

  let esquerda = null
  let direita = null
  if (SEPARADOR.test(partes[0])) {
    const i = partes[0].search(SEPARADOR)
    const m = partes[0].slice(i).match(SEPARADOR)
    esquerda = partes[0].slice(0, i)
    direita = partes[0].slice(i + m[0].length)
  } else if (partes.length >= 2) {
    esquerda = partes[0]
    direita = partes[1]
  }

  if (esquerda && direita) {
    // "Música - Artista" existe; só inverte quando o canal confirma
    if (parecidos(direita, canal.nome) && !parecidos(esquerda, canal.nome)) {
      [esquerda, direita] = [direita, esquerda]
    }
    const confirmado = parecidos(esquerda, canal.nome)
    return saida(esquerda, direita, featuring, confirmado ? 0.95 : 0.85)
  }

  const so = partes[0] || titulo

  // canal "Artista - Topic" é a faixa de arte gerada pelo YouTube: o título
  // já é a música e o canal já é o artista
  if (canal.sufixo === 'topic') return saida(canal.nome, so, featuring, 0.9)

  if (!canal.nome) return saida('', so, featuring, 0.3)

  /* Sobrou o nome do canal como artista. Pode ser o artista mesmo
   * ("Envolver" em "Anitta") ou um vlog — sem separador, a confiança sai
   * dos indícios: bloco de vídeo removido, sufixo de canal de música,
   * duração de música. */
  let c = 0.4
  if (blocos.removeu) c += 0.3
  if (canal.sufixo) c += 0.2
  if (dur >= 90 * 1000 && dur <= 8 * 60 * 1000) c += 0.1
  return saida(canal.nome, so, featuring, Math.min(c, 0.85))
}

module.exports = { normalize, plano, limparCanal, tirarBlocos, tirarFeat }
