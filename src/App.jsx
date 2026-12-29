import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SkinHost from './skins/SkinHost'
import { skinPorId } from './skins/index'
import { suporteWebGL } from './skins/webgl'
import NowPlayingStrip from './lyrics/NowPlayingStrip'
import { extrapolar, linhaAtiva, modoLetra, reancorar } from './lyrics/clock.mjs'
import useAnalyser from './audio/useAnalyser'
import css from './styles'

const PADRAO = {
  skin: 'cd-case',
  showLyrics: true,
  preferredSource: 'auto',
  pinnedApp: null,
  ignoredApps: [],
  visibleLines: 3,
  quality: 'auto',
  cdVariant: 'holo',
  cdInlay: true,
  hintsSeen: 0,
}

/* Fora do Electron não existe processo principal. Tudo que ele empurraria
 * chega por evento do window — `noise:np`, `noise:lyrics`,
 * `noise:settings`, `noise:command` — o que mantém o app dirigível, e
 * verificável, num navegador comum. */
function eventoDo(nome) {
  return (fn) => {
    const handler = (e) => fn(e.detail)
    window.addEventListener(nome, handler)
    return () => window.removeEventListener(nome, handler)
  }
}

let configLocal = { ...PADRAO }
const bridge = window.noise ?? {
  reportState: () => {},
  setExtraHeight: () => {},
  hitTest: () => {},
  dragWindow: () => {},
  getSettings: async () => configLocal,
  getState: async () => ({ np: null, lyrics: null }),
  setSettings: async (p) => {
    configLocal = { ...configLocal, ...p }
    window.dispatchEvent(new CustomEvent('noise:settings', { detail: configLocal }))
    return configLocal
  },
  onSettings: eventoDo('noise:settings'),
  onNowPlaying: eventoDo('noise:np'),
  onLyrics: eventoDo('noise:lyrics'),
  onCommand: eventoDo('noise:command'),
  setLyricsOffset: async (trackKey, offsetMs) => {
    window.dispatchEvent(new CustomEvent('noise:offset', { detail: { trackKey, offsetMs } }))
    return offsetMs
  },
  retryLyrics: async () => {},
}

const PASSO_OFFSET_MS = 250

export default function App() {
  const {
    bands, sample,
    source, label, error,
    captureSystem, playFile, stop,
  } = useAnalyser()

  // null até o processo principal responder: montar a skin com o padrão e
  // trocar logo depois animaria uma troca que ninguém pediu
  const [config, setSettings] = useState(null)
  const settings = config || PADRAO
  const [np, setNp] = useState(null)
  const [lyr, setLyr] = useState(null)
  const [toast, setToast] = useState(null)
  const [dropping, setDropping] = useState(false)
  const dragDepth = useRef(0)

  // sem WebGL não há estojo: sobra a skin que é só letra
  const skin = skinPorId(suporteWebGL().gl ? settings.skin : 'lyrics')
  const cd = skin.id === 'cd-case'

  /* --------------------------------------------------------------
   * O quadro: o que todas as skins leem, atualizado fora do React.
   * ------------------------------------------------------------ */
  const frameRef = useRef({
    np: null,
    lyrics: null,
    positionMs: 0,
    playing: false,
    bass: 0,
    treble: 0,
    level: 0,
    lyricLineChanged: false,
    lineIndex: -1,
    lineChangedAt: -1e9,
    seekAt: -1e9,
    trackChangedAt: -1e9,
  })
  const ancoraRef = useRef(null)
  const lyrRef = useRef(null)

  // configurações, faixa e letra: empurradas pelo processo principal
  useEffect(() => {
    bridge.getSettings().then((s) => s && setSettings({ ...PADRAO, ...s }))
    // o estado atual, pedido: se o renderer recarregou (ou carregou depois
    // do primeiro np:update), o empurrão do main já passou
    bridge.getState?.().then((st) => {
      if (!st) return
      setNp((atual) => atual || st.np || null)
      setLyr((atual) => atual || st.lyrics || null)
    })
    const fora = [
      bridge.onSettings((s) => s && setSettings({ ...PADRAO, ...s })),
      bridge.onNowPlaying((n) => setNp(n || null)),
      bridge.onLyrics((l) => setLyr(l || null)),
    ]
    return () => fora.forEach((f) => f())
  }, [])

  // âncora nova a cada snapshot; seek e faixa nova pulam a animação
  useEffect(() => {
    const f = frameRef.current
    const antes = ancoraRef.current
    const { ancora, salto } = reancorar(antes, np, Date.now())
    ancoraRef.current = ancora
    f.np = np
    if (salto) f.seekAt = performance.now()
    if (!antes || !np || antes.trackKey !== np.trackKey) f.trackChangedAt = performance.now()
  }, [np])

  useEffect(() => {
    lyrRef.current = lyr
    frameRef.current.lyrics = lyr
  }, [lyr])

  /* Um laço só, para todas as skins: lê o áudio, extrapola a posição e
   * acha a linha ativa (já com o offset da faixa). As skins e a letra
   * consomem o resultado; ninguém mais chama sample(). */
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const f = frameRef.current
      const m = sample()
      f.level = m.level
      f.bass = m.bass

      // agudos: o último quarto das faixas, suavizado como o grave
      const v = bands.values
      let soma = 0
      const de = Math.floor(bands.count * 0.75)
      for (let i = de; i < bands.count; i++) soma += v[i]
      f.treble += (soma / (bands.count - de) - f.treble) * 0.3

      const a = ancoraRef.current
      f.positionMs = a ? extrapolar(a, Date.now()) : 0
      f.playing = Boolean(a && a.status === 'playing')

      const l = lyrRef.current
      const sincronizada = l && l.status === 'ready' && modoLetra(a, l.lyrics) === 'synced'
      const idx = sincronizada ? linhaAtiva(l.lyrics.lines, f.positionMs + (l.offsetMs || 0)) : -1
      f.lyricLineChanged = idx !== f.lineIndex && idx >= 0
      if (idx !== f.lineIndex) {
        // seek não pulsa: não foi a música que andou, foi a mão
        if (f.lyricLineChanged && performance.now() - f.seekAt > 250) f.lineChangedAt = performance.now()
        f.lineIndex = idx
      }

      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [sample, bands])

  /* --------------------------------------------------------------
   * Ações
   * ------------------------------------------------------------ */

  const toastTimer = useRef(0)
  const mostrarToast = useCallback((txt) => {
    setToast(txt)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 1400)
  }, [])

  // a captura falhou: o motivo aparece na faixa e some sozinho
  const [aviso, setAviso] = useState('')
  useEffect(() => {
    setAviso(error)
    if (!error) return undefined
    const t = setTimeout(() => setAviso(''), 5000)
    return () => clearTimeout(t)
  }, [error])

  // `[` e `]`: ±250 ms na letra desta faixa, guardado no cache
  const mudarOffset = useCallback(async (delta) => {
    const l = lyrRef.current
    if (!l || !l.trackKey) return
    const novo = delta === null ? 0 : (l.offsetMs || 0) + delta
    const salvo = await bridge.setLyricsOffset(l.trackKey, novo)
    if (!window.noise) setLyr((x) => (x && x.trackKey === l.trackKey ? { ...x, offsetMs: salvo } : x))
    const s = (salvo / 1000).toFixed(2)
    mostrarToast(salvo === 0 ? 'offset 0' : `${salvo > 0 ? '+' : ''}${s} s`)
  }, [mostrarToast])

  useEffect(() => {
    const onKey = (e) => {
      if (e.target && /input|textarea/i.test(e.target.tagName)) return
      if (e.key === '[') mudarOffset(-PASSO_OFFSET_MS)
      else if (e.key === ']') mudarOffset(PASSO_OFFSET_MS)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mudarOffset])

  // as ações do menu do tray que só o renderer sabe fazer
  useEffect(() => bridge.onCommand((name) => {
    if (name === 'listen') captureSystem()
    else if (name === 'stop') stop()
    else if (name === 'lyrics:offset:reset') mudarOffset(null)
    else if (name.startsWith('lyrics:offset:')) mudarOffset(Number(name.slice(14)) || 0)
    else if (name === 'spotify:connect') window.noise?.connectSpotify?.()
  }), [captureSystem, stop, mudarOffset])

  // o tray alterna entre Listen e Stop a partir daqui
  useEffect(() => {
    bridge.reportState({ listening: Boolean(source) })
  }, [source])

  const retry = useCallback(() => bridge.retryLyrics(), [])

  /* --------------------------------------------------------------
   * Tamanho da janela.
   *
   * A faixa de letra embaixo da skin faz a janela crescer em vez de
   * espremer a skin: quem mede é o renderer, porque a altura depende de
   * fonte e media query.
   * ------------------------------------------------------------ */
  useEffect(() => {
    let raf = 0
    let ultimoExtra = -1
    const medir = () => {
      const strip = document.querySelector('.np')
      const extra = strip ? strip.offsetHeight : 0
      if (extra !== ultimoExtra) { ultimoExtra = extra; bridge.setExtraHeight(extra) }
    }
    raf = requestAnimationFrame(medir)
    const ro = new ResizeObserver(() => medir())
    const shell = document.querySelector('.shell')
    if (shell) ro.observe(shell)
    const strip = document.querySelector('.np')
    if (strip) ro.observe(strip)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [config, np, lyr, aviso, skin.id])

  /* --------------------------------------------------------------
   * Click-through do CD Case.
   *
   * A skin registra um hit-test (raycast no estojo). Sobre o estojo ou
   * sobre a faixa de letra, a janela captura; no vazio em volta, os
   * cliques atravessam para o app de trás.
   * ------------------------------------------------------------ */
  const hitTestRef = useRef(null)
  useEffect(() => {
    hitTestRef.current = null
    bridge.hitTest(true)
    if (!cd) return undefined
    let ultimo = true
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      let sobre
      if (!el || el.classList.contains('shell') || el === document.body || el === document.documentElement) sobre = false
      else if (el.closest('.skin-area')) sobre = hitTestRef.current ? hitTestRef.current(e.clientX, e.clientY) : true
      else sobre = true
      if (sobre !== ultimo) { ultimo = sobre; bridge.hitTest(sobre) }
    }
    window.addEventListener('pointermove', onMove)
    return () => { window.removeEventListener('pointermove', onMove); bridge.hitTest(true) }
  }, [cd])

  /* Arrastar a janela pela faixa de baixo, no CD Case.
   *
   * Região de arrasto nativa e click-through não convivem: sobre a região
   * o renderer não recebe movimento nenhum, e o hit-test perderia o
   * cursor. Então o arrasto é feito à mão, pelo processo principal. */
  const mover = useMemo(() => (!cd ? null : {
    onPointerDown: (e) => {
      if (e.button !== 0 || e.target.closest('button')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      bridge.dragWindow?.('start')
    },
    onPointerUp: () => bridge.dragWindow?.('stop'),
    onPointerCancel: () => bridge.dragWindow?.('stop'),
  }), [cd])

  const env = useMemo(() => ({
    settings,
    np,
    lyr,
    retry,
    setSettings: (p) => bridge.setSettings(p),
    setHitTest: (fn) => { hitTestRef.current = fn },
  }), [settings, np, lyr, retry])

  // arrastar um arquivo para dentro da janela
  const onDragEnter = (e) => { e.preventDefault(); dragDepth.current++; setDropping(true) }
  const onDragOver = (e) => { e.preventDefault() }
  const onDragLeave = (e) => {
    e.preventDefault()
    if (--dragDepth.current <= 0) { dragDepth.current = 0; setDropping(false) }
  }
  const onDrop = (e) => {
    e.preventDefault()
    dragDepth.current = 0
    setDropping(false)
    const file = e.dataTransfer.files?.[0]
    if (file && file.type.startsWith('audio')) playFile(file)
  }

  return (
    <>
      <style>{css}</style>

      <div
        className={`shell skin-${skin.id}${dropping ? ' dropping' : ''}`}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {config && (
          <>
            <div className={`skin-area${cd ? '' : ' drag'}`}>
              <SkinHost skinId={skin.id} frameRef={frameRef} env={env} />
            </div>

            <NowPlayingStrip
              frameRef={frameRef}
              np={np}
              lyr={lyr}
              settings={settings}
              placement={skin.lyricsPlacement}
              onRetry={retry}
              ocioso={label || 'Nothing playing'}
              aviso={aviso}
              toast={toast}
              mover={mover}
            />
          </>
        )}
      </div>
    </>
  )
}
