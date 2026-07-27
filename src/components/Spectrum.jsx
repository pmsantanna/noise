import { useEffect, useRef } from 'react'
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

    const n = bands.count
    const draw = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      ctx.clearRect(0, 0, w, h)

      const gap = 1
      const bw = (w - gap * (n - 1)) / n
      const v = bands.values

      // mesmo degradê do orbe, do mesmo tema e no mesmo instante: deep nos
      // graves, bright nos agudos
      const { deep, bright } = paletteAt(themeRef.current, performance.now() / 1000)

      for (let i = 0; i < n; i++) {
        const bh = Math.max(1, v[i] * h)
        const t = i / (n - 1)
        const r = Math.round(255 * (deep[0] + (bright[0] - deep[0]) * t))
        const g = Math.round(255 * (deep[1] + (bright[1] - deep[1]) * t))
        const b = Math.round(255 * (deep[2] + (bright[2] - deep[2]) * t))
        ctx.fillStyle = `rgba(${r},${g},${b},${0.28 + v[i] * 0.6})`
        ctx.fillRect(i * (bw + gap), h - bh, bw, bh)
      }

      raf = requestAnimationFrame(draw)
    }
    draw()

    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [bands])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
