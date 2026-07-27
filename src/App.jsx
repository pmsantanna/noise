import { useCallback, useEffect, useRef, useState } from 'react'
import Orb from './components/Orb'
import Spectrum from './components/Spectrum'
import useAnalyser from './audio/useAnalyser'
import css from './styles'

const bridge = window.ruido ?? {
  setClickThrough: async () => false,
  setAlwaysOnTop: async () => false,
  hide: async () => {},
  onCommand: () => () => {},
  reportState: () => {},
}

export default function App() {
  const {
    metrics, bands, sample,
    source, label, error,
    captureSystem, playFile, stop,
  } = useAnalyser()

  const [pinned, setPinned] = useState(true)
  const [ghost, setGhost] = useState(false)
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
  }), [captureSystem, stop, togglePin, toggleGhost])

  // o tray marca Pin e Ghost a partir daqui
  useEffect(() => {
    bridge.reportState({ listening: Boolean(source), pinned, ghost })
  }, [source, pinned, ghost])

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
        <Orb sample={sample} bands={bands} className="orb" />

        {(idle || error) && (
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

        <Spectrum bands={bands} className="spectrum" />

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
