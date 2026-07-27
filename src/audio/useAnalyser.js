import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createBands } from './bands'

const FFT = 2048

/**
 * Um analisador, duas fontes possíveis:
 *   - 'system'  → áudio que sai pelos alto-falantes (loopback, Windows)
 *   - 'file'    → um arquivo solto na janela
 *
 * As métricas e as faixas ficam em refs, não em estado do React: mudam 60x
 * por segundo e quem lê é o loop de render, não a árvore de componentes.
 */
export default function useAnalyser() {
  const ctxRef = useRef(null)
  const analyserRef = useRef(null)
  const streamRef = useRef(null)
  const elRef = useRef(null)

  const freqRef = useRef(null)

  // uma única divisão de faixas alimenta o orbe e a barra de espectro —
  // é o que garante que a célula e a barra acendam juntas
  const bands = useMemo(() => createBands(), [])

  const metrics = useRef({
    level: 0,   // energia média, 0..1
    bass: 0,    // 20–200 Hz, 0..1
    tone: 0.5,  // centroide espectral normalizado, 0..1
    peak: 0,    // frequência dominante em Hz
  })

  const [source, setSource] = useState(null)   // 'system' | 'file' | null
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')

  const ensureContext = useCallback(() => {
    if (!ctxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      ctxRef.current = new Ctx()
      const a = ctxRef.current.createAnalyser()
      a.fftSize = FFT
      a.smoothingTimeConstant = 0.72
      analyserRef.current = a
      freqRef.current = new Uint8Array(a.frequencyBinCount)
    }
    if (ctxRef.current.state === 'suspended') ctxRef.current.resume()
    return ctxRef.current
  }, [])

  const teardown = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (elRef.current) {
      elRef.current.pause()
      if (elRef.current.src.startsWith('blob:')) URL.revokeObjectURL(elRef.current.src)
      elRef.current = null
    }
  }, [])

  /** Liga na saída de áudio do sistema. */
  const captureSystem = useCallback(async () => {
    setError('')
    try {
      const ctx = ensureContext()
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })

      // o vídeo veio só para satisfazer a API — descarta
      stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t) })

      if (stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach((t) => t.stop())
        setError('System audio needs Windows. Drop a file instead.')
        return
      }

      teardown()
      streamRef.current = stream
      ctx.createMediaStreamSource(stream).connect(analyserRef.current)
      // sem ligar em destination: o som já está tocando, não queremos eco

      setSource('system')
      setLabel('system audio')
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Capture denied.' : 'Could not reach system audio.')
    }
  }, [ensureContext, teardown])

  /** Toca um arquivo solto na janela. */
  const playFile = useCallback((file) => {
    setError('')
    try {
      const ctx = ensureContext()
      teardown()

      const el = new Audio()
      el.src = URL.createObjectURL(file)
      el.loop = true
      elRef.current = el

      const node = ctx.createMediaElementSource(el)
      node.connect(analyserRef.current)
      analyserRef.current.connect(ctx.destination) // aqui sim, senão não sai som

      el.play()
      setSource('file')
      setLabel(file.name.replace(/\.[^.]+$/, ''))
    } catch {
      setError('Could not read that file.')
    }
  }, [ensureContext, teardown])

  const stop = useCallback(() => {
    teardown()
    setSource(null)
    setLabel('')
    bands.silence()
    metrics.current.level = 0
    metrics.current.bass = 0
  }, [teardown, bands])

  /**
   * Uma leitura por frame. Chamada pelo loop do orbe; a barra de espectro
   * só consome o resultado.
   */
  const sample = useCallback(() => {
    const a = analyserRef.current
    const m = metrics.current
    if (!a) return m

    const freq = freqRef.current
    a.getByteFrequencyData(freq)

    const ctx = ctxRef.current
    bands.read(freq, ctx.sampleRate)

    const nyquist = ctx.sampleRate / 2
    const binHz = nyquist / freq.length

    let sum = 0
    let weighted = 0
    let bassSum = 0
    let bassBins = 0
    let peakVal = 0
    let peakBin = 0

    for (let i = 0; i < freq.length; i++) {
      const v = freq[i]
      sum += v
      weighted += v * i
      if (v > peakVal) { peakVal = v; peakBin = i }
      const hz = i * binHz
      if (hz >= 20 && hz <= 200) { bassSum += v; bassBins++ }
    }

    const level = sum / (freq.length * 255)
    const bass = bassBins ? bassSum / (bassBins * 255) : 0

    // centroide: onde está o "centro de massa" do espectro
    const centroidBin = sum > 0 ? weighted / sum : freq.length * 0.25
    const centroidHz = centroidBin * binHz
    const tone = Math.min(1, Math.max(0,
      (Math.log2(Math.max(centroidHz, 200)) - Math.log2(200)) / (Math.log2(8000) - Math.log2(200))
    ))

    m.level += (level - m.level) * 0.25
    m.bass += (bass - m.bass) * 0.35
    m.tone += (tone - m.tone) * 0.06
    m.peak = Math.round(peakBin * binHz)

    return m
  }, [bands])

  useEffect(() => () => teardown(), [teardown])

  return {
    metrics,
    bands,
    sample,
    source,
    label,
    error,
    captureSystem,
    playFile,
    stop,
  }
}
