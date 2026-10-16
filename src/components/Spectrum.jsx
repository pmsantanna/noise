import { useEffect, useRef } from 'react'
import { drawSpectrum } from '../../noise-core/spectrum.js'
import { paletteAt } from '../themes'

/**
 * A barra lê exatamente as mesmas faixas que o orbe. Não recalcula nada:
 * se a barra 40 sobe, a célula 40 do orbe sobe no mesmo frame.
 */
export default function Spectrum({ bands, theme, className }) {
  const canvasRef = useRef(null)

  // como no orbe: por ref, para trocar de cor não reiniciar o loop
  const themeRef = useRef(theme)
  useEffect(() => { themeRef.current = theme }, [theme])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    let raf

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio, 2)
      canvas.width = canvas.clientWidth * dpr
      canvas.height = canvas.clientHeight * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const draw = () => {
      // mesmo degradê do orbe, do mesmo tema e no mesmo instante
      const paleta = paletteAt(themeRef.current, performance.now() / 1000)
      drawSpectrum(ctx, canvas.clientWidth, canvas.clientHeight, bands.values, paleta)
      raf = requestAnimationFrame(draw)
    }
    draw()

    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [bands])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
