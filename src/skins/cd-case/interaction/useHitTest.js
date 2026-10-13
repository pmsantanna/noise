import { useCallback, useEffect, useMemo } from 'react'
import * as THREE from 'three'

/**
 * Raycast no estojo a partir de coordenadas de tela.
 *
 * Serve a duas coisas: aos gestos (o que está sob o cursor) e ao
 * click-through da janela — o App pergunta, a cada movimento do mouse, se
 * o cursor está sobre o estojo; fora dele, os cliques atravessam para o
 * app de trás (canal `window:hit-test`).
 */
export function useHitTest({ gl, camera, alvos, registrar }) {
  const raio = useMemo(() => new THREE.Raycaster(), [])
  const ndc = useMemo(() => new THREE.Vector2(), [])

  const pick = useCallback((x, y) => {
    const r = gl.domElement.getBoundingClientRect()
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
    raio.setFromCamera(ndc, camera)
    const objetos = alvos().filter(Boolean)
    const hit = raio.intersectObjects(objetos, false)[0]
    return hit ? hit.object.userData.parte || 'bandeja' : null
  }, [gl, camera, alvos, raio, ndc])

  useEffect(() => {
    if (!registrar) return undefined
    registrar((x, y) => pick(x, y) !== null)
    return () => registrar(null)
  }, [registrar, pick])

  return pick
}
