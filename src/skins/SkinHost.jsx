import { Suspense, useEffect, useState } from 'react'
import { skinPorId } from './index'

const FADE_MS = 300

/**
 * Monta a skin ativa e faz o cross-fade de 300 ms na troca.
 *
 * Durante a troca as duas ficam montadas, uma sumindo e outra aparecendo;
 * depois a velha desmonta — e cada skin libera geometria e textura no
 * próprio desmonte.
 */
export default function SkinHost({ skinId, frameRef, env }) {
  const [camadas, setCamadas] = useState(() => [{ id: skinId, n: 0, fase: 'dentro' }])

  useEffect(() => {
    setCamadas((cs) => {
      const topo = cs[cs.length - 1]
      if (topo && topo.id === skinId) return cs
      return [
        ...cs.filter((c) => c.fase !== 'saindo').map((c) => ({ ...c, fase: 'saindo' })),
        { id: skinId, n: (topo ? topo.n : 0) + 1, fase: 'entrando' },
      ]
    })
    const raf = requestAnimationFrame(() => {
      setCamadas((cs) => cs.map((c) => (c.fase === 'entrando' ? { ...c, fase: 'dentro' } : c)))
    })
    const t = setTimeout(() => {
      setCamadas((cs) => cs.filter((c) => c.fase !== 'saindo'))
    }, FADE_MS + 50)
    return () => { cancelAnimationFrame(raf); clearTimeout(t) }
  }, [skinId])

  return (
    <div className="skin-host">
      {camadas.map((c) => {
        const { Component } = skinPorId(c.id)
        return (
          <div key={`${c.id}:${c.n}`} className={`skin-camada skin-${c.fase}`} data-skin={c.id}>
            <Suspense fallback={null}>
              <Component frameRef={frameRef} env={env} />
            </Suspense>
          </div>
        )
      })}
    </div>
  )
}
