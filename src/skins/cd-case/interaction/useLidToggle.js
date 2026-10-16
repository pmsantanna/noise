import { useMemo } from 'react'
import { createLid } from '../../../../noise-core/cd-case/interaction/lid.js'

/** A mola da tampa (noise-core), uma por montagem da skin. */
export function useLidToggle() {
  return useMemo(() => createLid(), [])
}
