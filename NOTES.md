# Demo web no Serra — Fase 0

Respostas da investigação pedida na spec ("Noise — Spec: Demo web no portfólio Serra"), lidas no código dos dois repositórios antes de qualquer mudança. Onde a resposta contradiz uma suposição da spec, a decisão tomada está logo abaixo.

## No Noise

**O orbe é Three.js puro ou React Three Fiber?**
Three.js puro. `Orb.jsx` criava `WebGLRenderer`, cena e câmera dentro de um `useEffect` e mantinha o próprio `requestAnimationFrame`. Não há `@react-three/fiber` no `package.json`. O `noise-core` sai então direto, sem wrapper R3F.

**Onde estão os shaders?**
Strings de template no topo de `Orb.jsx`, com o simplex de Ashima interpolado em cada uma (`${SNOISE}`). Não há `.glsl` nem `onBeforeCompile`. São sete pares: arame (`VERT`/`FRAG`), Hexcore (`HEX_VERT`/`HEX_FRAG`), Sigil (`HEX_VERT`/`SIGIL_FRAG`), líquido, aura, núcleo e uma passagem só de profundidade. Foram para `noise-core/orbMaterial.js` sem mudar um caractere de GLSL.

**Quais módulos tocam `window.electron`, `ipcRenderer` ou o preload?**
O preload expõe `window.ruido` (não `window.electron`). Quem o usa: `src/App.jsx` (a ponte, com fallback por evento fora do Electron) e `src/components/Lyrics.jsx` (`retryLyrics`). `ipcRenderer` só aparece em `electron/preload.js`. Nenhum dos três foi para o núcleo; um teste (`test/noiseCore.test.js`) falha se algum import de React, Electron ou da ponte entrar em `noise-core/`.

**`bands.js` e `voronoi.js` dependem de algo além de Three e Web Audio?**
Não. `bands.js` não importa nada; `voronoi.js` só importa `three`. Os dois foram movidos sem mudanças.

**Quais uniforms existem e quais os valores padrão?**
Não existe `uBlend`, e as faixas chegam numa `DataTexture` 64×1 RGBA (`uBands`, só o canal R), com `uCells = 64`. Valores padrão (entre parênteses, com `prefers-reduced-motion`):

| Uniform | Padrão | Uniform | Padrão |
|---|---|---|---|
| `uReact` | 0.19 (0.12) | `uHole` | 0.225 |
| `uPeak` | 0.17 (0.08) | `uHoleAmp` | 0.050 |
| `uBreath` | 0.10 (0.04) | `uHoleMin` | 0.125 |
| `uAlpha` | 0.82 | `uStrut` | 0.026 |
| `uBack` | 0.18 | `uTint` | 0.0 |
| `uPower` | 2.6 | `uSpikeLen` | 0.78 (0.40) |
| `uAura` | 1.0 (0.55) | `uSpikeW` | 0.165 |
| `uArmLen` | 0.50 (0.24) | `uArmW` | 0.66 |
| `uShrink` | 0.38 (0.18) | `uSpikeAmp[18]`, `uSpike[18]` | física das pontas |

Por quadro: `uTime`, `uLive` (porta do ruído, do pico das faixas), `uPulse`, `uSpikeMean`, `uDeep` e `uBright`. As cores são só duas: `uDeep` (graves, polo sul) e `uBright` (agudos, polo norte), lidas de `shared/themes.json` por `paletteAt()`. Sigil reescreve oito desses valores (`skinTuning()`).

*Decisão:* o crossfade de 400 ms entre o modo demo e o áudio real é feito na CPU, antes de escrever a textura, e não com um `uBlend` no shader. Assim a barra de espectro — que é um canvas 2D e não lê a GPU — mostra exatamente os mesmos números misturados que o orbe.

*Decisão:* `setTheme` recebe `{ deep, bright }` (ou uma função do tempo), não `{ base, glow, seam }`. O orbe não tem costura: o README tem uma seção inteira sobre por que as células nunca são desenhadas. As duas pontas do degradê são todo o tema.

**Licença e visibilidade.**
Sem arquivo `LICENSE` e sem licença no GitHub. O repositório está **privado** hoje (`pmsantanna/noise`); a resposta da spec é que vai ser público, então o link "Ver código" da cena já aponta para ele — e dá 404 para visitantes até a visibilidade mudar. Não há releases publicados, então "Baixar para Windows" aparece desabilitado com "em breve".

O nome no código ainda é *Ruído* (`productName`, `appId`, título da janela, README). A spec fixa "Noise" para o portfólio; renomear o app desktop ficou fora desta branch.

## No Serra (`pmsantanna/pm-portifolio`)

**Quantos `WebGLRenderer` existem e quando são criados?**
Um só, em `SerraScene.jsx`: terreno e garoa dividem o mesmo renderer, num canvas fixo atrás de tudo. Ele é criado na montagem e **recriado a cada troca de tema** (o efeito depende de `[theme]`). `Grain.jsx` é um canvas 2D. `DataBridgeScene` não tem WebGL. A cena do Noise passa a ser o segundo contexto, e só enquanto está perto da tela.

**Como `useReveal` e `TerminalScene` montam e desmontam; qual o próximo número?**
Não existe `TerminalScene`: a cena de terminal é `DataBridgeScene.jsx` (CENA 002, terminal com abas `migrate`/`psql` e cards). `useReveal(threshold)` é um `IntersectionObserver` de disparo único — vira `true` e desconecta; nada desmonta. A cena do Noise entra logo depois, como **CENA 003**. `useReveal` ganhou um segundo parâmetro opcional (`rootMargin`) para o chunk lazy começar a carregar antes de a cena entrar na tela; o uso atual não muda.

**Como Noir e Holo expõem cores?**
Só por CSS: variáveis em `:root` e redefinidas em `.serra.holo` (`--bg`, `--ink`, `--dim`, `--faint`, `--line`, `--card-bg`, `--holo`, `--holo-chrome`). As cores do terreno são constantes JS dentro de `SerraScene.jsx`, duplicadas à mão. A cena do Noise guarda as cores do orbe num objeto JS próprio por tema, porque o shader precisa delas como números.

**Versão do Three.**
Mesma nos dois: `^0.167.0`, resolvida para 0.167.1 nos dois lockfiles. A mínima comum é 0.167; o `noise-core/package.json` declara `>=0.160` como peer.

**Hospedagem e `Range`.**
O repositório não tem configuração de deploy (nenhum `vercel.json`, `netlify.toml`, `CNAME` ou workflow de Pages), então não dá para responder pelo código. Vercel, Netlify, GitHub Pages e o `vite preview` respondem `Range` para arquivos estáticos; o áudio vai como asset do Vite (`/assets/…`), então serve em qualquer um deles. Fica para conferir no deploy: `curl -I -H 'Range: bytes=0-1' <url do mp3>` tem que dar `206`.

## Respostas das perguntas em aberto e o que virou

- **Faixa demo: CC0.** Não havia uma faixa CC0 com as duas exigências da spec (≈118 BPM com grave claro) e uma letra de verdade, e o container não alcança os acervos. A faixa foi gerada por código no próprio Serra (`scripts/make-demo-track.mjs`), dedicada ao domínio público sob CC0, e o gerador está versionado para ser refeita.
- **Letra: "alguma letra de música de verdade".** A melodia e a letra são de *Drunken Sailor*, cantiga de marinheiro tradicional do século XIX, em domínio público. É uma música de verdade, sem nome de artista ou gravação comercial, e a letra do `.lrc` cai exatamente nas notas da melodia porque as duas saem da mesma partitura no gerador.
- **Repositório público: sim** (ver acima — ainda privado hoje).
- **Instalador Windows: não** — botão desabilitado.
- **Nome: Noise.**
- **Posição: logo depois da cena de terminal** — CENA 003.
