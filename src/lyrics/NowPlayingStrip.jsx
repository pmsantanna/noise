import LyricLines from './LyricLines'
import SourceIcon from './SourceIcon'

/**
 * A faixa embaixo da skin: capa pequena, artista · música, o ícone da
 * fonte — e, se a skin deixa a letra embaixo, as linhas.
 *
 * O ícone da fonte é também o botão de fixar: um clique prende o Noise
 * àquele app (só o navegador, só o VLC), outro solta.
 */
export default function NowPlayingStrip({ frameRef, np, lyr, settings, placement, onPin, onRetry, toast, mover }) {
  if (!np || np.kind === 'ad') return null

  const comLetra = placement === 'below' && settings.showLyrics && np.kind === 'track'
  // o featuring fica fora da busca, mas a tela mostra
  const feat = np.featuring && np.featuring.length ? ` (feat. ${np.featuring.join(', ')})` : ''
  const titulo = np.artist ? <><b>{np.artist}</b> · {np.title}{feat}</> : `${np.title}${feat}`

  return (
    <section className={`np${mover ? ' mover' : ''}`} {...(mover || {})}>
      <div className="np-faixa">
        {np.artworkUrl
          ? <img className="np-capa" src={np.artworkUrl} alt="" draggable={false} />
          : <span className="np-capa np-capa-vazia" />}
        <span className="np-txt" title={np.rawTitle}>{titulo}</span>
        {toast && <span className="np-toast">{toast}</span>}
        <button
          className={`np-fonte${np.pinned ? ' np-fixado' : ''}`}
          title={np.pinned ? `Pinned to ${np.appLabel} — click to unpin` : `Playing from ${np.appLabel} — click to pin`}
          onClick={onPin}
        >
          <SourceIcon kind={np.appKind === 'browser' || np.appKind === 'spotify' || np.appKind === 'vlc' ? np.appKind : 'note'} />
        </button>
      </div>
      {comLetra && (
        <LyricLines frameRef={frameRef} np={np} lyr={lyr} visible={settings.visibleLines} onRetry={onRetry} />
      )}
    </section>
  )
}
