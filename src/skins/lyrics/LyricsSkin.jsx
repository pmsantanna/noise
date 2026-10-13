import LyricLines from '../../lyrics/LyricLines'

/**
 * A skin que é só letra: as linhas ocupam o lugar da skin, maiores e com
 * mais contexto, e a faixa embaixo fica só com título e fonte.
 */
export default function LyricsSkin({ frameRef, env }) {
  const { np, lyr, retry } = env
  if (!np) {
    return (
      <div className="skin-canvas lyr-skin lyr-skin-vazia">
        <p className="lyr-recado">Nothing playing.</p>
      </div>
    )
  }
  return (
    <div className="skin-canvas lyr-skin">
      <LyricLines frameRef={frameRef} np={np} lyr={lyr} visible={7} wrap onRetry={retry} />
    </div>
  )
}
