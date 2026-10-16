import { useEffect, useMemo } from 'react'
import { createPicker } from '../../../../noise-core/cd-case/interaction/picker.js'

/**
 * Raycast nas procurações do estojo (noise-core). Também registra o teste
 * no App, que o usa a cada movimento do mouse para o click-through.
 */
export function useHitTest({ gl, camera, alvos, registrar }) {
  const pick = useMemo(
    () => createPicker({ canvas: () => gl.domElement, camera: () => camera, alvos }),
    [gl, camera, alvos],
  )

  useEffect(() => {
    if (!registrar) return undefined
    registrar((x, y) => pick(x, y) !== null)
    return () => registrar(null)
  }, [registrar, pick])

  return pick
}
