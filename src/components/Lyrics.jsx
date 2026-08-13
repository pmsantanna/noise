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
  const [erro, setErro] = useState(null)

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

  const conectar = async () => {
    setErro(null)
    const r = await (window.ruido?.connectSpotify?.() ?? Promise.resolve({ ok: false }))
    if (!r.ok) setErro(r.erro || 'não deu')
  }

  const status = (estado && estado.status) || 'desconectado'
  // o motivo pode vir de dois lados: do botão daqui, ou do laço de consulta
  // lá no processo principal. Os dois contam a mesma coisa e ocupam o mesmo
  // lugar; o mais recente é o que vale
  const motivo = erro || (estado && estado.erro) || null

  if (status === 'desconectado') {
    return (
      <div className={`${className} lyr-aviso`}>
        <p>Connect Spotify to follow along.</p>
        <button className="btn" onClick={conectar}>Connect</button>
        {motivo && <p className="lyr-erro">{motivo}</p>}
      </div>
    )
  }

  const recado = {
    parado: 'Nothing playing.',
    buscando: 'Looking for the lyrics…',
    'nao-encontrada': 'No synced lyrics for this one.',
    'sem-sincronia': 'Only unsynced lyrics exist for this one.',
    'erro-letra': 'Lyrics lookup failed.',
    erro: 'Spotify is not answering.',
  }[status]

  if (recado || linhas.length === 0) {
    return (
      <div className={`${className} lyr-aviso`}>
        {estado && estado.track && (
          <p className="lyr-faixa">{estado.track.title} — {estado.track.artist}</p>
        )}
        <p>{recado || 'No lyrics.'}</p>
        {/* com o leitor local de pé ninguém precisa autorizar nada, mas o
            Spotify pode estar tocando em outro aparelho — então o convite
            continua à mão em vez de sumir por completo */}
        {estado && estado.conectado === false && (
          <button className="btn" onClick={conectar}>Connect Spotify</button>
        )}
        {motivo && <p className="lyr-erro">{motivo}</p>}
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
