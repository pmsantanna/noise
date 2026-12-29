/**
 * Configurações do Noise, num JSON em `userData`.
 *
 * O app não tem janela de configurações — o menu do tray faz esse papel —
 * então isto é só a memória do que foi escolhido lá, para sobreviver a um
 * reinício.
 */

const fs = require('fs')
const path = require('path')
const SKINS = require('../shared/skins.json')

const PADRAO = Object.freeze({
  skin: 'cd-case',           // as chaves de shared/skins.json
  showLyrics: true,
  preferredSource: 'auto',   // auto | smtc | spotify-web
  pinnedApp: null,
  ignoredApps: [],
  visibleLines: 3,
  quality: 'auto',           // auto | high | medium | low
  cdVariant: 'holo',         // holo | prata | rosa | opala
  cdInlay: true,
  hintsSeen: 0,              // dica "toque para abrir" some depois de alguns usos
})

const FONTES = ['auto', 'smtc', 'spotify-web']
const QUALIDADES = ['auto', 'high', 'medium', 'low']
const LINHAS = [1, 3, 5]

/** Só o que é conhecido e válido passa; o resto volta ao padrão. */
function sanear(d) {
  const s = { ...PADRAO }
  if (!d || typeof d !== 'object') return s
  // quem usava o orbe, que não existe mais, cai no padrão
  if (Object.hasOwn(SKINS, d.skin)) s.skin = d.skin
  if (typeof d.showLyrics === 'boolean') s.showLyrics = d.showLyrics
  if (FONTES.includes(d.preferredSource)) s.preferredSource = d.preferredSource
  if (typeof d.pinnedApp === 'string' && d.pinnedApp) s.pinnedApp = d.pinnedApp
  if (Array.isArray(d.ignoredApps)) s.ignoredApps = d.ignoredApps.filter((a) => typeof a === 'string')
  if (LINHAS.includes(d.visibleLines)) s.visibleLines = d.visibleLines
  if (QUALIDADES.includes(d.quality)) s.quality = d.quality
  if (Object.hasOwn(SKINS['cd-case'].discs, d.cdVariant)) s.cdVariant = d.cdVariant
  if (typeof d.cdInlay === 'boolean') s.cdInlay = d.cdInlay
  if (Number.isFinite(d.hintsSeen)) s.hintsSeen = Math.max(0, Math.floor(d.hintsSeen))
  return s
}

function createSettings({ file }) {
  let atual = null

  function ler() {
    if (atual) return atual
    try { atual = sanear(JSON.parse(fs.readFileSync(file, 'utf8'))) } catch { atual = sanear(null) }
    return atual
  }

  function gravar() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(atual, null, 2))
    } catch { /* disco somente leitura: segue em memória */ }
  }

  return {
    get: () => ({ ...ler() }),
    set(parcial) {
      atual = sanear({ ...ler(), ...parcial })
      gravar()
      return { ...atual }
    },
  }
}

/**
 * Leva configurações e cache da pasta antiga para a nova.
 *
 * O `userData` sai do nome do app, e o app mudou de nome: sem isto, quem
 * atualiza perderia o token do Spotify, o cache de letras e os offsets.
 * Copia (não move) e só o que ainda não existe no destino — rodar duas
 * vezes não estraga nada, e a pasta antiga fica como estava.
 */
function migrarPasta(origem, destino, nomes) {
  const copiados = []
  if (!origem || !destino || path.resolve(origem) === path.resolve(destino)) return copiados
  for (const nome of nomes) {
    const de = path.join(origem, nome)
    const para = path.join(destino, nome)
    try {
      if (!fs.existsSync(de) || fs.existsSync(para)) continue
      fs.mkdirSync(destino, { recursive: true })
      fs.copyFileSync(de, para)
      copiados.push(nome)
    } catch { /* um arquivo que não copia não impede os outros */ }
  }
  return copiados
}

module.exports = { createSettings, sanear, migrarPasta, PADRAO }
