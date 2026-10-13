/**
 * O que está tocando agora, pela API oficial do Spotify.
 *
 * Esta é a parte fácil, ao contrário do que costuma parecer: existe
 * endpoint oficial, é gratuito, e devolve `progress_ms` junto com a faixa
 * — que é exatamente o relógio de que a sincronia precisa. Sem ele
 * sobraria reconhecer o áudio pelo microfone, que é outro problema
 * inteiro.
 *
 * A autorização é Authorization Code + PKCE. PKCE existe justamente para
 * aplicativos que rodam na máquina do usuário: sem segredo de cliente,
 * porque um segredo embutido num app instalado não é segredo nenhum.
 */

const crypto = require('crypto')
const http = require('http')
const fs = require('fs')
const path = require('path')
const { shell, app } = require('electron')
const { buscar, detalhe } = require('./rede')

const PORTA = 8888
const REDIRECT = `http://127.0.0.1:${PORTA}/callback`
const ESCOPO = 'user-read-currently-playing user-read-playback-state'

let estado = null   // { accessToken, refreshToken, expiraEm }

function arquivo() {
  return path.join(app.getPath('userData'), 'spotify.json')
}

/**
 * O Client ID vem do usuário, não do código.
 *
 * Cada pessoa registra o próprio app no painel do Spotify. Distribuir um
 * ID compartilhado juntaria todo mundo na mesma cota e, pior, permitiria
 * que qualquer um o revogasse para todos.
 */
function clientId() {
  if (process.env.SPOTIFY_CLIENT_ID) return process.env.SPOTIFY_CLIENT_ID
  try {
    return JSON.parse(fs.readFileSync(arquivo(), 'utf8')).clientId || null
  } catch {
    return null
  }
}

function carregar() {
  try {
    const d = JSON.parse(fs.readFileSync(arquivo(), 'utf8'))
    if (d.refreshToken) estado = { ...d, accessToken: null, expiraEm: 0 }
  } catch { /* primeira execução */ }
}

function guardar() {
  try {
    const antes = (() => { try { return JSON.parse(fs.readFileSync(arquivo(), 'utf8')) } catch { return {} } })()
    fs.writeFileSync(arquivo(), JSON.stringify({
      ...antes,
      refreshToken: estado && estado.refreshToken,
    }, null, 2))
  } catch { /* disco somente leitura: segue em memória */ }
}

const base64url = (b) => b.toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/**
 * Abre o consentimento no navegador do sistema e espera o retorno.
 *
 * O navegador do sistema, e não uma janela do Electron, porque ali a
 * pessoa já está logada e consegue ver a barra de endereço — é onde dá
 * para conferir que a senha está sendo digitada no domínio do Spotify e
 * não numa tela que o app desenhou.
 */
function authorize() {
  const id = clientId()
  if (!id) return Promise.reject(new Error('sem Client ID'))

  const verifier = base64url(crypto.randomBytes(48))
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
  const anti = base64url(crypto.randomBytes(16))

  return new Promise((resolve, reject) => {
    const servidor = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${PORTA}`)
      if (url.pathname !== '/callback') { res.writeHead(404).end(); return }

      const responder = (txt) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<meta charset="utf-8"><body style="font:14px system-ui;background:#0b0c0e;color:#dce6ea;padding:3rem">${txt}</body>`)
      }

      if (url.searchParams.get('state') !== anti) {
        responder('Estado não confere. Tente de novo pelo menu.')
        servidor.close(); reject(new Error('state divergente')); return
      }
      const code = url.searchParams.get('code')
      if (!code) {
        responder('Autorização negada.')
        servidor.close(); reject(new Error('sem code')); return
      }

      try {
        await trocarCodigo(code, verifier, id)
        responder('Pronto. Pode fechar esta aba e voltar ao Noise.')
        servidor.close(); resolve(true)
      } catch (e) {
        // o motivo vai para a aba também: quem está olhando é esta página,
        // não a janela do app, e um "falhou" sem motivo não dá o que fazer
        const razao = String((e && e.message) || e)
        responder(`Falhou ao trocar o código.<br><br><code style="opacity:.7">${
          razao.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))
        }</code>`)
        servidor.close(); reject(e)
      }
    })

    servidor.on('error', reject)
    servidor.listen(PORTA, '127.0.0.1', () => {
      const q = new URLSearchParams({
        client_id: id,
        response_type: 'code',
        redirect_uri: REDIRECT,
        scope: ESCOPO,
        code_challenge_method: 'S256',
        code_challenge: challenge,
        state: anti,
      })
      shell.openExternal(`https://accounts.spotify.com/authorize?${q}`)
    })

    // não deixa o servidor aberto para sempre se a pessoa desistir
    setTimeout(() => { try { servidor.close() } catch {} }, 5 * 60 * 1000)
  })
}

async function trocarCodigo(code, verifier, id) {
  const resp = await buscar('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: id,
      code_verifier: verifier,
    }),
  })
  if (!resp.ok) throw new Error(`token ${resp.status}${await detalhe(resp)}`)
  const d = await resp.json()
  estado = {
    accessToken: d.access_token,
    refreshToken: d.refresh_token,
    expiraEm: Date.now() + d.expires_in * 1000,
  }
  guardar()
}

async function renovar() {
  const id = clientId()
  if (!id || !estado || !estado.refreshToken) return false

  const resp = await buscar('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: estado.refreshToken,
      client_id: id,
    }),
  })
  // 400 com invalid_grant é autorização revogada: o refresh não volta a
  // valer sozinho, então some com ele e a tela pede para conectar de novo
  if (resp.status === 400) {
    estado = null
    guardar()
    return false
  }
  if (!resp.ok) return false

  const d = await resp.json()
  estado.accessToken = d.access_token
  estado.expiraEm = Date.now() + d.expires_in * 1000
  // o Spotify pode devolver um refresh novo; quando devolve, o antigo morre
  if (d.refresh_token) { estado.refreshToken = d.refresh_token; guardar() }
  return true
}

function connected() {
  return Boolean(clientId() && estado && estado.refreshToken)
}

/**
 * A faixa tocando agora, ou null.
 *
 * `at` guarda o instante em que a leitura foi feita. É o que permite ao
 * renderer manter o próprio relógio entre uma consulta e outra em vez de
 * pedir a posição sessenta vezes por segundo.
 */
async function nowPlaying() {
  if (!connected()) return null
  if (!estado.accessToken || Date.now() > estado.expiraEm - 30000) {
    if (!(await renovar())) return null
  }

  const resp = await buscar(
    'https://api.spotify.com/v1/me/player/currently-playing?additional_types=track',
    { headers: { Authorization: `Bearer ${estado.accessToken}` } }
  )

  if (resp.status === 204) return { playing: false, track: null }   // nada tocando
  if (resp.status === 401) { estado.accessToken = null; return null }
  if (!resp.ok) return null

  const d = await resp.json()
  const item = d && d.item
  if (!item) return { playing: false, track: null }

  // a menor capa que ainda passa de 64 px: o ícone da faixa é pequeno,
  // e o encarte do CD Case aguenta bem 300 px
  const capas = ((item.album && item.album.images) || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0))
  const capa = capas.find((i) => (i.width || 0) >= 256) || capas[capas.length - 1]

  return {
    playing: Boolean(d.is_playing),
    at: Date.now(),
    progressMs: d.progress_ms || 0,
    track: {
      id: item.id,
      title: item.name,
      artist: (item.artists || []).map((a) => a.name).join(', '),
      album: item.album && item.album.name,
      durationMs: item.duration_ms,
      artworkUrl: capa ? capa.url : null,
    },
  }
}

module.exports = { authorize, nowPlaying, connected, clientId, REDIRECT, PORTA }
