import { useEffect, useRef, useState } from 'react'
import { fracao, modoLetra, textoSimples } from './clock.mjs'

/**
 * As linhas da letra, lidas do quadro e não de props a cada frame.
 *
 * O laço do App já calcula a posição extrapolada e a linha ativa (com o
 * offset da faixa) e deixa no `frameRef`. Aqui um rAF olha o índice e só
 * re-renderiza quando ele muda — umas poucas vezes por verso, não 60 por
 * segundo.
 *
 * Três jeitos de mostrar:
 * - sincronizada: janela fixa em volta da linha ativa — a anterior
 *   esmaecida, a atual em destaque, a próxima esmaecida — e a troca com
 *   uma transição de 150 ms (nenhuma, se foi seek);
 * - simples: o texto inteiro rolando devagar, na proporção da faixa;
 * - recado: "Looking for lyrics…", "No lyrics", "Instrumental" — discretos,
 *   somem em 3 s.
 *
 * Nada de scroll do navegador: scrollIntoView sobe ao ancestral rolável
 * mais próximo e, numa janela sem barra, arrasta a moldura inteira junto.
 */
export default function LyricLines({ frameRef, np, lyr, visible = 3, wrap = false, onRetry, className = '' }) {
  const lyrics = lyr && lyr.status === 'ready' ? lyr.lyrics : null
  const modo = modoLetra(np, lyrics)

  const [indice, setIndice] = useState(-1)
  const [semAnim, setSemAnim] = useState(false)
  const caixa = useRef(null)
  const texto = useRef(null)

  // sincronizada: acompanha o índice que o laço do App calcula
  useEffect(() => {
    if (modo !== 'synced') return
    let raf = 0
    let ultimo = null
    const passo = () => {
      const f = frameRef.current
      if (f.lineIndex !== ultimo) {
        ultimo = f.lineIndex
        setSemAnim(performance.now() - (f.seekAt || -1e9) < 250)
        setIndice(f.lineIndex)
      }
      raf = requestAnimationFrame(passo)
    }
    passo()
    return () => cancelAnimationFrame(raf)
  }, [modo, frameRef])

  // simples: rolagem lenta, escrita direto no estilo
  useEffect(() => {
    if (modo !== 'plain') return
    let raf = 0
    const inicio = performance.now()
    const passo = () => {
      const f = frameRef.current
      const fora = caixa.current
      const dentro = texto.current
      if (fora && dentro) {
        const sobra = Math.max(0, dentro.scrollHeight - fora.clientHeight)
        // sem duração não há proporção: uma volta lenta pelo texto todo
        const linhas = Math.max(1, (dentro.textContent.match(/\n/g) || []).length)
        const k = np && np.durationMs > 0
          ? fracao(f.positionMs, np.durationMs)
          : ((performance.now() - inicio) / (linhas * 3500)) % 1
        dentro.style.transform = `translateY(${-Math.round(k * sobra)}px)`
      }
      raf = requestAnimationFrame(passo)
    }
    passo()
    return () => cancelAnimationFrame(raf)
  }, [modo, frameRef, np])

  const classe = `lyr-area${wrap ? ' lyr-wrap' : ''} ${className}`
  const estilo = wrap ? undefined : { '--lyr-n': visible }

  if (!lyr || lyr.status === 'skipped') return <div className={classe} style={estilo} />

  if (lyr.status !== 'ready' || modo === 'none' || modo === 'instrumental') {
    const recado = lyr.status === 'loading' ? 'Looking for lyrics…'
      : lyr.status === 'unavailable' ? 'Lyrics unavailable right now.'
      : modo === 'instrumental' ? 'Instrumental'
      : 'No lyrics for this track.'
    const fica = lyr.status === 'unavailable'
    return (
      <div className={classe} style={estilo} title={lyr.debug || undefined}>
        <p key={`${lyr.trackKey}:${recado}`} className={`lyr-recado${fica ? '' : ' lyr-some'}`}>
          {recado}
          {fica && onRetry && (
            <button className="lyr-retry" onClick={onRetry}>Try again</button>
          )}
        </p>
      </div>
    )
  }

  if (modo === 'plain') {
    return (
      <div ref={caixa} className={`${classe} lyr-plano`} style={estilo}>
        <div ref={texto} className="lyr-plano-txt">{textoSimples(lyrics)}</div>
      </div>
    )
  }

  const linhas = lyrics.lines
  const meio = Math.floor(visible / 2)
  const janela = []
  for (let k = indice - meio; k <= indice + meio; k++) {
    janela.push(k >= 0 && k < linhas.length ? { ...linhas[k], k } : { k, vazio: true })
  }

  return (
    <div className={classe} style={estilo}>
      <div key={indice} className={`lyr-janela${semAnim ? '' : ' lyr-anima'}`}>
        {janela.map((l) => (
          <p
            key={l.k}
            className={
              l.vazio ? 'lyr-linha lyr-vazia'
                : l.k === indice ? 'lyr-linha lyr-ativa'
                : 'lyr-linha'
            }
          >
            {l.vazio ? ' ' : (l.text || '♪')}
          </p>
        ))}
      </div>
    </div>
  )
}
