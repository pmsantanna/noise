import { useEffect, useRef } from 'react'
import { createOrb } from '../../noise-core/createOrb.js'
import { paletteAt } from '../themes'

/**
 * O orbe do app: um invólucro fino sobre o noise-core.
 *
 * Shaders, malha, física das pontas e loop moram em noise-core/, que não
 * conhece React nem Electron — é o mesmo código que a demo web do
 * portfólio roda. Aqui sobra só ligar o ciclo de vida do componente ao do
 * orbe.
 */
export default function Orb({ sample, bands, theme, skin, className }) {
  const mountRef = useRef(null)
  const orbRef = useRef(null)

  // tema e pele vão por ref, não por dependência do efeito: entrar na lista
  // faria a cena inteira ser derrubada e a geometria remalhada a cada
  // troca de cor
  const themeRef = useRef(theme)
  useEffect(() => { themeRef.current = theme }, [theme])

  const skinRef = useRef(skin)
  useEffect(() => {
    skinRef.current = skin
    if (orbRef.current) orbRef.current.setSkin(skin)
  }, [skin])

  useEffect(() => {
    const orb = createOrb({
      container: mountRef.current,
      skin: skinRef.current,
      // o tema é lido a cada quadro, pelo mesmo relógio que o espectro usa
      theme: (seconds) => paletteAt(themeRef.current, seconds),
      // o amostrador do app: preenche as faixas que a barra também lê
      source: { sample, bands },
      idle: 'silent',
    })
    orbRef.current = orb
    orb.start()
    return () => {
      orb.dispose()
      orbRef.current = null
    }
  }, [sample, bands])

  return <div ref={mountRef} className={className} aria-hidden="true" />
}
