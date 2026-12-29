/**
 * O que a GPU desta máquina aguenta, perguntado uma vez só.
 *
 * Sem WebGL nenhum, o CD Case dá lugar à skin que é só letra. Sem WebGL2, o CD
 * Case roda na qualidade baixa (sem passe de transmissão).
 */
let cache = null

export function suporteWebGL() {
  if (cache) return cache
  cache = { gl: false, gl2: false }
  try {
    const c = document.createElement('canvas')
    const gl2 = c.getContext('webgl2')
    if (gl2) {
      cache = { gl: true, gl2: true }
      gl2.getExtension('WEBGL_lose_context')?.loseContext()
      return cache
    }
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl')
    if (gl) {
      cache = { gl: true, gl2: false }
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch { /* sem canvas: fica tudo falso */ }
  return cache
}
