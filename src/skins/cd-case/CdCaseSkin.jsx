import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'

import { CASE_DIMENSIONS, camadas } from './dimensions'
import { VARIANTES } from './variants'
import { geometriaBandeja, geometriaFundo } from './geometry/tray'
import { geometriaTampa, geometriaDobradica } from './geometry/lid'
import { geometriaHub } from './geometry/hub'
import { geometriaDisco, geometriaMiolo, geometriaRotulo, geometriaBordaDisco } from './geometry/disc'
import { criarPlastico, texturaRiscos } from './materials/plastic'
import { criarMaterialDisco, criarMaterialRotulo } from './materials/holoDisc'
import { criarRotulo } from './stickers/rotulo'
import { criarAtlas } from './stickers/atlas'
import { criarEtiqueta } from './stickers/label'
import { gerarLayout, SEMENTE_PADRAO } from './stickers/layout'
import { geometriaAdesivo, criarMaterialAdesivos, criarMaterialEtiqueta } from './stickers/meshes'
import { useLidToggle } from './interaction/useLidToggle'
import { useCaseDrag, POSE } from './interaction/useCaseDrag'
import { useHitTest } from './interaction/useHitTest'
import { corDaImagem } from './color'
import DiscBar from './DiscBar'
import { suporteWebGL } from '../webgl'

const D = CASE_DIMENSIONS
const Z = camadas(D)
const ABERTURA = (D.aberturaGraus * Math.PI) / 180

// tocando: uma volta a cada ~1,8 s; pausado: para em 1,2 s
const GIRO_ALVO = (Math.PI * 2) / 1.8
const FREIO = GIRO_ALVO / 1.2
const TRANCO = 2.6
const TROCA_SAI = 0.28
const TROCA_ENTRA = 0.34

const OPACIDADE_SOMBRA = 0.38
const OPACIDADE_SOMBRA_DISCO = 0.35

/**
 * Leva a matriz de `alvo` (um plano de sombra na cena, sem matrixAutoUpdate)
 * à projeção da peça `fonte` no plano da tela, atrás de tudo (z -0,55),
 * deslocada (ox, oy).
 *
 * Os eixos X e Y da peça projetados em XY viram os eixos do plano: a
 * sombra herda o giro no plano, a inclinação em X e o deslocamento da
 * tampa aberta. De lado, o eixo X projetado encolhe até zero — então soma
 * a espessura projetada (o eixo Z da peça em XY, vezes espessura/largura),
 * e a sombra afina até a espessura do estojo em vez de sumir. Escalar X
 * ou trocar pela cos-escala não pegaria a inclinação em X nem o giro.
 *
 * Devolve a área projetada relativa (0–1) para a opacidade acompanhar: de
 * lado, a sombra é mais fina e mais fraca.
 */
function achatar(alvo, fonte, ox, oy, fracEsp) {
  const e = fonte.matrixWorld.elements
  let ax = e[0]
  let ay = e[1]
  const bx = e[4]
  const by = e[5]
  const lz = Math.hypot(e[8], e[9]) * fracEsp
  const la = Math.hypot(ax, ay)
  if (la > 1e-5) {
    const k = (la + lz) / la
    ax *= k
    ay *= k
  } else {
    ax = lz
    ay = 0
  }
  alvo.matrix.set(
    ax, bx, 0, e[12] + ox,
    ay, by, 0, e[13] + oy,
    0, 0, 1, -0.55,
    0, 0, 0, 1,
  )
  alvo.matrixWorldNeedsUpdate = true
  return Math.min(1, Math.abs(ax * by - ay * bx) / (e[0] * e[0] + e[1] * e[1] + e[2] * e[2]))
}

const NIVEIS = ['low', 'medium', 'high']
// qualidade Automática: média de 90 quadros seguidos; acima de 24 ms desce
// um nível, abaixo de 12 ms sobe um, e entre duas mudanças, no mínimo 5 s.
// Intervalos acima de 250 ms não contam: janela escondida, compilação de
// shader, o sistema engasgando — nada disso é o custo do quadro
const MONITOR = { quadros: 90, tetoMs: 250, desceMs: 24, sobeMs: 12, esperaMs: 5000 }
const DPR = { low: [1, 1], medium: [1, 1.5], high: [1, 2] }
const AMBIENTE = { low: 64, medium: 128, high: 256 }

/* --------------------------------------------------------------------
 * Iluminação: ambiente sem HDRI nenhum.
 *
 * Só retângulos, renderizados uma vez num cubemap: uma chave grande em
 * cima à esquerda, duas faixas finas (em cima e à esquerda) que fazem os
 * reflexos lineares nas quinas do plástico — o brilho típico de estojo de
 * CD —, preenchimentos fracos à direita, de frente e de trás. Sem o anel
 * de antes: era ele que pintava o círculo de reflexo atravessando o disco
 * e os adesivos, o "plane com reflexo".
 *
 * A chave e a luz direcional vêm do mesmo lado que a luz da LEITURA do
 * plástico (de cima, da esquerda), e a sombra cai para baixo e para a
 * direita: tudo conta a mesma história.
 * ------------------------------------------------------------------ */
function Luz({ qualidade }) {
  // na Baixa o cubemap tem 64 px: faixa mais fina que um texel some
  const fina = qualidade === 'low' ? 0.3 : null
  return (
    <>
      <Environment resolution={AMBIENTE[qualidade]} frames={1}>
        {/* chave */}
        <Lightformer form="rect" intensity={2.2} position={[-1.9, 1.9, 3.4]} scale={[2.4, 1.6, 1]} target={[0, 0, 0]} />
        {/* faixa de cima e faixa da esquerda */}
        <Lightformer form="rect" intensity={6} position={[0, 4.2, 1.2]} scale={[10, fina || 0.18, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={4} position={[-4.6, 0.3, 1.0]} scale={[fina || 0.16, 8, 1]} target={[0, 0, 0]} />
        {/* preenchimentos: direita, frente e trás */}
        <Lightformer form="rect" intensity={1.2} position={[4.4, -0.6, 1.6]} scale={[0.5, 6, 1]} color="#dfe6ff" target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.5} position={[0.8, 0.6, 6]} scale={[6, 4, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.6} position={[0, -3, -2]} scale={[6, 2, 1]} color="#b9c6ff" target={[0, 0, 0]} />
      </Environment>
      <ambientLight intensity={0.15} />
      <directionalLight position={[-1.8, 2.6, 3.2]} intensity={0.9} />
    </>
  )
}

/* --------------------------------------------------------------------
 * A cena
 * ------------------------------------------------------------------ */
function Cena({ frameRef, env, qualidade, autoQualidade, onCair, onSubir, tampa, controle, variante, encarte, pausado, semente, onInteracao }) {
  const { gl, camera, invalidate } = useThree()

  const raiz = useRef()
  const pivo = useRef()
  const discoGrupo = useRef()
  const tampaMesh = useRef()
  const proxyEstojo = useRef()
  const proxyTampa = useRef()
  const proxyDisco = useRef()

  /* geometria: criada uma vez, liberada no desmonte. A tampa vem em duas
   * (chapa e detalhes): cada uma vira um mesh, e as duas são liberadas */
  const geo = useMemo(() => {
    const tampa = geometriaTampa(D)
    return {
      bandeja: geometriaBandeja(D),
      fundo: geometriaFundo(D),
      tampaPlaca: tampa.placa,
      tampaDetalhes: tampa.detalhes,
      dobradica: geometriaDobradica(D),
      hub: geometriaHub(D),
      disco: geometriaDisco(D),
      miolo: geometriaMiolo(D),
      rotulo: geometriaRotulo(D),
      bordaDisco: geometriaBordaDisco(D),
      sombraDisco: new THREE.PlaneGeometry(1.36, 1.36),
      encarte: new THREE.PlaneGeometry(D.encarte.largura, D.encarte.altura),
      // as procurações do hit-test (ver useHitTest): a caixa do estojo, a
      // da tampa no espaço do pivô (a placa com folga para o aro) e o disco
      // inteiro, do furo à borda, na altura do rótulo
      proxyEstojo: new THREE.BoxGeometry(D.largura, D.altura, D.espessura),
      proxyTampa: new THREE.BoxGeometry(D.largura, D.altura, D.tampa + 0.006)
        .translate(D.largura / 2, 0, Z.tampaFundo + D.tampa / 2 - Z.dobradicaZ),
      proxyDisco: new THREE.CircleGeometry(D.disco.raio, 48)
        .translate(0, 0, D.disco.espessura + D.disco.rotulo.espessura),
    }
  }, [])
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo])
  // as procurações nunca são desenhadas (visible false); o material só
  // existe porque o raycast do Mesh lê o `side` dele
  const matProxy = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), [])
  useEffect(() => () => matProxy.dispose(), [matProxy])

  /* materiais do plástico: dependem da qualidade. Um shader só para todos;
   * o que muda por peça (alfa mínimo, corpo cinza, sulcos...) é uniform */
  const riscos = useMemo(() => texturaRiscos(), [])
  useEffect(() => () => riscos.dispose(), [riscos])
  const plastico = useMemo(() => ({
    // o fundo engrossa na borda: a placa vista pela espessura
    fundo: criarPlastico({ qualidade, lado: THREE.FrontSide, piso: 0.05, bordaGrossa: 0.22, meia: [D.largura / 2, D.altura / 2], plano: 1 }),
    // a bandeja em dois passes, costas antes da frente: as paredes têm alfa
    // 0,3–0,45, e com DoubleSide num passe só as camadas compunham fora de ordem
    bandejaTras: criarPlastico({ qualidade, lado: THREE.BackSide, piso: 0.02, corpo: 0.30, sulco: 1 }),
    bandeja: criarPlastico({ qualidade, lado: THREE.FrontSide, piso: 0.02, corpo: 0.30, sulco: 1 }),
    hub: criarPlastico({ qualidade, piso: 0.04, corpo: 0.16 }),
    miolo: criarPlastico({ qualidade, piso: 0.03, corpo: 0.06 }),
    bordaDisco: criarPlastico({ qualidade, piso: 0.10, corpo: 0.15 }),
    dobradica: criarPlastico({ qualidade, piso: 0.06, corpo: 0.25 }),
    // a tampa mora no espaço do pivô: deslocZ devolve o Z do estojo aos sulcos
    tampaPlaca: criarPlastico({ qualidade, riscos, piso: 0.025, brilhoTampa: 0.05, deslocZ: Z.dobradicaZ, plano: 1 }),
    tampaDetalhes: criarPlastico({ qualidade, piso: 0.02, corpo: 0.22, sulco: 1, deslocZ: Z.dobradicaZ }),
  }), [qualidade, riscos])
  useEffect(() => () => Object.values(plastico).forEach((m) => m.dispose()), [plastico])

  /* o disco: material por variante */
  const V = VARIANTES[variante] || VARIANTES.holo
  const disco = useMemo(() => criarMaterialDisco(V.aro, D), [V])
  useEffect(() => () => disco.material.dispose(), [disco])

  /* o rótulo: canvas único (capa ou padrão), material por variante e qualidade */
  const rotulo = useMemo(() => criarRotulo(D), [])
  useEffect(() => () => rotulo.textura.dispose(), [rotulo])
  const matRotulo = useMemo(() => criarMaterialRotulo(V.rotulo, rotulo.textura, qualidade, D), [V, rotulo, qualidade])
  useEffect(() => () => matRotulo.material.dispose(), [matRotulo])

  /* a sombra do disco no fundo da bandeja: um anel desfocado, deitado no
   * topo da placa e puxado para baixo e para a direita (longe da chave).
   * É a principal deixa de espessura do disco em repouso: na referência,
   * o fundo fica 16% mais escuro abaixo e à direita dele */
  const sombraDisco = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const ctx = c.getContext('2d')
    ctx.filter = 'blur(3px)'
    ctx.fillStyle = '#000'
    ctx.beginPath()
    ctx.arc(128, 128, 113, 0, Math.PI * 2)
    ctx.arc(128, 128, 34, 0, Math.PI * 2, true)
    ctx.fill('evenodd')
    const t = new THREE.CanvasTexture(c)
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: OPACIDADE_SOMBRA_DISCO, depthWrite: false, color: '#0b0f1e' })
    return { t, m }
  }, [])
  useEffect(() => () => { sombraDisco.t.dispose(); sombraDisco.m.dispose() }, [sombraDisco])

  /* adesivos: atlas único gerado na montagem, layout por semente */
  const atlas = useMemo(() => criarAtlas(), [])
  const etiqueta = useMemo(() => criarEtiqueta(), [])
  const matAdesivos = useMemo(() => criarMaterialAdesivos(atlas), [atlas])
  const matEtiqueta = useMemo(() => criarMaterialEtiqueta(etiqueta.textura), [etiqueta])
  useEffect(() => () => {
    atlas.mapa.dispose()
    atlas.mascara.dispose()
    etiqueta.textura.dispose()
    matAdesivos.material.dispose()
    matEtiqueta.dispose()
  }, [atlas, etiqueta, matAdesivos, matEtiqueta])

  /* capa: uma imagem só, para o rótulo, o encarte e a cor de acento */
  const np = env.np
  const [arte, setArte] = useState(null)
  const [acento, setAcento] = useState(null)
  useEffect(() => {
    let vivo = true
    const url = np && np.artworkUrl
    if (!url) { setArte(null); setAcento(null); return () => { vivo = false } }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => { if (vivo) { setArte(img); setAcento(corDaImagem(img)) } }
    img.onerror = () => { if (vivo) { setArte(null); setAcento(null) } }
    img.src = url
    return () => { vivo = false }
  }, [np && np.artworkUrl])
  const capa = useMemo(() => {
    if (!arte) return null
    const t = new THREE.Texture(arte)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  }, [arte])
  useEffect(() => () => capa && capa.dispose(), [capa])
  // o encarte: a mesma capa, num material próprio, trocado (e liberado) junto com ela
  const matEncarte = useMemo(() => (capa ? new THREE.MeshStandardMaterial({ map: capa, roughness: 0.55 }) : null), [capa])
  useEffect(() => () => matEncarte && matEncarte.dispose(), [matEncarte])

  const ultimoRotulo = useRef(null)
  useEffect(() => {
    const titulo = np ? np.title : '—'
    const artista = np ? np.artist : ''
    const args = { imagem: arte, titulo, artista, acento, estilo: V.rotulo }
    ultimoRotulo.current = args
    etiqueta.desenhar(args)
    rotulo.desenhar(args)
    matRotulo.uniforms.uFoil.value = arte ? V.rotulo.foilCapa : V.rotulo.foil
    invalidate()
  }, [arte, acento, np && np.title, np && np.artist, V, etiqueta, rotulo, matRotulo, invalidate])

  /* O primeiro desenho dos canvas sai antes da webfont chegar, com a
   * fonte de reserva (ou um negrito sintetizado). Quando os pesos que o
   * rótulo e a etiqueta usam carregam, redesenha uma vez com os últimos
   * argumentos. O `ready` antes é porque a fonte vem de um @import: se a
   * skin monta antes dele chegar, o load não acha @font-face nenhuma e
   * resolve vazio na hora. Falhar aqui (offline) só mantém a reserva. */
  useEffect(() => {
    let vivo = true
    if (!document.fonts) return undefined
    document.fonts.ready.then(() => Promise.all([
      document.fonts.load("600 15px 'JetBrains Mono'"),
      document.fonts.load("700 76px 'JetBrains Mono'"),
    ])).then(() => {
      const args = ultimoRotulo.current
      if (!vivo || !args) return
      etiqueta.desenhar(args)
      rotulo.desenhar(args)
      invalidate()
    }).catch(() => {})
    return () => { vivo = false }
  }, [etiqueta, rotulo, invalidate])

  const comCapa = Boolean(arte)
  const adesivos = useMemo(() => gerarLayout(semente, D, { comCapa }).map((a) => ({
    ...a,
    geometria: a.id === 'label'
      ? geometriaAdesivo(null, etiqueta.proporcao, a.escala)
      : geometriaAdesivo(atlas.celulas[a.id], 1, a.escala),
  })), [semente, atlas, etiqueta, comCapa])
  useEffect(() => () => adesivos.forEach((a) => a.geometria.dispose()), [adesivos])

  // nada tocando: estojo fechado
  const temFaixa = Boolean(np)
  useEffect(() => {
    if (!temFaixa) { tampa.toggle(false); invalidate() }
  }, [temFaixa, tampa, invalidate])

  /* a sombra: um retângulo desfocado atrás do estojo, deslocado para baixo
   * e para a direita — o estojo flutuando na frente da tela, como na
   * referência. Um plano com textura em vez de ContactShadows: nenhum passe
   * de render a mais, e a sombra de um objeto de frente para a câmera cai
   * atrás dele, não num chão que ninguém vê.
   *
   * Duas: a do estojo e a da tampa (a mesma geometria levada meia largura
   * para a direita, porque a origem da tampa é o eixo da dobradiça). A
   * cada quadro, cada uma vira a projeção da matriz da sua peça — ver
   * `achatar`. Preta pura e com blend MAX: onde as duas se cruzam não
   * escurece em dobro, e com rgb 0 o MAX mantém a saída pré-multiplicada
   * válida na janela transparente (uma cor ali viraria brilho no desktop
   * escuro). */
  const sombra = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const ctx = c.getContext('2d')
    ctx.filter = 'blur(22px)'
    ctx.fillStyle = '#000'
    ctx.beginPath()
    ctx.roundRect(48, 48, 160, 160, 18)
    ctx.fill()
    const t = new THREE.CanvasTexture(c)
    const m = new THREE.MeshBasicMaterial({
      map: t,
      color: '#000000',
      transparent: true,
      opacity: OPACIDADE_SOMBRA,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendEquationAlpha: THREE.MaxEquation,
    })
    const mt = m.clone()
    const g = new THREE.PlaneGeometry(D.largura * 1.6, D.altura * 1.6)
    const gt = g.clone().translate(D.largura / 2, 0, 0)
    return { t, m, mt, g, gt }
  }, [])
  useEffect(() => () => {
    sombra.t.dispose()
    sombra.m.dispose()
    sombra.mt.dispose()
    sombra.g.dispose()
    sombra.gt.dispose()
  }, [sombra])
  const sombraRef = useRef()
  const sombraTampaRef = useRef()

  /* gestos e hit-test: só nas procurações. O App chama o hit-test a cada
   * movimento do mouse (click-through), e as malhas de verdade passam de
   * 25 mil triângulos */
  const alvos = useCallback(() => [proxyEstojo.current, proxyTampa.current, proxyDisco.current], [])
  const pick = useHitTest({ gl, camera, alvos, registrar: env.setHitTest })

  const centroDisco = useCallback(() => {
    const r = gl.domElement.getBoundingClientRect()
    const p = new THREE.Vector3()
    if (discoGrupo.current) discoGrupo.current.getWorldPosition(p)
    p.project(camera)
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
  }, [gl, camera])

  const drag = useCaseDrag({
    alvo: useCallback(() => gl.domElement, [gl]),
    pick,
    centroDisco,
    tampaAberta: useCallback(() => tampa.aberta(), [tampa]),
    onClique: useCallback(() => { tampa.toggle(); onInteracao('abrir'); invalidate() }, [tampa, onInteracao, invalidate]),
    onDuploDisco: controle.embaralhar,
    onInteracao: useCallback(() => onInteracao('girar'), [onInteracao]),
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
  const giro = useRef({ w: 0, ultimaFaixa: -1, grave: 0, agudo: 0 })
  const troca = controle.troca
  const monitor = useRef(null)
  if (!monitor.current) monitor.current = { ult: 0, soma: 0, n: 0, mudou: performance.now() }

  useFrame((_s, dtBruto) => {
    const dt = Math.min(0.05, dtBruto)
    const f = frameRef.current
    const g = giro.current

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

    const mexeGesto = drag.step(dt)
    const mexeTampa = tampa.step(dt)
    const st = drag.estado

    if (raiz.current) {
      raiz.current.rotation.set(st.rotX + st.tiltX, st.rotY + st.tiltY, POSE.z)
      raiz.current.scale.setScalar(st.zoom * 0.92)
      // aberta, a tampa sai para a esquerda: o estojo anda um pouco para a
      // direita (com a câmera mais perto, a borda de lá da tampa aumenta mais)
      raiz.current.position.x = 0.30 * tampa.estado.x
    }
    if (pivo.current) pivo.current.rotation.y = -tampa.estado.x * ABERTURA

    /* as sombras: a projeção das matrizes de agora, então herdam o giro no
     * plano, a inclinação e a tampa aberta, e afinam de lado */
    if (raiz.current && sombraRef.current && sombraTampaRef.current && tampaMesh.current) {
      raiz.current.updateMatrixWorld(true)
      const esc = st.zoom * 0.92
      const area = achatar(sombraRef.current, raiz.current, 0.14 * esc, -0.17 * esc, D.espessura / D.largura)
      sombra.m.opacity = OPACIDADE_SOMBRA * (0.3 + 0.7 * area)
      const at = achatar(sombraTampaRef.current, tampaMesh.current, 0.14 * esc, -0.17 * esc, D.tampa / D.largura)
      sombra.mt.opacity = OPACIDADE_SOMBRA * (0.3 + 0.7 * at) * Math.min(1, tampa.estado.x * 3)
      // fechada, a da tampa some debaixo da do estojo: nem desenha
      sombraTampaRef.current.visible = tampa.estado.x > 1e-3
    }

    /* giro do disco */
    const tocando = !pausado && (f.np ? f.playing : f.level > 0.02)
    if (f.trackChangedAt !== g.ultimaFaixa) {
      if (g.ultimaFaixa !== -1 && f.np) g.w -= TRANCO     // o tranco da troca de faixa
      g.ultimaFaixa = f.trackChangedAt
    }
    let delta
    if (st.modo === 'scratch') {
      delta = st.scratchDelta
      st.scratchDelta = 0
      g.w = st.scratchW
    } else {
      if (tocando) g.w += (GIRO_ALVO - g.w) * (1 - Math.exp(-dt * 2.2))
      else g.w = Math.sign(g.w) * Math.max(0, Math.abs(g.w) - FREIO * dt)
      delta = g.w * dt
    }
    if (discoGrupo.current) discoGrupo.current.rotation.z += delta

    /* reação ao áudio: o grave estica a iridescência, o agudo acende o grão */
    g.grave += ((tocando ? f.bass : 0) - g.grave) * (1 - Math.exp(-dt * 10))
    g.agudo += ((tocando ? f.treble : 0) - g.agudo) * (1 - Math.exp(-dt * 12))
    disco.material.iridescenceThicknessRange[1] = V.aro.faixa[1] + g.grave * 650
    disco.uniforms.uTreble.value = Math.min(1, g.agudo * 2.2)
    disco.uniforms.uGrave.value = g.grave
    matRotulo.uniforms.uGrave.value = g.grave

    /* pulso da troca de linha da letra */
    const pulso = Math.exp(-((performance.now() - f.lineChangedAt) / 1000) * 6)
    matAdesivos.uniforms.uPulso.value = pulso
    matEtiqueta.emissiveIntensity = pulso * 0.35
    matRotulo.uniforms.uPulso.value = pulso

    /* troca de disco: o atual sobe e sai, o novo desce e entra */
    let mexeTroca = false
    if (troca.fase === 'sai' && tampa.estado.x < 0.85) {
      /* A saída espera a tampa: com a mola, o disco chegava ao plano da
       * tampa (~0,12 s) com ela só 35% aberta e passava através dela. Se a
       * fecharam no meio da espera, a troca desiste (senão ficaria
       * esperando, e travando outras trocas, até alguém abrir de novo). */
      if (tampa.aberta()) mexeTroca = true
      else { troca.fase = null; troca.proxima = null }
    } else if (troca.fase && discoGrupo.current) {
      troca.t += dt
      const dur = troca.fase === 'sai' ? TROCA_SAI : TROCA_ENTRA
      const p = Math.min(1, troca.t / dur)
      const e = troca.fase === 'sai' ? p * p : 1 - (1 - p) * (1 - p)
      const fora = troca.fase === 'sai' ? e : 1 - e
      // Z na frente de Y: o disco sobe do poço antes de deslizar, e passa
      // por cima das paredes e nervuras em vez de atravessá-las
      const fz = Math.min(1, fora * 4)
      discoGrupo.current.position.z = Z.discoFundo + fz * 0.35
      discoGrupo.current.position.y = fora * 1.7
      sombraDisco.m.opacity = OPACIDADE_SOMBRA_DISCO * (1 - fora)
      if (p >= 1) {
        if (troca.fase === 'sai') { troca.fase = 'entra'; troca.t = 0; controle.aplicarVariante() }
        else { troca.fase = null; discoGrupo.current.position.y = 0; discoGrupo.current.position.z = Z.discoFundo; sombraDisco.m.opacity = OPACIDADE_SOMBRA_DISCO }
      }
      mexeTroca = true
    }

    animando.current = mexeGesto || mexeTampa || mexeTroca || Math.abs(g.w) > 1e-3 || pulso > 0.01
  })

  const cx = D.disco.centroX

  /* Ordem de desenho dos transparentes, que não escrevem profundidade e
   * por isso pintam na ordem em que chegam: as sombras projetadas (-2, e
   * antes de tudo: o blend MAX delas só fica certo sobre o vazio), o fundo
   * (-1), a sombra do disco deitada nele (0), o hub (1), as costas da
   * bandeja (1,9), a frente dela com o miolo, a borda do disco e a
   * dobradiça (2) e por fim a tampa (3). Com o fundo depois do hub, o véu
   * dele apagava os anéis. */
  return (
    <>
    {/* fora da raiz: a matriz delas é montada à mão a cada quadro */}
    <mesh ref={sombraRef} geometry={sombra.g} material={sombra.m} renderOrder={-2} matrixAutoUpdate={false} frustumCulled={false} />
    <mesh ref={sombraTampaRef} geometry={sombra.gt} material={sombra.mt} renderOrder={-2} matrixAutoUpdate={false} frustumCulled={false} />
    <group ref={raiz}>
      <mesh geometry={geo.fundo} material={plastico.fundo} renderOrder={-1} />
      <mesh geometry={geo.bandeja} material={plastico.bandejaTras} renderOrder={1.9} />
      <mesh geometry={geo.bandeja} material={plastico.bandeja} renderOrder={2} />
      <mesh ref={proxyEstojo} geometry={geo.proxyEstojo} material={matProxy} userData={{ parte: 'bandeja' }} visible={false} />

      {/* o encarte, atrás da placa do fundo: só com capa */}
      {encarte && matEncarte && (
        <mesh geometry={geo.encarte} material={matEncarte} position={[0, 0, Z.encarte]} />
      )}

      <mesh geometry={geo.sombraDisco} material={sombraDisco.m} position={[cx + 0.02, -0.03, Z.baseFrente + 0.0006]} renderOrder={0} />
      <mesh geometry={geo.hub} material={plastico.hub} position={[cx, 0, Z.hubFundo]} renderOrder={1} />

      <group ref={discoGrupo} position={[cx, 0, Z.discoFundo]}>
        <mesh geometry={geo.disco} material={disco.material} />
        <mesh ref={proxyDisco} geometry={geo.proxyDisco} material={matProxy} userData={{ parte: 'disco' }} visible={false} />
        <mesh geometry={geo.rotulo} material={matRotulo.material} />
        <mesh geometry={geo.bordaDisco} material={plastico.bordaDisco} renderOrder={2} />
        <mesh geometry={geo.miolo} material={plastico.miolo} renderOrder={2} />
        {V.adesivos && adesivos.map((a, i) => (
          <mesh
            key={`${semente}:${i}`}
            geometry={a.geometria}
            material={a.id === 'label' ? matEtiqueta : matAdesivos.material}
            position={[Math.cos(a.angulo) * a.raio, Math.sin(a.angulo) * a.raio, D.disco.espessura + D.disco.rotulo.espessura + 0.0008 + i * 0.0002]}
            rotation={[0, 0, a.angulo + a.rotacao - Math.PI / 2]}
            scale={a.escala}
            renderOrder={1}
          />
        ))}
      </group>

      {/* os nós da dobradiça, recuados para dentro da silhueta; o eixo de
        * giro da tampa (o pivô) continua na lateral */}
      <mesh geometry={geo.dobradica} material={plastico.dobradica} position={[-D.largura / 2 + D.dobradica.recuo, 0, Z.dobradicaZ]} renderOrder={2} />

      <group ref={pivo} position={[-D.largura / 2, 0, Z.dobradicaZ]}>
        <mesh ref={tampaMesh} geometry={geo.tampaPlaca} material={plastico.tampaPlaca} renderOrder={3} />
        <mesh geometry={geo.tampaDetalhes} material={plastico.tampaDetalhes} renderOrder={3} />
        <mesh ref={proxyTampa} geometry={geo.proxyTampa} material={matProxy} userData={{ parte: 'tampa' }} visible={false} />
      </group>
    </group>
    </>
  )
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
    if (settings.cdVariant && !controle.troca.fase) setVariante(settings.cdVariant)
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

  const controle = useMemo(() => ({
    troca: { fase: null, t: 0, proxima: null },
    embaralhar: () => {
      setSemente((s) => (s * 1103515245 + 12345) >>> 0)
      invalidar.current()
    },
    aplicarVariante: () => {},
  }), [])
  controle.aplicarVariante = () => {
    const v = controle.troca.proxima
    if (!v) return
    setVariante(v)
    setSettings({ cdVariant: v })
  }

  const trocarDisco = (v) => {
    if (v === variante || controle.troca.fase) return
    // fechado, o disco sairia atravessando a tampa
    if (!tampa.aberta()) { tampa.toggle(true); setAberta(true) }
    controle.troca.proxima = v
    controle.troca.fase = 'sai'
    controle.troca.t = 0
    invalidar.current()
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
        <Luz qualidade={qualidade} />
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
