/**
 * Letras sincronizadas, do LRCLIB.
 *
 * Escolhido por ser aberto de verdade: sem chave, sem cadastro, sem cota
 * publicada, e devolve LRC com marcação de tempo — que é o que a sincronia
 * precisa. O Musixmatch, que o próprio Spotify usa, tem plano gratuito que
 * entrega só um trecho da letra e proíbe exibição sincronizada.
 *
 * Aqui fica só a parte pura — ler LRC e escolher o candidato certo. A
 * conversa com o LRCLIB, com retry e cache, mora em lyricsClient.js; o
 * cache em disco, em lyricsStore.js.
 */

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
    for (const tMs of marcas) linhas.push({ tMs, text: texto1 })
  }

  linhas.sort((a, b) => a.tMs - b.tMs)
  return linhas
}

/**
 * Reduz um título ao que sobrevive entre catálogos.
 *
 * O mesmo disco aparece no Spotify e no LRCLIB com sufixos diferentes —
 * remaster, edição de aniversário, "feat." posto no título em vez do
 * campo de artista. Nada disso muda a letra, então tudo cai fora antes de
 * comparar; ficasse, a busca erraria por causa de um "- 2011 Remaster".
 * Depois, minúsculas, sem acento e sem pontuação, como pede a spec.
 */
function normalise(s) {
  return (s || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\((?:feat|ft|with|part)\.?[^)]*\)/g, ' ')
    .replace(/[-–—]\s*(?:\d{4}\s*)?(?:remaster|remastered|radio edit|single version|album version|mono|stereo|live|deluxe|bonus)[^-–—]*$/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Jaro-Winkler: 1 é igual, 0 é nada em comum.
 *
 * Escolhido no lugar da distância de edição porque premia o começo igual —
 * e é no começo que dois catálogos concordam; a diferença costuma estar
 * no rabo ("Get Lucky" e "Get Lucky (Radio Edit)").
 */
function jaroWinkler(a, b) {
  if (a === b) return a ? 1 : 0
  if (!a || !b) return 0

  const janela = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1)
  const casouA = new Array(a.length).fill(false)
  const casouB = new Array(b.length).fill(false)

  let m = 0
  for (let i = 0; i < a.length; i++) {
    const de = Math.max(0, i - janela)
    const ate = Math.min(b.length - 1, i + janela)
    for (let j = de; j <= ate; j++) {
      if (casouB[j] || a[i] !== b[j]) continue
      casouA[i] = casouB[j] = true
      m++
      break
    }
  }
  if (m === 0) return 0

  let trocas = 0
  let k = 0
  for (let i = 0; i < a.length; i++) {
    if (!casouA[i]) continue
    while (!casouB[k]) k++
    if (a[i] !== b[k]) trocas++
    k++
  }

  const jaro = (m / a.length + m / b.length + (m - trocas / 2) / m) / 3
  let prefixo = 0
  while (prefixo < 4 && a[prefixo] === b[prefixo]) prefixo++
  return jaro + prefixo * 0.1 * (1 - jaro)
}

function parecido(a, b) {
  return jaroWinkler(normalise(a), normalise(b))
}

/**
 * Artista contra artista, tolerando lista.
 *
 * "Daft Punk, Pharrell Williams" de um lado e "Daft Punk" do outro é o
 * mesmo artista para a letra. Vale a melhor comparação entre a lista
 * inteira e cada nome dela.
 */
function parecidoArtista(a, b) {
  const nomes = (s) => [s, ...String(s || '').split(/\s*(?:,|&|;|\/|\bfeat\.?|\bft\.?|\bx\b|\be\b|\band\b)\s*/i)]
    .map((n) => (n || '').trim())
    .filter(Boolean)
  let melhor = 0
  for (const x of nomes(a)) for (const y of nomes(b)) melhor = Math.max(melhor, parecido(x, y))
  return melhor
}

const LIMIAR = 0.85

/**
 * Escolhe o melhor candidato de uma busca no LRCLIB.
 *
 * A duração corta primeiro: título e artista variam de grafia entre
 * catálogos, mas a mesma gravação dura o mesmo tempo nos dois. Mais de
 * 5 s de diferença é outra gravação — ao vivo, versão estendida — e a
 * letra sincronizada dela não serve, mesmo com o título idêntico. Até
 * 2 s é casamento forte; até 5 s, aceitável.
 *
 * Título e artista precisam passar de 0.85 em Jaro-Winkler, cada um.
 *
 * Ordem: faixa de duração (forte antes de aceitável), depois quem tem
 * letra sincronizada (o desempate da spec), depois a semelhança.
 *
 * Sem duração do lado de cá — app que não publica linha do tempo — o corte
 * de duração não tem como acontecer e só a semelhança decide.
 */
function pickBest(resultados, alvo) {
  if (!Array.isArray(resultados)) return null
  const temDuracao = Number(alvo.durationMs) > 0

  const pontuados = []
  for (const r of resultados) {
    if (!r || !(r.syncedLyrics || r.plainLyrics || r.instrumental)) continue
    const titulo = parecido(r.trackName, alvo.title)
    const artista = parecidoArtista(r.artistName, alvo.artist)
    if (titulo < LIMIAR || artista < LIMIAR) continue

    let faixa = 0
    if (temDuracao) {
      const dif = Math.abs((Number(r.duration) || 0) * 1000 - alvo.durationMs) / 1000
      if (dif > 5) continue
      faixa = dif <= 2 ? 2 : 1
    }
    pontuados.push({ r, faixa, sync: r.syncedLyrics ? 1 : 0, sim: (titulo + artista) / 2 })
  }

  pontuados.sort((a, b) => (b.faixa - a.faixa) || (b.sync - a.sync) || (b.sim - a.sim))
  return pontuados.length ? pontuados[0].r : null
}

module.exports = { parseLrc, normalise, jaroWinkler, parecido, parecidoArtista, pickBest }
