import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'

import { createCdCaseScene } from '../../../noise-core/cd-case/scene.js'
import { criarAmbiente } from '../../../noise-core/cd-case/environment.js'
import { SEMENTE_PADRAO } from '../../../noise-core/cd-case/stickers/layout.js'
import { useLidToggle } from './interaction/useLidToggle'
import { useCaseDrag } from './interaction/useCaseDrag'
import { useHitTest } from './interaction/useHitTest'
import DiscBar from './DiscBar'
import { suporteWebGL } from '../webgl'

/* O estojo em si — geometria, materiais, adesivos, rótulo, sombras, giro
 * do disco, troca de disco e a luz — mora em noise-core/cd-case, em three
 * puro, e é o mesmo que a demo web do portfólio desenha. Aqui ficam o
 * Canvas do React Three Fiber, a qualidade automática, a dica e a barra
 * de discos: a parte que é do app. */

const NIVEIS = ['low', 'medium', 'high']
// qualidade Automática: média de 90 quadros seguidos; acima de 24 ms desce
// um nível, abaixo de 12 ms sobe um, e entre duas mudanças, no mínimo 5 s.
// Intervalos acima de 250 ms não contam: janela escondida, compilação de
// shader, o sistema engasgando — nada disso é o custo do quadro
const MONITOR = { quadros: 90, tetoMs: 250, desceMs: 24, sobeMs: 12, esperaMs: 5000 }
const DPR = { low: [1, 1], medium: [1, 1.5], high: [1, 2] }

/* --------------------------------------------------------------------
 * A cena: hospeda a do núcleo dentro do React Three Fiber
 * ------------------------------------------------------------------ */
function Cena({ frameRef, env, qualidade, autoQualidade, onCair, onSubir, tampa, controle, variante, encarte, pausado, semente, onInteracao }) {
  const { gl, camera, invalidate, scene } = useThree()

  // criada uma vez; as trocas de qualidade, disco, encarte e adesivos vão
  // pelos setters, sem refazer geometria nenhuma
  const caso = useMemo(() => createCdCaseScene({
    qualidade, variante, encarte, semente, tampa, invalidar: invalidate,
  }), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => caso.dispose(), [caso])

  useEffect(() => { caso.setQualidade(qualidade) }, [caso, qualidade])
  useEffect(() => { caso.setVariante(variante) }, [caso, variante])
  useEffect(() => { caso.setEncarte(encarte) }, [caso, encarte])
  useEffect(() => { caso.setSemente(semente) }, [caso, semente])
  useEffect(() => { caso.setFaixa(env.np) }, [caso, env.np])

  // a luz: o cubemap de retângulos, refeito quando a qualidade muda
  useLayoutEffect(() => {
    const amb = criarAmbiente(gl, qualidade)
    const antes = scene.environment
    scene.environment = amb.textura
    invalidate()
    return () => { scene.environment = antes; amb.dispose() }
  }, [gl, scene, qualidade, invalidate])

  // a barra de discos pede a troca por aqui; a cena anima e avisa no meio
  controle.trocar = (v) => caso.trocar(v, controle.aplicarVariante)
  controle.emTroca = () => Boolean(caso.troca.fase)

  /* gestos e hit-test: só nas procurações. O App chama o hit-test a cada
   * movimento do mouse (click-through), e as malhas de verdade passam de
   * 25 mil triângulos */
  const pick = useHitTest({ gl, camera, alvos: caso.alvos, registrar: env.setHitTest })

  const drag = useCaseDrag({
    alvo: useCallback(() => gl.domElement, [gl]),
    pick,
    centroDisco: () => caso.centroDisco(camera, gl.domElement),
    tampaAberta: () => tampa.aberta(),
    onClique: () => { tampa.toggle(); onInteracao('abrir'); invalidate() },
    onDuploDisco: controle.embaralhar,
    onInteracao: () => onInteracao('girar'),
    acordar: invalidate,
  })

  /* frameloop sob demanda: só desenha quando algo mexe */
  const animando = useRef(true)
  useEffect(() => {
    let raf = 0
    const vigia = () => {
      const f = frameRef.current
      const agora = performance.now()
      if (animando.current
          || (f.playing && !pausado)
          || agora - f.lineChangedAt < 900
          || agora - f.trackChangedAt < 1500) invalidate()
      raf = requestAnimationFrame(vigia)
    }
    vigia()
    return () => cancelAnimationFrame(raf)
  }, [frameRef, invalidate, pausado])

  /* o quadro */
  const monitor = useRef(null)
  if (!monitor.current) monitor.current = { ult: 0, soma: 0, n: 0, mudou: performance.now() }

  useFrame((_s, dtBruto) => {
    /* Qualidade Automática. O PerformanceMonitor do drei fazia média de
     * quadros por segundo — sob demanda e com a música pausada, os quadros
     * esparsos do hover davam bem menos de 1 fps, ele baixava a qualidade
     * e, depois de três idas e vindas, prendia na Baixa para sempre (DPR 1,
     * ambiente de 64 px, sem clearcoat). Aqui só contam intervalos entre
     * quadros seguidos: os que vêm de um quadro que pediu o próximo
     * (`animando`). Ficar parado não parece lentidão — e, ao contrário de
     * um corte fixo em 50 ms, uma GPU que só faz 15 fps ainda é medida e
     * desce de nível. */
    if (autoQualidade) {
      const m = monitor.current
      const agora = performance.now()
      const iv = agora - m.ult
      if (animando.current && iv < MONITOR.tetoMs) { m.soma += iv; m.n++ }
      m.ult = agora
      if (m.n >= MONITOR.quadros) {
        const ms = m.soma / m.n
        if (agora - m.mudou > MONITOR.esperaMs) {
          if (ms > MONITOR.desceMs) { onCair(); m.mudou = agora }
          else if (ms < MONITOR.sobeMs) { onSubir(); m.mudou = agora }
        }
        m.soma = 0
        m.n = 0
      }
    }

    animando.current = caso.update(dtBruto, frameRef.current, drag, pausado)
  })

  return caso.objetos.map((o) => <primitive key={o.uuid} object={o} />)
}

/* --------------------------------------------------------------------
 * A skin: canvas, qualidade, dica e a barra de discos
 * ------------------------------------------------------------------ */
export default function CdCaseSkin({ frameRef, env }) {
  const { settings, setSettings } = env
  const { gl2 } = suporteWebGL()

  // qualidade: a pedida, ou a que o monitor da cena achar (Automática);
  // sem WebGL2, sempre a baixa
  const [nivelAuto, setNivelAuto] = useState('medium')
  const pedida = settings.quality || 'auto'
  const autoQualidade = gl2 && pedida === 'auto'
  const qualidade = !gl2 ? 'low' : autoQualidade ? nivelAuto : pedida
  /* Um nível que não aguentou vira teto: não sobe de novo para ele. Numa
   * tela de 120 Hz a Média roda a ~8 ms e pediria a Alta; se a Alta passa
   * de 24 ms, sem o teto a qualidade trocaria a cada 5 s, para sempre. */
  const tetoAuto = useRef(NIVEIS.length - 1)
  const cairAuto = useCallback(() => {
    const i = NIVEIS.indexOf(nivelAuto)
    if (i <= 0) return
    tetoAuto.current = i - 1
    setNivelAuto(NIVEIS[i - 1])
  }, [nivelAuto])
  const subirAuto = useCallback(() => {
    const i = NIVEIS.indexOf(nivelAuto)
    if (i >= tetoAuto.current) return
    setNivelAuto(NIVEIS[i + 1])
  }, [nivelAuto])

  const tampa = useLidToggle()
  const [aberta, setAberta] = useState(false)
  const [pausado, setPausado] = useState(false)
  const [semente, setSemente] = useState(SEMENTE_PADRAO)
  const [variante, setVariante] = useState(settings.cdVariant || 'holo')
  const invalidar = useRef(() => {})

  // a variante salva pode mudar por fora (outra janela, reinício)
  useEffect(() => {
    if (settings.cdVariant && !controle.emTroca()) setVariante(settings.cdVariant)
  }, [settings.cdVariant]) // eslint-disable-line react-hooks/exhaustive-deps

  /* dica "tap the case to open it · drag to turn it": some depois dos primeiros usos */
  const [dica, setDica] = useState((settings.hintsSeen || 0) < 3)
  const contou = useRef(false)
  const onInteracao = useCallback(() => {
    setAberta(tampa.aberta())
    if (contou.current) return
    contou.current = true
    setDica(false)
    setSettings({ hintsSeen: (settings.hintsSeen || 0) + 1 })
  }, [tampa, setSettings, settings.hintsSeen])

  /* A troca de disco anima na cena do núcleo; `trocar` e `emTroca` são
   * ligados pelo Cena quando ele monta. No meio da troca (o disco velho
   * saiu), a cena já pôs o novo e avisa aqui, para lembrar a escolha. */
  const controle = useMemo(() => ({
    trocar: () => false,
    emTroca: () => false,
    embaralhar: () => {
      setSemente((s) => (s * 1103515245 + 12345) >>> 0)
      invalidar.current()
    },
    aplicarVariante: () => {},
  }), [])
  controle.aplicarVariante = (v) => {
    setVariante(v)
    setSettings({ cdVariant: v })
  }

  const trocarDisco = (v) => {
    if (v === variante) return
    if (controle.trocar(v)) setAberta(tampa.aberta())
  }

  const abrir = () => { tampa.toggle(); setAberta(tampa.aberta()); onInteracao(); invalidar.current() }

  return (
    <div className="skin-canvas cd-skin">
      <Canvas
        frameloop="demand"
        dpr={DPR[qualidade]}
        camera={{ fov: 38, position: [0, 0.05, 4.4], near: 0.1, far: 30 }}
        gl={{ alpha: true, antialias: qualidade !== 'low', powerPreference: 'default' }}
        onCreated={({ gl, invalidate }) => {
          // o vazio continua vazio: o que está atrás do estojo é o desktop
          gl.setClearColor(0x000000, 0)
          /* Neutral no lugar do ACES: o ACES leva 1,0 a ~0,8 e puxa os
           * matizes — acinzentava a borda dos adesivos e tiraria a capa do
           * álbum do tom no rótulo. O plástico nem passa por aqui
           * (toneMapped: false): a cor dele já sai pronta da LEITURA. */
          gl.toneMapping = THREE.NeutralToneMapping
          gl.toneMappingExposure = 1.0
          invalidar.current = invalidate
        }}
      >
        <Cena
          frameRef={frameRef}
          env={env}
          qualidade={qualidade}
          autoQualidade={autoQualidade}
          onCair={cairAuto}
          onSubir={subirAuto}
          tampa={tampa}
          controle={controle}
          variante={variante}
          encarte={settings.cdInlay !== false}
          pausado={pausado}
          semente={semente}
          onInteracao={onInteracao}
        />
      </Canvas>

      {dica && <p className="cd-dica">Tap the case to open it · drag to turn it</p>}

      <DiscBar
        variante={variante}
        aberta={aberta}
        encarte={settings.cdInlay !== false}
        pausado={pausado}
        onVariante={trocarDisco}
        onAbrir={abrir}
        onEncarte={() => setSettings({ cdInlay: settings.cdInlay === false })}
        onPausar={() => { setPausado((p) => !p); invalidar.current() }}
      />
    </div>
  )
}
