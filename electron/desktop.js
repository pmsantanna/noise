/**
 * O que o aplicativo de desktop do Spotify está tocando, lido do sistema
 * operacional em vez da API.
 *
 * A API web só enxerga o que o Spotify Connect publica, e o cliente de
 * desktop tem um histórico longo de não publicar: a consulta volta 204 sem
 * conteúdo enquanto o app da barra de tarefas toca normalmente. É problema
 * do lado deles, e não há o que ajustar por aqui — a única saída é não
 * perguntar ao Connect.
 *
 * Todo sistema já sabe o que está tocando, porque é o que desenha o
 * controle de mídia do próprio sistema — aquele painel com capa, título e
 * barra de progresso. Essa informação é local, não precisa de autorização,
 * não tem cota, não passa pela rede e chega sem atraso. É melhor que a API
 * em todos os aspectos que importam aqui; a API fica de reserva para
 * quando a fonte local não existe.
 *
 * Windows: SMTC (`Windows.Media.Control`), lido por um PowerShell que fica
 * de pé imprimindo uma linha de JSON por vez — abrir um PowerShell por
 * consulta custaria meio segundo de processo a cada três segundos.
 *
 * macOS: o dicionário AppleScript do Spotify, que responde `player
 * position` com precisão de fração de segundo. Um processo por consulta,
 * porque `osascript` sobe em poucas dezenas de milissegundos.
 *
 * Linux: fica de fora de propósito. O Spotify publica MPRIS, mas com
 * `Position` fixo em zero há anos — dá para saber a faixa e não o instante,
 * e letra sincronizada sem instante não é letra sincronizada.
 */

const { spawn } = require('child_process')

/* --------------------------------------------------------------------
 * Windows
 * ------------------------------------------------------------------ */

/**
 * O laço que fica de pé do lado do PowerShell.
 *
 * `Await` existe porque o WinRT devolve `IAsyncOperation` e o PowerShell 5
 * não sabe esperar por isso sozinho: o jeito conhecido é achar o `AsTask`
 * genérico por reflexão e fechar o tipo na mão.
 *
 * A saída sai por `[Console]::Out` com codificação fixada em UTF-8, senão
 * a página de código do console come os acentos — e boa parte do catálogo
 * que interessa aqui tem acento no título.
 */
const PS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1'
})[0]

function Await($op, $tipo) {
  $t = $asTaskGeneric.MakeGenericMethod($tipo).Invoke($null, @($op))
  $t.Wait(-1) | Out-Null
  $t.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
$tipoGerente = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$tipoProps   = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$gerente = Await ($tipoGerente::RequestAsync()) $tipoGerente

while ($true) {
  $linha = '{}'
  try {
    $sessao = $null
    foreach ($s in $gerente.GetSessions()) {
      if ($s.SourceAppUserModelId -match 'Spotify') { $sessao = $s; break }
    }
    if ($sessao -ne $null) {
      $p = Await ($sessao.TryGetMediaPropertiesAsync()) $tipoProps
      $t = $sessao.GetTimelineProperties()
      $i = $sessao.GetPlaybackInfo()
      $linha = [ordered]@{
        title      = [string]$p.Title
        artist     = [string]$p.Artist
        album      = [string]$p.AlbumTitle
        playing    = ($i.PlaybackStatus -eq 4)
        positionMs = [int64]$t.Position.TotalMilliseconds
        durationMs = [int64](($t.EndTime - $t.StartTime).TotalMilliseconds)
        updatedAt  = [int64]$t.LastUpdatedTime.ToUnixTimeMilliseconds()
      } | ConvertTo-Json -Compress
    }
  } catch { $linha = '{}' }
  [Console]::Out.WriteLine($linha)
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 900
}
`

let proc = null
let ultimo = null          // a última linha entendida, ou null
let falhaWin = null
let primeira = null        // resolve quando a primeira linha chega

function ligarWindows() {
  if (proc) return
  // subir o PowerShell e carregar os tipos do WinRT leva um instante; sem
  // esperar por ele, a primeira consulta veria vazio e a tela anunciaria
  // "nada tocando" até o laço acordar de novo, oito segundos depois
  let avisar
  primeira = new Promise((r) => { avisar = r })

  // -EncodedCommand evita a briga de aspas entre cmd.exe e PowerShell: o
  // script vai inteiro em base64 de UTF-16LE, que é o que ele espera
  const b64 = Buffer.from(PS, 'utf16le').toString('base64')
  proc = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', b64,
  ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })

  let resto = ''
  proc.stdout.on('data', (b) => {
    resto += b.toString('utf8')
    let corte
    while ((corte = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, corte).trim()
      resto = resto.slice(corte + 1)
      if (!linha) continue
      try {
        const d = JSON.parse(linha)
        ultimo = d && d.title ? d : null
        falhaWin = null
        if (avisar) { avisar(); avisar = null }
      } catch { /* linha truncada: a próxima vem inteira */ }
    }
  })

  // o PowerShell reclama pelo stderr antes de morrer; guardar a primeira
  // reclamação é o que separa "nada tocando" de "não consegui nem subir"
  proc.stderr.on('data', (b) => {
    const txt = b.toString('utf8').trim()
    if (txt && !falhaWin) falhaWin = txt.split('\n')[0].slice(0, 200)
  })

  const encerrar = () => {
    proc = null
    ultimo = null
    if (avisar) { avisar(); avisar = null }
  }
  proc.on('error', (e) => { falhaWin = String(e.message || e); encerrar() })
  proc.on('exit', encerrar)

  // teto para a espera: um PowerShell que sobe e fica mudo não pode
  // segurar o laço da letra
  setTimeout(() => { if (avisar) { avisar(); avisar = null } }, 3000)
}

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
  return process.platform === 'win32' || process.platform === 'darwin'
}

/** Sem id de verdade no Windows; a chave só precisa ser estável por faixa. */
function identidade(d) {
  return d.id || `local:${(d.artist || '').toLowerCase()}|${(d.title || '').toLowerCase()}`
}

/**
 * A faixa tocando agora no aplicativo de desktop, ou null.
 *
 * Mesmo formato que a leitura pela API, de propósito: quem consome não
 * precisa saber de onde veio.
 *
 * A posição é extrapolada a partir do instante em que o sistema a
 * publicou. No Windows isso não é um detalhe: o SMTC só é atualizado
 * quando algo muda — pausa, busca, troca de faixa — então `Position`
 * sozinho fica velho de vários segundos, e é `LastUpdatedTime` que diz
 * desde quando.
 */
async function nowPlaying() {
  if (!disponivel()) return null

  let d = null
  if (process.platform === 'win32') {
    const novo = !proc
    ligarWindows()
    if (novo && primeira) await primeira
    d = ultimo
  } else {
    d = await lerMac()
  }
  if (!d || !d.title) return null

  /* Nem todo aplicativo preenche a linha do tempo. Quando o SMTC não tem
   * o que dizer, `LastUpdatedTime` vem como `DateTimeOffset.MinValue` —
   * que vira um carimbo de 1601 e uma extrapolação de séculos, fixando a
   * letra no fim da música. Só conta o carimbo se ele for recente de
   * verdade; fora disso a posição vale como veio. */
  const idade = Date.now() - d.updatedAt
  const confiavel = Number.isFinite(idade) && idade >= -60000 && idade < 3600000
  const decorrido = d.playing && confiavel ? Math.max(0, idade) : 0

  const bruto = (d.positionMs || 0) + decorrido
  const progressMs = d.durationMs > 0 ? Math.min(bruto, d.durationMs) : bruto

  return {
    playing: Boolean(d.playing),
    at: Date.now(),
    progressMs,
    fonte: 'desktop',
    track: {
      id: identidade(d),
      title: d.title,
      artist: d.artist || '',
      album: d.album || '',
      durationMs: d.durationMs || 0,
    },
  }
}

/** Por que a fonte local não deu em nada, quando dá para saber. */
function motivo() {
  if (!disponivel()) {
    return process.platform === 'linux'
      ? 'no desktop source on Linux (Spotify reports MPRIS Position as 0)'
      : null
  }
  return falhaWin
}

function parar() {
  if (proc) { try { proc.kill() } catch {} }
  proc = null
  ultimo = null
  primeira = null
}

module.exports = { nowPlaying, disponivel, parar, motivo }
