/**
 * Um fetch só para o processo principal.
 *
 * O `fetch` global do Node — undici — tem pilha de rede própria: não lê o
 * proxy do sistema e confia apenas na lista de certificados compilada
 * dentro do Node. Numa máquina atrás de proxy corporativo, ou com
 * antivírus que abre o TLS para inspecionar, todo pedido morre antes de
 * sair, sempre com a mesma mensagem: "fetch failed". É o TypeError
 * genérico do undici para conexão que nem chegou a se estabelecer, e ele
 * some com o motivo de verdade dentro de `cause`.
 *
 * `net.fetch` sai pelo Chromium: mesmo proxy que o navegador embutido usa,
 * mesmas raízes confiáveis do sistema operacional — que é justamente onde
 * o certificado do interceptador foi instalado.
 *
 * Ainda assim os dois caminhos falham por motivos opostos (o Chromium
 * respeita uma configuração de proxy quebrada que o Node ignoraria), então
 * a segunda pilha entra como reserva e, se as duas caírem, o erro conta as
 * duas razões em vez de uma.
 */

const { net } = require('electron')

/**
 * Achata a corrente de `cause` numa frase.
 *
 * Sem isto sobra "fetch failed" — a camada de cima do undici. O código
 * que interessa (ENOTFOUND, ECONNREFUSED, UNABLE_TO_VERIFY_LEAF_SIGNATURE,
 * ETIMEDOUT) mora um ou dois níveis abaixo.
 */
function motivo(e) {
  const partes = []
  const vistos = new Set()
  let atual = e
  while (atual && typeof atual === 'object' && !vistos.has(atual)) {
    vistos.add(atual)
    const txt = atual.code || atual.message
    if (txt && !partes.includes(txt)) partes.push(txt)
    atual = atual.cause
  }
  return partes.join(': ') || String(e)
}

/** O corpo precisa ser reaproveitável: com reserva, ele é enviado duas vezes. */
function normalizarCorpo(opts) {
  if (opts && opts.body && typeof opts.body !== 'string') {
    return { ...opts, body: String(opts.body) }
  }
  return opts || {}
}

async function buscar(url, opts) {
  const init = normalizarCorpo(opts)
  const razoes = []

  if (net && typeof net.fetch === 'function') {
    try {
      return await net.fetch(url, init)
    } catch (e) {
      razoes.push(`chromium ${motivo(e)}`)
    }
  }

  try {
    return await globalThis.fetch(url, init)
  } catch (e) {
    razoes.push(`node ${motivo(e)}`)
  }

  throw new Error(`sem rede (${razoes.join(' / ')})`)
}

/**
 * O corpo de um erro HTTP, curto.
 *
 * O Spotify devolve o motivo dentro do JSON — `invalid_grant`,
 * `invalid_client` — e um "token 400" seco não diz qual dos dois foi.
 */
async function detalhe(resp) {
  try {
    const txt = (await resp.text()).trim()
    if (!txt) return ''
    try {
      const d = JSON.parse(txt)
      const e = d.error
      const msg = d.error_description || (e && e.message) || (typeof e === 'string' ? e : '')
      if (msg) return ` ${msg}`
    } catch { /* não era JSON */ }
    return ` ${txt.slice(0, 200)}`
  } catch {
    return ''
  }
}

module.exports = { buscar, detalhe, motivo }
