import { useCallback, useEffect, useRef, useState } from 'react'
import Orb from './components/Orb'
import Spectrum from './components/Spectrum'
import Lyrics from './components/Lyrics'
import useAnalyser from './audio/useAnalyser'
import { DEFAULT_THEME, THEMES } from './themes'
import css from './styles'

// Fora do Electron não existe tray. Os comandos passam a chegar por evento,
// o que mantém o app dirigível — e verificável — num navegador comum.
const bridge = window.ruido ?? {
  setClickThrough: async () => false,
  setAlwaysOnTop: async () => false,
  hide: async () => {},
  reportState: () => {},
  setHeight: () => {},
  // fora do Electron não há processo principal empurrando letra; o mesmo
  // caminho de evento dos comandos deixa a tela dirigível para conferência
  onLyrics: (fn) => {
    const handler = (e) => fn(e.detail)
    window.addEventListener('ruido:lyrics', handler)
    return () => window.removeEventListener('ruido:lyrics', handler)
  },
  onCommand: (fn) => {
    const handler = (e) => fn(e.detail)
    window.addEventListener('ruido:command', handler)
    return () => window.removeEventListener('ruido:command', handler)
  },
}

export default function App() {
  const {
    metrics, bands, sample,
    source, label, error,
    captureSystem, playFile, stop,
  } = useAnalyser()

  const [pinned, setPinned] = useState(true)
  const [ghost, setGhost] = useState(false)
  const [spectrum, setSpectrum] = useState(true)
  const [mesh, setMesh] = useState(true)
  const [theme, setTheme] = useState(DEFAULT_THEME)
  const [skin, setSkin] = useState('wire')
  const [letra, setLetra] = useState(null)
  const [dropping, setDropping] = useState(false)
  const [peak, setPeak] = useState(0)
  const dragDepth = useRef(0)

  // a leitura de Hz não precisa de 60 fps — 6 bastam e o texto para de tremer
  useEffect(() => {
    const id = setInterval(() => setPeak(metrics.current.peak), 160)
    return () => clearInterval(id)
  }, [metrics])

  const togglePin = useCallback(async () => {
    const next = !pinned
    setPinned(next)
    await bridge.setAlwaysOnTop(next)
  }, [pinned])

  const toggleGhost = useCallback(async () => {
    const next = !ghost
    setGhost(next)
    await bridge.setClickThrough(next)
  }, [ghost])

  // as mesmas ações, vindas do menu do tray
  useEffect(() => bridge.onCommand((name) => {
    if (name === 'listen') captureSystem()
    else if (name === 'stop') stop()
    else if (name === 'toggle-pin') togglePin()
    else if (name === 'toggle-ghost') toggleGhost()
    else if (name === 'toggle-spectrum') setSpectrum((on) => !on)
    else if (name === 'toggle-mesh') setMesh((on) => !on)
    else if (name.startsWith('theme:')) {
      const escolhido = name.slice(6)
      if (THEMES[escolhido]) setTheme(escolhido)
    }
    else if (name === 'spotify:connect') window.ruido?.connectSpotify?.()
    else if (name.startsWith('skin:')) {
      const escolhida = name.slice(5)
      if (['wire', 'hexcore', 'sigil', 'lyrics'].includes(escolhida)) setSkin(escolhida)
    }
  }), [captureSystem, stop, togglePin, toggleGhost])

  // o tray marca Pin, Ghost, Spectrum, Mesh e o tema a partir daqui
  useEffect(() => {
    bridge.reportState({ listening: Boolean(source), pinned, ghost, spectrum, mesh, theme, skin })
  }, [source, pinned, ghost, spectrum, mesh, theme, skin])

  // estado da letra, empurrado pelo processo principal
  useEffect(() => bridge.onLyrics(setLetra), [])

  /**
   * Quem lê o áudio a cada quadro é o loop do orbe. Sem ele montado
   * ninguém chama sample(), as faixas param de ser preenchidas e a tira —
   * justamente o que deveria sobrar — congela, junto com a leitura de Hz.
   * Então o loop passa para cá enquanto o orbe está desligado.
   */
  useEffect(() => {
    if (mesh) return
    let raf = 0
    const tick = () => {
      sample()
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [mesh, sample])

  /**
   * Sem o orbe, a janela encolhe para a tira.
   *
   * Se ela ficasse do mesmo tamanho sobraria uma área transparente enorme —
   * invisível, mas ainda região de arrasto, o que dá uma janela que se
   * pega no vazio. Quem mede é aqui porque a moldura encolhe por media
   * query: a altura do conteúdo depende da largura de um jeito que só o
   * CSS sabe.
   */
  useEffect(() => {
    if (mesh) {
      bridge.setHeight(0)
      return
    }
    let raf = 0
    let ultima = -1
    const medir = () => {
      const alto = ['.readout', '.spectrum', '.controls']
        .map((sel) => document.querySelector(sel))
        .reduce((soma, el) => soma + (el ? el.offsetHeight : 0), 0)
      // só reenvia se mudou: o resize da própria janela dispara este
      // caminho de novo, e reenviar o mesmo valor seria um vaivém
      if (alto > 0 && alto !== ultima) {
        ultima = alto
        bridge.setHeight(alto)
      }
    }
    raf = requestAnimationFrame(medir)
    window.addEventListener('resize', medir)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', medir)
    }
  }, [mesh, spectrum])

  // arrastar um arquivo para dentro da janela
  const onDragEnter = (e) => { e.preventDefault(); dragDepth.current++; setDropping(true) }
  const onDragOver = (e) => { e.preventDefault() }
  const onDragLeave = (e) => {
    e.preventDefault()
    if (--dragDepth.current <= 0) { dragDepth.current = 0; setDropping(false) }
  }
  const onDrop = (e) => {
    e.preventDefault()
    dragDepth.current = 0
    setDropping(false)
    const file = e.dataTransfer.files?.[0]
    if (file && file.type.startsWith('audio')) playFile(file)
  }

  const idle = !source

  return (
    <>
      <style>{css}</style>

      <div
        className={`shell${dropping ? ' dropping' : ''}`}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {mesh && skin === 'lyrics'
          ? <Lyrics estado={letra} className="orb" />
          : mesh && <Orb sample={sample} bands={bands} theme={theme} skin={skin} className="orb" />}

        {mesh && skin !== 'lyrics' && (idle || error) && (
          <p className="notice">
            {error
              ? error
              : <>Drop a track, or <em>listen</em> to system audio.</>}
          </p>
        )}

        <div className="readout">
          <span className="name">{label || '—'}</span>
          <span className="hz">{peak ? `${peak} Hz` : '—'}</span>
        </div>

        {spectrum && skin !== 'lyrics' && (
          <Spectrum bands={bands} theme={theme} className="spectrum" />
        )}

        {/* só quando nada local foi detectado e a integração Web está
            configurada sem token — nunca por causa de falha de letra */}
        {mesh && skin === 'lyrics' && letra && letra.showConnect && (
          <div className="connect">
            <button className="btn" onClick={() => window.ruido?.connectSpotify?.()}>
              Connect Spotify
            </button>
          </div>
        )}

        <div className="controls">
          {source ? (
            <button className="btn" onClick={stop}>Stop</button>
          ) : (
            <button className="btn" onClick={captureSystem}>Listen</button>
          )}
          <button className="btn" aria-pressed={pinned} onClick={togglePin}>
            Pin
          </button>
          <button
            className="btn"
            aria-pressed={ghost}
            onClick={toggleGhost}
            title="Clicks pass through. Turn it off from the tray icon."
          >
            Ghost
          </button>
          <button className="btn" onClick={() => bridge.hide()}>Hide</button>

        </div>
      </div>
    </>
  )
}
