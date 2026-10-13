/**
 * De onde a música vem, em termos de gente.
 *
 * O SMTC identifica cada sessão pelo AppUserModelID do aplicativo, que é
 * qualquer coisa: `Spotify.exe`, `Chrome`, `MSEdge`, ou o nome de pacote
 * inteiro de um app da loja — `AppleInc.AppleMusicWin_nzyj5cx40ttqa!App`.
 * Aqui isso vira três coisas estáveis: uma chave para comparar (fixar e
 * ignorar app), um rótulo para o menu e um tipo para o ícone.
 *
 * O sidecar acrescenta `#n` ao id de sessão para separar abas do mesmo
 * navegador; a chave do app ignora esse sufixo de propósito, porque fixar
 * "Chrome" vale para todas as abas.
 */

const CONHECIDOS = [
  { re: /spotify/i, kind: 'spotify', label: 'Spotify' },
  { re: /msedge|microsoftedge/i, kind: 'browser', label: 'Edge' },
  { re: /chrome|chromium/i, kind: 'browser', label: 'Chrome' },
  { re: /firefox/i, kind: 'browser', label: 'Firefox' },
  { re: /opera/i, kind: 'browser', label: 'Opera' },
  { re: /brave/i, kind: 'browser', label: 'Brave' },
  { re: /vivaldi/i, kind: 'browser', label: 'Vivaldi' },
  { re: /thebrowsercompany|\barc\b/i, kind: 'browser', label: 'Arc' },
  { re: /vlc/i, kind: 'vlc', label: 'VLC' },
  { re: /applemusic|itunes/i, kind: 'apple-music', label: 'Apple Music' },
  { re: /deezer/i, kind: 'deezer', label: 'Deezer' },
  { re: /tidal/i, kind: 'tidal', label: 'Tidal' },
  { re: /zunemusic|groove|media ?player/i, kind: 'player', label: 'Media Player' },
  { re: /foobar/i, kind: 'player', label: 'foobar2000' },
  { re: /musicbee/i, kind: 'player', label: 'MusicBee' },
  { re: /discord/i, kind: 'other', label: 'Discord' },
  { re: /teams/i, kind: 'other', label: 'Teams' },
]

/** Chave estável do aplicativo: minúsculas, sem `.exe`, sem sufixo de pacote. */
function appKey(app) {
  let s = String(app || '').trim()
  s = s.replace(/#\d+$/, '')            // aba do navegador (sidecar)
  s = s.replace(/!.*$/, '')             // ponto de entrada do pacote da loja
  s = s.replace(/_[a-z0-9]{13}$/i, '')  // hash do publicador do pacote
  s = s.replace(/\.exe$/i, '')
  return s.toLowerCase()
}

function appInfo(app) {
  const key = appKey(app)
  const achado = CONHECIDOS.find((c) => c.re.test(key))
  if (achado) return { key, kind: achado.kind, label: achado.label }
  // o que sobrou do AUMID ainda é o melhor rótulo que dá para ter
  const nome = key.split(/[.\\/]/).filter(Boolean).pop() || key || 'App'
  return { key, kind: 'other', label: nome.charAt(0).toUpperCase() + nome.slice(1) }
}

function isBrowser(app) {
  return appInfo(app).kind === 'browser'
}

module.exports = { appKey, appInfo, isBrowser }
