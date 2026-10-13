/**
 * O que o aplicativo de desktop do Spotify está tocando no macOS.
 *
 * No Windows quem lê o sistema é o sidecar do SMTC (sidecar/Program.cs,
 * supervisionado por smtc.js), que enxerga qualquer player. Aqui sobra o
 * macOS, que a spec deixa de fora do now playing universal mas que o app
 * já atendia: o dicionário AppleScript do Spotify, que responde `player
 * position` com precisão de fração de segundo. Um processo por consulta,
 * porque `osascript` sobe em poucas dezenas de milissegundos.
 *
 * Linux: fica de fora de propósito. O Spotify publica MPRIS, mas com
 * `Position` fixo em zero há anos — dá para saber a faixa e não o instante,
 * e letra sincronizada sem instante não é letra sincronizada.
 */

const { spawn } = require('child_process')

/* --------------------------------------------------------------------
 * macOS
 * ------------------------------------------------------------------ */

/**
 * `is running` primeiro, e por fora do bloco `tell`: mencionar o app
 * dentro de um `tell` já basta para o macOS abri-lo. Um visualizador de
 * áudio que abre o Spotify sozinho ao trocar de pele seria uma surpresa
 * desagradável.
 *
 * `duration` do dicionário do Spotify vem em milissegundos e `player
 * position` em segundos — a inconsistência é deles, a conversão é aqui.
 */
const OSA = `
if application "Spotify" is running then
  tell application "Spotify"
    set e to player state as text
    set p to player position
    set f to current track
    return e & "\\t" & p & "\\t" & (id of f) & "\\t" & (name of f) & "\\t" & (artist of f) & "\\t" & (album of f) & "\\t" & (duration of f)
  end tell
else
  return ""
end if
`

function lerMac() {
  return new Promise((resolve) => {
    const p = spawn('osascript', ['-e', OSA], { stdio: ['ignore', 'pipe', 'pipe'] })
    let saida = ''
    p.stdout.on('data', (b) => { saida += b.toString('utf8') })
    p.on('error', () => resolve(null))
    p.on('close', () => {
      const campos = saida.trim().split('\t')
      if (campos.length < 7) { resolve(null); return }
      const [estado, pos, id, title, artist, album, dur] = campos
      if (!title) { resolve(null); return }
      resolve({
        title, artist, album, id,
        playing: estado === 'playing',
        positionMs: Math.round(Number(pos) * 1000),
        durationMs: Math.round(Number(dur)),
        updatedAt: Date.now(),
      })
    })
    // a primeira execução abre o pedido de permissão de automação; se
    // ninguém responder, não vale prender o laço da letra esperando
    setTimeout(() => { try { p.kill() } catch {} }, 4000)
  })
}

/* --------------------------------------------------------------------
 * comum
 * ------------------------------------------------------------------ */

function disponivel() {
  return process.platform === 'darwin'
}

/**
 * A faixa tocando agora no Spotify do macOS, ou null — no mesmo formato
 * da leitura pela Web API, de propósito: quem consome não precisa saber
 * de onde veio.
 */
async function nowPlaying() {
  if (!disponivel()) return null
  const d = await lerMac()
  if (!d || !d.title) return null
  return {
    playing: Boolean(d.playing),
    at: d.updatedAt,
    progressMs: d.positionMs || 0,
    track: {
      id: d.id,
      title: d.title,
      artist: d.artist || '',
      album: d.album || '',
      durationMs: d.durationMs || 0,
    },
  }
}

module.exports = { nowPlaying, disponivel }
