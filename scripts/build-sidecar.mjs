/**
 * `npm run build:sidecar` — publica o sidecar em sidecar/bin/publish.
 *
 * Duas coisas que fazem o `dotnet publish` falhar sem dizer por quê:
 * - um NoiseNowPlaying.exe ainda aberto (o Noise rodando, ou um teste no
 *   terminal): o arquivo está em uso e não pode ser sobrescrito. Aqui ele
 *   é encerrado antes;
 * - NU1101 (pacote não encontrado): a máquina só enxerga a origem offline
 *   do Visual Studio. O sidecar/nuget.config já acrescenta o nuget.org;
 *   se ainda falhar, é rede — proxy ou VPN — e a mensagem diz o que fazer.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const saida = path.join(raiz, 'sidecar', 'bin', 'publish')
const exe = path.join(saida, 'NoiseNowPlaying.exe')

if (spawnSync('dotnet', ['--version'], { shell: process.platform === 'win32' }).status !== 0) {
  console.error('[build:sidecar] dotnet não encontrado. Instale o .NET SDK 10: https://dotnet.microsoft.com/download')
  process.exit(1)
}

if (process.platform === 'win32') {
  // falha calada quando não há nenhum aberto, que é o caso comum
  spawnSync('taskkill', ['/IM', 'NoiseNowPlaying.exe', '/F'], { stdio: 'ignore' })
}

const r = spawnSync('dotnet', ['publish', path.join(raiz, 'sidecar'), '-c', 'Release', '-o', saida], {
  encoding: 'utf8',
  shell: process.platform === 'win32',
})
process.stdout.write(r.stdout || '')
process.stderr.write(r.stderr || '')

if (r.status !== 0) {
  const tudo = `${r.stdout}\n${r.stderr}`
  if (/NU1101|NU1301|Unable to load the service index/i.test(tudo)) {
    console.error(`
[build:sidecar] o NuGet não alcançou o nuget.org.
  1. dotnet nuget list source           (o sidecar/nuget.config já inclui o nuget.org)
  2. teste fora da VPN
  3. atrás do proxy da empresa, no mesmo terminal:
       $env:HTTP_PROXY  = "http://proxy.el.com.br:PORTA"
       $env:HTTPS_PROXY = "http://proxy.el.com.br:PORTA"
     e rode de novo.`)
  } else if (/being used by another process|MSB3027|MSB3021/i.test(tudo)) {
    console.error('\n[build:sidecar] o exe está em uso. Feche o Noise e qualquer NoiseNowPlaying.exe aberto e rode de novo.')
  }
  process.exit(r.status || 1)
}

if (!existsSync(exe)) {
  console.error(`[build:sidecar] o publish terminou, mas ${exe} não existe.`)
  process.exit(1)
}
console.log(`\n[build:sidecar] ok: ${exe} (${(statSync(exe).size / 1048576).toFixed(1)} MB)`)
