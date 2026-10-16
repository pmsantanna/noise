import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createSampler } from '../../noise-core/sampler.js'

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

  // uma única divisão de faixas alimenta o orbe e a barra de espectro —
  // é o que garante que a célula e a barra acendam juntas
  const sampler = useMemo(() => createSampler(), [])
  const bands = sampler.bands

  // nível, grave, centroide e pico; em ref porque mudam 60x por segundo
  const metrics = useMemo(() => ({ current: sampler.metrics }), [sampler])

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
      sampler.setAnalyser(a)
    }
    if (ctxRef.current.state === 'suspended') ctxRef.current.resume()
    return ctxRef.current
  }, [sampler])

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
    sampler.silence()
  }, [teardown, sampler])

  /**
   * Uma leitura por frame. Chamada pelo loop do orbe; a barra de espectro
   * só consome o resultado. A conta mora no noise-core, que a demo web
   * também usa.
   */
  const sample = sampler.sample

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
