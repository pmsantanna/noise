/**
 * Cache de letras em disco, num JSON em `userData`.
 *
 * JSON e não SQLite: são algumas centenas de entradas de poucos KB, lidas
 * uma vez na subida, e o SQLite traria um módulo nativo para compilar por
 * versão do Electron só para isso.
 *
 * Três regras da spec:
 * - a chave é `artista|título|duração arredondada`;
 * - letra encontrada não expira;
 * - "sem letra" também é guardado, mas por 24 h — a comunidade do LRCLIB
 *   pode subir a letra amanhã.
 *
 * "Indisponível" (LRCLIB fora do ar, 429) nunca entra aqui: não é resposta
 * sobre a faixa, é resposta sobre o servidor.
 *
 * O offset manual de cada faixa mora no mesmo arquivo, com a mesma chave,
 * porque corrige justamente a letra que está guardada aqui.
 *
 * A gravação é adiada um segundo e junta as mudanças: pular faixas rápido
 * não vira uma escrita em disco por faixa.
 */

const path = require('path')

const VERSAO = 1
const MAX_ENTRADAS = 3000

function createLyricsStore(opts = {}) {
  const {
    file = null,
    fs = require('fs'),
    now = () => Date.now(),
    saveDelayMs = 1000,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  } = opts

  let dados = null
  let pendente = null

  function carregar() {
    if (dados) return dados
    dados = { version: VERSAO, entries: {}, offsets: {} }
    if (!file) return dados
    try {
      const lido = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (lido && lido.version === VERSAO) {
        dados.entries = lido.entries || {}
        dados.offsets = lido.offsets || {}
      }
    } catch { /* primeira execução, ou arquivo corrompido: começa vazio */ }
    return dados
  }

  function gravarAgora() {
    pendente = null
    if (!file || !dados) return
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(dados))
      // renomear é atômico: um app fechado no meio da escrita não deixa
      // um JSON pela metade no lugar do bom
      fs.renameSync(tmp, file)
    } catch { /* disco somente leitura: segue em memória */ }
  }

  function agendar() {
    if (!file || pendente) return
    pendente = setTimer(gravarAgora, saveDelayMs)
  }

  function podar() {
    const chaves = Object.keys(dados.entries)
    if (chaves.length <= MAX_ENTRADAS) return
    // as mais antigas saem primeiro; offsets ficam, são minúsculos
    chaves
      .sort((a, b) => (dados.entries[a].at || 0) - (dados.entries[b].at || 0))
      .slice(0, chaves.length - MAX_ENTRADAS)
      .forEach((k) => { delete dados.entries[k] })
  }

  return {
    /** `{ lyrics, at, expira? }` ou null (inclusive se o miss expirou). */
    get(key) {
      const d = carregar()
      const e = d.entries[key]
      if (!e) return null
      if (e.expira && now() > e.expira) {
        delete d.entries[key]
        agendar()
        return null
      }
      return e
    },

    /** Guarda um resultado; `ttlMs` só para miss. */
    set(key, lyrics, ttlMs = 0) {
      const d = carregar()
      d.entries[key] = ttlMs > 0
        ? { lyrics, at: now(), expira: now() + ttlMs }
        : { lyrics, at: now() }
      podar()
      agendar()
    },

    delete(key) {
      const d = carregar()
      if (d.entries[key]) { delete d.entries[key]; agendar() }
    },

    getOffset(key) {
      return Number(carregar().offsets[key]) || 0
    },

    setOffset(key, ms) {
      const d = carregar()
      const v = Math.round(Number(ms) || 0)
      if (v === 0) delete d.offsets[key]
      else d.offsets[key] = v
      agendar()
      return v
    },

    /** Grava o que estiver pendente agora (saída do app). */
    flush() {
      if (pendente) { clearTimer(pendente); gravarAgora() }
    },
  }
}

module.exports = { createLyricsStore, MAX_ENTRADAS }
