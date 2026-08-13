/**
 * Letras sincronizadas, do LRCLIB.
 *
 * Escolhido por ser aberto de verdade: sem chave, sem cadastro, sem cota
 * publicada, e devolve LRC com marcação de tempo — que é o que a sincronia
 * precisa. O Musixmatch, que o próprio Spotify usa, tem plano gratuito que
 * entrega só um trecho da letra e proíbe exibição sincronizada.
 *
 * O pedido leva User-Agent identificando o app, que é o que o LRCLIB pede
 * de quem consome.
 */

const { buscar } = require('./rede')

const AGENTE = 'ruido/2.0 (https://github.com/pmsantanna/noise)'
const BASE = 'https://lrclib.net/api'

/**
 * Converte LRC em linhas com tempo.
 *
 * O formato marca cada linha com um ou mais carimbos — `[01:23.45]` — e a
 * mesma linha pode ter vários quando o texto se repete na música. Por isso
 * cada carimbo vira uma entrada própria, e a ordenação vem depois: no
 * arquivo eles aparecem agrupados por texto, não por tempo.
 *
 * Linhas sem carimbo são metadados do cabeçalho (`[ar:]`, `[ti:]`) e caem
 * fora sozinhas, porque não casam com o padrão de tempo.
 */
function parseLrc(texto) {
  if (!texto) return []

  const carimbo = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g
  const linhas = []

  for (const bruta of texto.split(/\r?\n/)) {
    carimbo.lastIndex = 0
    const marcas = []
    let m
    while ((m = carimbo.exec(bruta)) !== null) {
      const min = Number(m[1])
      const seg = Number(m[2])
      // o campo de fração pode vir com 1, 2 ou 3 dígitos e cada um vale
      // uma escala diferente: .5 é meio segundo, .05 é cinco centésimos
      const fracao = m[3] ? Number(m[3]) / Math.pow(10, m[3].length) : 0
      marcas.push(Math.round((min * 60 + seg + fracao) * 1000))
    }
    if (marcas.length === 0) continue

    const texto1 = bruta.replace(carimbo, '').trim()
    for (const t of marcas) linhas.push({ t, text: texto1 })
  }

  linhas.sort((a, b) => a.t - b.t)
  return linhas
}

/**
 * Reduz um título ao que sobrevive entre catálogos.
 *
 * O mesmo disco aparece no Spotify e no LRCLIB com sufixos diferentes —
 * remaster, edição de aniversário, "feat." posto no título em vez do
 * campo de artista. Nada disso muda a letra, então tudo cai fora antes de
 * comparar; ficasse, a busca erraria por causa de um "- 2011 Remaster".
 */
function normalise(s) {
  return (s || '')
    .toLowerCase()
    .replace(/\((?:feat|ft|with)\.?[^)]*\)/g, ' ')
    .replace(/[-–—]\s*(?:\d{4}\s*)?(?:remaster|remastered|radio edit|single version|album version|mono|stereo|live|deluxe|bonus)[^-–—]*$/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Distância de edição, para tolerar diferença de grafia entre catálogos. */
function distancia(a, b) {
  if (a === b) return 0
  const m = a.length
  const n = b.length
  if (m === 0 || n === 0) return Math.max(m, n)

  let ant = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        ant[j] + 1,
        cur[j - 1] + 1,
        ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    ant = cur
  }
  return ant[n]
}

function parecido(a, b) {
  const na = normalise(a)
  const nb = normalise(b)
  if (!na || !nb) return 0
  const d = distancia(na, nb)
  return 1 - d / Math.max(na.length, nb.length)
}

/**
 * Escolhe o melhor candidato de uma busca.
 *
 * A duração é o critério mais forte, e de longe: título e artista variam
 * de grafia entre catálogos, mas a mesma gravação dura o mesmo tempo nos
 * dois. Um resultado que erra a duração por mais de cinco segundos é outra
 * gravação — ao vivo, versão estendida, edição de rádio — e a letra
 * sincronizada dela não serve, mesmo que o título bata exatamente.
 *
 * Só depois desse corte é que a semelhança de texto desempata.
 */
function pickBest(resultados, alvo) {
  if (!Array.isArray(resultados)) return null

  // a fonte local nem sempre sabe a duração — o SMTC do Windows só a
  // publica se o aplicativo preencheu a linha do tempo. Sem ela o filtro
  // de duração reprovaria todo mundo, então ele sai e a exigência de
  // semelhança sobe para compensar o critério que se perdeu
  const temDuracao = Number(alvo.durationMs) > 0

  const pontuados = resultados
    .filter((r) => r && r.syncedLyrics)
    .map((r) => {
      const dur = Math.abs((r.duration || 0) * 1000 - alvo.durationMs) / 1000
      return {
        r,
        dur,
        score: parecido(r.trackName, alvo.title) * 0.6
             + parecido(r.artistName, alvo.artist) * 0.4,
      }
    })
    .filter((p) => !temDuracao || p.dur <= 5)
    .sort((a, b) => (b.score - a.score) || (a.dur - b.dur))

  const melhor = pontuados[0]
  return melhor && melhor.score > (temDuracao ? 0.55 : 0.85) ? melhor.r : null
}

async function pedir(url) {
  const resp = await buscar(url, { headers: { 'User-Agent': AGENTE } })
  if (resp.status === 404) return null
  if (!resp.ok) throw new Error(`LRCLIB ${resp.status}`)
  return resp.json()
}

/**
 * Busca a letra sincronizada de uma faixa.
 *
 * Duas tentativas. A consulta exata casa assinatura completa — título,
 * artista, álbum e duração — e é a que devolve a gravação certa quando os
 * catálogos concordam. Quando não concordam, ela dá 404 e aí vale a busca
 * por texto, com os candidatos filtrados por duração.
 */
async function fetchLyrics({ title, artist, album, durationMs }) {
  const q = new URLSearchParams({
    track_name: title,
    artist_name: artist,
    album_name: album || '',
  })
  // duração zero não é duração: mandada assim, a consulta exata erraria
  // por definição em vez de simplesmente não ser levada em conta
  if (Number(durationMs) > 0) q.set('duration', String(Math.round(durationMs / 1000)))

  const exato = await pedir(`${BASE}/get?${q}`)
  if (exato && exato.syncedLyrics) {
    return { lines: parseLrc(exato.syncedLyrics), source: 'exact', plain: false }
  }

  const busca = await pedir(`${BASE}/search?${new URLSearchParams({
    track_name: title,
    artist_name: artist,
  })}`)

  const achado = pickBest(busca, { title, artist, durationMs })
  if (achado) {
    return { lines: parseLrc(achado.syncedLyrics), source: 'search', plain: false }
  }

  // sem sincronia: melhor dizer que não há do que rolar texto fora de hora
  if (exato && exato.plainLyrics) return { lines: [], source: 'plain', plain: true }
  return { lines: [], source: 'none', plain: false }
}

module.exports = { parseLrc, normalise, parecido, pickBest, fetchLyrics }
