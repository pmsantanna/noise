import { ORDEM_VARIANTES, VARIANTES } from '../../../noise-core/cd-case/variants.js'

/**
 * A pílula embaixo do estojo, que só aparece no hover: os quatro discos,
 * abrir/fechar, encarte e play/pause da animação.
 *
 * Play/pause na v1 só congela a animação; a v2 chama o SMTC
 * (`TryTogglePlayPauseAsync`) pelo sidecar.
 */
export default function DiscBar({ variante, aberta, encarte, pausado, onVariante, onAbrir, onEncarte, onPausar }) {
  return (
    <div className="discbar" data-opaco>
      {ORDEM_VARIANTES.map((id) => (
        <button
          key={id}
          className={`discbar-disco${variante === id ? ' ativo' : ''}`}
          style={{ background: VARIANTES[id].miniatura }}
          title={VARIANTES[id].nome}
          aria-label={VARIANTES[id].nome}
          aria-pressed={variante === id}
          onClick={() => onVariante(id)}
        />
      ))}
      <span className="discbar-sep" />
      <button className="discbar-btn" title={aberta ? 'Close case' : 'Open case'} aria-pressed={aberta} onClick={onAbrir}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.2">
          <circle cx="8" cy="8" r="6" />
          <circle cx="8" cy="8" r="1.6" />
        </svg>
      </button>
      <button className="discbar-btn" title={encarte ? 'Hide inlay' : 'Show inlay'} aria-pressed={encarte} onClick={onEncarte}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.2">
          <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
          <path d="M2.5 10.5l3.5-3 3 2.5 2-1.5 2.5 2" />
        </svg>
      </button>
      <button className="discbar-btn" title={pausado ? 'Resume animation' : 'Pause animation'} aria-pressed={pausado} onClick={onPausar}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
          {pausado
            ? <path d="M5 3.5v9l7.5-4.5z" />
            : <><rect x="4" y="3.5" width="2.6" height="9" rx="0.6" /><rect x="9.4" y="3.5" width="2.6" height="9" rx="0.6" /></>}
        </svg>
      </button>
    </div>
  )
}
