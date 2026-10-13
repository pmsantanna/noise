import { lazy } from 'react'
import SKIN_DATA from '../../shared/skins.json'
import OrbSkin from './orb/OrbSkin'
import LyricsSkin from './lyrics/LyricsSkin'

/**
 * O registro de skins.
 *
 * Cada `SkinDefinition` tem `id`, `name`, `size` (o tamanho cheio da
 * janela, no menu Large), `lyricsPlacement` e o `Component`. Os três
 * primeiros moram em shared/skins.json porque o processo principal precisa
 * deles para dimensionar a janela e montar o menu.
 *
 * O componente recebe `frameRef` — o quadro atualizado fora do React, lido
 * a cada frame sem re-render — e `env`, com o que muda devagar (tema,
 * configurações, faixa, letra) e os ganchos que a skin pode usar
 * (hit-test, salvar configuração).
 *
 * O CD Case é carregado sob demanda: three/fiber e drei só entram na
 * memória de quem escolher o estojo.
 */
const COMPONENTES = {
  orb: OrbSkin,
  'cd-case': lazy(() => import('./cd-case/CdCaseSkin')),
  lyrics: LyricsSkin,
}

export const SKINS = Object.entries(SKIN_DATA).map(([id, d]) => ({
  id,
  name: d.name,
  size: d.size,
  lyricsPlacement: d.lyricsPlacement,
  Component: COMPONENTES[id],
}))

export function skinPorId(id) {
  return SKINS.find((s) => s.id === id) || SKINS[0]
}
