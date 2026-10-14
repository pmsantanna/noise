import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei'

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

const NIVEIS = ['low', 'medium', 'high']
const DPR = { low: [1, 1], medium: [1, 1.5], high: [1, 2] }
const AMBIENTE = { low: 64, medium: 128, high: 256 }

/* --------------------------------------------------------------------
 * Iluminação: ambiente sem HDRI nenhum.
 *
 * Três faixas retangulares e um anel, renderizados uma vez num cubemap.
 * São eles que fazem os reflexos lineares nas quinas do plástico — o
 * brilho típico de estojo de CD — e o arco claro que corre pelo disco.
 * ------------------------------------------------------------------ */
function Luz({ qualidade }) {
  /* Ordem de desenho dos transparentes, que não escrevem profundidade e
   * por isso pintam na ordem em que chegam: sombra, fundo fosco, hub,
   * miolo e paredes, e por fim a tampa. Com o fundo depois do hub, o véu
   * claro dele apagava os anéis. */
  return (
    <>
      <Environment resolution={AMBIENTE[qualidade]} frames={1}>
        <Lightformer form="rect" intensity={4.5} position={[0, 3.2, 2]} scale={[9, 0.35, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={3} position={[-4.5, 0.6, 1.5]} scale={[0.3, 7, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={2} position={[4.2, -0.8, 2.4]} scale={[0.6, 6, 1]} target={[0, 0, 0]} />
        <Lightformer form="ring" intensity={3} position={[0.6, 0.4, 5]} scale={2.4} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.6} position={[0, -3, -2]} scale={[6, 2, 1]} color="#b9c6ff" target={[0, 0, 0]} />
      </Environment>
      <ambientLight intensity={0.2} />
      <directionalLight position={[1.5, 2.5, 4]} intensity={0.6} />
    </>
  )
}

/* --------------------------------------------------------------------
 * A cena
 * ------------------------------------------------------------------ */
function Cena({ frameRef, env, qualidade, tampa, controle, variante, encarte, pausado, semente, onInteracao }) {
  const { gl, camera, invalidate } = useThree()

  const raiz = useRef()
  const pivo = useRef()
  const discoGrupo = useRef()
  const tampaMesh = useRef()
  const bandejaMesh = useRef()
  const paredesMesh = useRef()
  const discoMesh = useRef()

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
    }
  }, [])
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo])

  /* materiais do plástico: dependem da qualidade */
  const riscos = useMemo(() => texturaRiscos(), [])
  useEffect(() => () => riscos.dispose(), [riscos])
  const plastico = useMemo(() => ({
    bandeja: criarPlastico({ qualidade, riscos, modo: 'vidro', piso: 0.015 }),
    fundo: criarPlastico({ qualidade, modo: 'fosco', piso: 0.18 }),
    tampa: criarPlastico({ qualidade, riscos, modo: 'tampa' }),
    // o resto é vidro também: transparente e sem escrita de profundidade,
    // para cada camada aparecer através das outras (o hub pelo furo do
    // disco, a moldura interna pela tampa)
    dobradica: criarPlastico({ qualidade, modo: 'vidro', piso: 0.12 }),
    hub: criarPlastico({ qualidade, modo: 'vidro', piso: 0.06, limiar: 0.32 }),
    miolo: criarPlastico({ qualidade, modo: 'vidro', piso: 0.06, limiar: 0.32 }),
    bordaDisco: criarPlastico({ qualidade, modo: 'vidro', piso: 0.12 }),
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

  /* a sombra do disco no fundo da bandeja: um anel desfocado */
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
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.32, depthWrite: false, color: '#0b0f1e' })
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
   * atrás dele, não num chão que ninguém vê. */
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
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.38, depthWrite: false, color: '#0b0f1e' })
    const g = new THREE.PlaneGeometry(D.largura * 1.6, D.altura * 1.6)
    return { t, m, g }
  }, [])
  useEffect(() => () => { sombra.t.dispose(); sombra.m.dispose(); sombra.g.dispose() }, [sombra])
  const sombraRef = useRef()

  /* gestos e hit-test */
  const alvos = useCallback(() => [tampaMesh.current, bandejaMesh.current, paredesMesh.current, discoMesh.current], [])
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

  useFrame((_s, dtBruto) => {
    const dt = Math.min(0.05, dtBruto)
    const f = frameRef.current
    const g = giro.current

    const mexeGesto = drag.step(dt)
    const mexeTampa = tampa.step(dt)
    const st = drag.estado

    if (raiz.current) {
      raiz.current.rotation.set(st.rotX + st.tiltX, st.rotY + st.tiltY, POSE.z)
      raiz.current.scale.setScalar(st.zoom * 0.92)
      // aberta, a tampa sai para a esquerda: o estojo anda um pouco para a direita
      raiz.current.position.x = 0.24 * tampa.estado.x
    }
    if (sombraRef.current) {
      // a sombra segue o estojo e se alarga com a tampa aberta
      const a = tampa.estado.x
      sombraRef.current.position.set(0.14 - 0.08 * a, -0.17, -0.55)
      sombraRef.current.scale.set((1 + 0.55 * a) * st.zoom * 0.92, st.zoom * 0.92, 1)
      sombraRef.current.rotation.z = st.rotY * 0.05
    }
    if (pivo.current) pivo.current.rotation.y = -tampa.estado.x * ABERTURA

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
    if (troca.fase && discoGrupo.current) {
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
      sombraDisco.m.opacity = 0.32 * (1 - fora)
      if (p >= 1) {
        if (troca.fase === 'sai') { troca.fase = 'entra'; troca.t = 0; controle.aplicarVariante() }
        else { troca.fase = null; discoGrupo.current.position.y = 0; discoGrupo.current.position.z = Z.discoFundo; sombraDisco.m.opacity = 0.32 }
      }
      mexeTroca = true
    }

    animando.current = mexeGesto || mexeTampa || mexeTroca || Math.abs(g.w) > 1e-3 || pulso > 0.01
  })

  const cx = D.disco.centroX

  /* Ordem de desenho dos transparentes, que não escrevem profundidade e
   * por isso pintam na ordem em que chegam: sombra, fundo fosco, hub,
   * miolo e paredes, e por fim a tampa. Com o fundo depois do hub, o véu
   * claro dele apagava os anéis. */
  return (
    <>
    <mesh ref={sombraRef} geometry={sombra.g} material={sombra.m} renderOrder={-2} />
    <group ref={raiz}>
      <mesh ref={bandejaMesh} geometry={geo.fundo} material={plastico.fundo} userData={{ parte: 'bandeja' }} renderOrder={-1} />
      <mesh ref={paredesMesh} geometry={geo.bandeja} material={plastico.bandeja} userData={{ parte: 'bandeja' }} renderOrder={2} />

      {encarte && capa && (
        <mesh geometry={geo.encarte} position={[0, 0, Z.encarte]}>
          <meshStandardMaterial map={capa} roughness={0.55} />
        </mesh>
      )}

      <mesh geometry={geo.sombraDisco} material={sombraDisco.m} position={[cx + 0.008, -0.012, Z.encarte + 0.001]} />
      <mesh geometry={geo.hub} material={plastico.hub} position={[cx, 0, Z.hubFundo]} renderOrder={1} />

      <group ref={discoGrupo} position={[cx, 0, Z.discoFundo]}>
        <mesh ref={discoMesh} geometry={geo.disco} material={disco.material} userData={{ parte: 'disco' }} />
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
        <mesh ref={tampaMesh} geometry={geo.tampaPlaca} material={plastico.tampa} userData={{ parte: 'tampa' }} renderOrder={3} />
        <mesh geometry={geo.tampaDetalhes} material={plastico.tampa} renderOrder={3} />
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

  // qualidade: a pedida, ou a que o PerformanceMonitor achar (Automática);
  // sem WebGL2, sempre a baixa
  const [nivelAuto, setNivelAuto] = useState('medium')
  const pedida = settings.quality || 'auto'
  const qualidade = !gl2 ? 'low' : pedida === 'auto' ? nivelAuto : pedida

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
        camera={{ fov: 30, position: [0, 0.05, 5.1], near: 0.1, far: 30 }}
        gl={{ alpha: true, antialias: qualidade !== 'low', powerPreference: 'default' }}
        onCreated={({ gl, invalidate }) => {
          gl.setClearColor(0x000000, 0)
          /* O three, antes do passe de transmissão, troca o fundo
           * transparente por branco a 50% (renderTransmissionPass: "if
           * clearAlpha < 1, setClearColor(0xffffff, 0.5)"). Numa página
           * isso evita refração preta; numa janela transparente sobre a
           * área de trabalho, deixa o plástico leitoso e opaco. Aqui o
           * vazio continua vazio: o que está atrás do estojo é o desktop. */
          const original = gl.setClearColor.bind(gl)
          gl.setClearColor = (cor, alfa) => (cor === 0xffffff && alfa === 0.5 ? original(0x000000, 0) : original(cor, alfa))
          gl.toneMapping = THREE.ACESFilmicToneMapping
          invalidar.current = invalidate
        }}
      >
        {pedida === 'auto' && gl2 && (
          <PerformanceMonitor
            flipflops={3}
            onDecline={() => setNivelAuto((n) => NIVEIS[Math.max(0, NIVEIS.indexOf(n) - 1)])}
            onIncline={() => setNivelAuto((n) => NIVEIS[Math.min(2, NIVEIS.indexOf(n) + 1)])}
            onFallback={() => setNivelAuto('low')}
          />
        )}
        <Luz qualidade={qualidade} />
        <Cena
          frameRef={frameRef}
          env={env}
          qualidade={qualidade}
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
