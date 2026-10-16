import { useEffect, useMemo } from 'react'
import { createCaseDrag, POSE } from '../../../../noise-core/cd-case/interaction/drag.js'

export { POSE }

/**
 * Os gestos do estojo (noise-core): girar, abrir, scratch, zoom.
 *
 * O estado mora no núcleo e sobrevive a re-renders; os callbacks são
 * trocados a cada render, e os listeners só são reanexados quando o
 * elemento muda.
 */
export function useCaseDrag({ alvo, ...callbacks }) {
  const drag = useMemo(() => createCaseDrag(callbacks), []) // eslint-disable-line react-hooks/exhaustive-deps
  drag.configure(callbacks)

  useEffect(() => drag.attach(alvo()), [drag, alvo])

  return drag
}
