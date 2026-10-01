import { useEffect, useRef, useState } from 'react'

/**
 * A letra rolando, sincronizada com o que o Spotify está tocando.
 *
 * O relógio é local. O processo principal manda as linhas uma vez e uma
 * âncora — posição da música e instante em que ela foi lida — e daqui em
 * diante a posição é extrapolada a cada quadro. Pedir a posição ao Spotify
 * na cadência do vídeo estouraria a cota da API e ainda assim ficaria
 * pior, porque a resposta chega com atraso de rede variável.
 *
 * Cada consulta seguinte só reancora. É o que corrige a deriva do relógio
 * local e, mais importante, o que percebe pausa e busca — sem reancorar, a
 * letra continuaria correndo com a música parada.
 */
export default function Lyrics({ estado, className }) {
  const [indice, setIndice] = useState(-1)

  // guarda a âncora sem re-renderizar: ela muda a cada consulta e quem lê
  // é o laço de animação, não a árvore de componentes
  const ancoraRef = useRef({ progressMs: 0, at: 0, playing: false })
  useEffect(() => {
    if (estado && typeof estado.progressMs === 'number') {
      ancoraRef.current = {
        progressMs: estado.progressMs,
        at: estado.at || Date.now(),
        playing: Boolean(estado.playing),
      }
    }
  }, [estado])

  const linhas = (estado && estado.lines) || []

  useEffect(() => {
    if (linhas.length === 0) { setIndice(-1); return }

    let raf = 0
    const passo = () => {
      const a = ancoraRef.current
      const agora = a.playing ? a.progressMs + (Date.now() - a.at) : a.progressMs

      // busca binária: a lista tem centenas de linhas e isso roda a cada
      // quadro, então varrer do começo seria desperdício por nada
      let lo = 0
      let hi = linhas.length - 1
      let achou = -1
      while (lo <= hi) {
        const meio = (lo + hi) >> 1
        if (linhas[meio].t <= agora) { achou = meio; lo = meio + 1 }
        else hi = meio - 1
      }

      setIndice((antes) => (antes === achou ? antes : achou))
      raf = requestAnimationFrame(passo)
    }
    passo()
    return () => cancelAnimationFrame(raf)
  }, [linhas])

  /* Estados em linguagem de gente.
   *
   * Código HTTP e nome do provedor não aparecem aqui: um 503 do LRCLIB é
   * sobrecarga de segundos, não ausência de letra, e quem precisa do
   * detalhe lê o log. Com RUIDO_DEBUG ligado ele vem em `debug` e vira
   * tooltip, nunca texto na tela.
   *
   * O botão de conectar o Spotify também não mora mais aqui — ele depende
   * da conexão, não da letra, e fica na barra de controles. */
  const status = (estado && estado.status) || 'idle'
  const recado = {
    idle: 'Nothing playing.',
    loading: 'Looking for lyrics…',
    not_found: 'No lyrics for this track.',
    unavailable: 'Lyrics unavailable right now.',
    'source-error': 'Spotify is not answering.',
  }[status]

  if (status !== 'ready' || linhas.length === 0) {
    return (
      <div className={`${className} lyr-aviso`} title={(estado && estado.debug) || undefined}>
        {estado && estado.track && (
          <p className="lyr-faixa">{estado.track.title} — {estado.track.artist}</p>
        )}
        <p>{recado || 'No lyrics for this track.'}</p>
        {status === 'unavailable' && (
          <button className="btn" onClick={() => window.ruido?.retryLyrics?.()}>Try again</button>
        )}
      </div>
    )
  }

  /* Janela de posição fixa em torno da linha ativa.
   *
   * Sempre o mesmo número de linhas, com a ativa sempre na mesma altura, e
   * as bordas preenchidas com vazio quando a música começa ou acaba. Assim
   * a letra escorre por baixo de um ponto parado, em vez de o bloco inteiro
   * saltar de lugar a cada troca.
   *
   * E nada de rolagem. Uma primeira versão usava scrollIntoView, que sobe
   * ao ancestral rolável mais próximo — numa janela sem barra de rolagem,
   * isso arrasta a moldura inteira junto.
   */
  const ANTES = 2
  const DEPOIS = 4
  const janela = []
  for (let k = indice - ANTES; k <= indice + DEPOIS; k++) {
    janela.push(k >= 0 && k < linhas.length ? { ...linhas[k], k } : { k, vazio: true })
  }

  return (
    <div className={`${className} lyr`}>
      {janela.map((l) => (
        <p
          key={l.k}
          className={
            l.vazio ? 'lyr-linha lyr-vazia'
              : l.k === indice ? 'lyr-linha lyr-ativa'
              : 'lyr-linha'
          }
        >
          {l.vazio ? '\u00a0' : (l.text || '·')}
        </p>
      ))}
    </div>
  )
}
