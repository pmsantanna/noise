import Orb from './Orb'
import Orb2D from './Orb2D'
import { suporteWebGL } from '../webgl'

/**
 * A skin "Orbe": a esfera de Voronoi de sempre, nos três estilos
 * (Wireframe, Hexcore, Sigil). Sem WebGL, o anel 2D.
 *
 * O orbe já existia antes do sistema de skins e continua com o próprio
 * renderer three.js em vez de virar componente R3F: o contrato da skin é
 * receber o `frameRef` e não re-renderizar a 60 fps, e ele já cumpre
 * isso. Reescrever 1200 linhas de shader e física para trocar o laço de
 * desenho não mudaria nada que se veja.
 */
export default function OrbSkin({ frameRef, env }) {
  if (!suporteWebGL().gl) {
    return <Orb2D frameRef={frameRef} bands={env.bands} theme={env.theme} className="skin-canvas" />
  }
  return (
    <Orb
      frameRef={frameRef}
      bands={env.bands}
      theme={env.theme}
      skin={env.settings.orbStyle}
      className="skin-canvas"
    />
  )
}
