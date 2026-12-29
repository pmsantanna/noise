import LyricLines from './LyricLines'

/**
 * A faixa embaixo da skin: capa pequena, artista · música — e, se a skin
 * deixa a letra embaixo, as linhas.
 *
 * Sem faixa tocando ela continua de pé no CD Case, com `ocioso` no lugar
 * do título: é por ela que se arrasta a janela (o estojo, arrastado, gira).
 * `aviso` toma o lugar do título; `toast` é curto e aparece ao lado dele.
 */
export default function NowPlayingStrip({ frameRef, np, lyr, settings, placement, onRetry, ocioso, aviso, toast, mover }) {
  const faixa = np && np.kind !== 'ad' ? np : null
  if (!faixa && !aviso && placement !== 'below') return null

  const comLetra = faixa && placement === 'below' && settings.showLyrics && faixa.kind === 'track'

  let texto = aviso || ocioso
  if (faixa && !aviso) {
    // o featuring fica fora da busca, mas a tela mostra
    const feat = faixa.featuring && faixa.featuring.length ? ` (feat. ${faixa.featuring.join(', ')})` : ''
    texto = faixa.artist ? <><b>{faixa.artist}</b> · {faixa.title}{feat}</> : `${faixa.title}${feat}`
  }

  return (
    <section className={`np${mover ? ' mover' : ''}`} {...(mover || {})}>
      <div className={`np-faixa${faixa ? '' : ' np-ociosa'}`}>
        {faixa && (faixa.artworkUrl
          ? <img className="np-capa" src={faixa.artworkUrl} alt="" draggable={false} />
          : <span className="np-capa np-capa-vazia" />)}
        <span className="np-txt" title={faixa ? faixa.rawTitle : undefined}>{texto}</span>
        {toast && <span className="np-toast">{toast}</span>}
      </div>
      {comLetra && (
        <LyricLines frameRef={frameRef} np={faixa} lyr={lyr} visible={settings.visibleLines} onRetry={onRetry} />
      )}
    </section>
  )
}
