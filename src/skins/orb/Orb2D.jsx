import { useEffect, useRef } from 'react'
import { paletteAt } from '../../themes'

/**
 * O orbe sem WebGL: o mesmo espectro, desenhado em 2D como um anel.
 *
 * É a rede de segurança da spec — GPU sem WebGL nenhum (driver velho,
 * aceleração desligada) volta para cá em vez de mostrar uma janela vazia.
 * Cada faixa empurra um raio do contorno, como as células empurram a
 * casca no orbe de verdade.
 */
export default function Orb2D({ frameRef, bands, theme, className }) {
  const canvasRef = useRef(null)
  const themeRef = useRef(theme)
  useEffect(() => { themeRef.current = theme }, [theme])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    let raf = 0

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio, 2)
      canvas.width = canvas.clientWidth * dpr
      canvas.height = canvas.clientHeight * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const desenhar = () => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const f = frameRef.current
      const v = bands.values
      const n = bands.count
      const p = paletteAt(themeRef.current, performance.now() / 1000)
      const cor = (c, a) => `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${a})`

      ctx.clearRect(0, 0, w, h)
      const cx = w / 2
      const cy = h / 2
      const r = Math.min(w, h) * 0.3 * (1 + f.bass * 0.06)

      ctx.beginPath()
      for (let i = 0; i <= n; i++) {
        const k = i % n
        const a = (k / n) * Math.PI * 2 - Math.PI / 2
        const rr = r * (1 + (v[k] || 0) * 0.28)
        const x = cx + Math.cos(a) * rr
        const y = cy + Math.sin(a) * rr
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.3)
      g.addColorStop(0, cor(p.bright, 0.35))
      g.addColorStop(1, cor(p.deep, 0.05))
      ctx.fillStyle = g
      ctx.fill()
      ctx.strokeStyle = cor(p.bright, 0.8)
      ctx.lineWidth = 1
      ctx.stroke()

      raf = requestAnimationFrame(desenhar)
    }
    desenhar()
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [frameRef, bands])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
