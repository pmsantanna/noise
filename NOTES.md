# Demo web no Serra — Fase 0 (refeita sobre a `main`)

Respostas da investigação pedida na spec "Noise — Spec: Demo web no portfólio Serra", lidas na `main` (o antigo `claude/new-session-o1cf4g`, `cd713d6`). Uma primeira extração tinha sido feita sobre um app anterior ao sistema de skins; esta substitui aquela.

## No Noise

**O orbe é Three.js puro ou React Three Fiber?**
O orbe é Three.js puro: `src/skins/orb/Orb.jsx` cria o próprio `WebGLRenderer` e o próprio laço. A **CD Case é React Three Fiber** (`<Canvas>`, `useFrame`, `useThree`), mas do drei só usava `<Environment>` + `<Lightformer>` para a luz; geometria, materiais e adesivos já eram three puro, em módulos próprios.

*Decisão:* como a spec manda para esse caso, o wrapper R3F fica no Noise e o núcleo é three puro por baixo. A montagem da cena da CD Case (o antigo `Cena`) virou `createCdCaseScene` em `noise-core/cd-case/scene.js`; a skin do app continua com o `<Canvas>` do R3F, a qualidade automática, a dica e a barra de discos, e hospeda essa cena. A luz do drei virou `criarAmbiente` (os mesmos retângulos, renderizados uma vez num cubemap HalfFloat por uma `CubeCamera`, como o drei fazia), e o drei saiu das dependências.

**Onde estão os shaders?**
Orbe: strings de template no topo de `Orb.jsx` — foram para `noise-core/orbMaterial.js` sem mudar GLSL. CD Case: `materials/plastic.js` e `materials/holoDisc.js`, via `onBeforeCompile` sobre `MeshPhysicalMaterial`; foram movidos como estavam.

**Quais módulos tocam `window.noise`, `ipcRenderer` ou o preload?**
O preload expõe `window.noise`. Quem usa: `src/App.jsx` (ponte com fallback por eventos `noise:*`) e, pelo `env`, as skins (`setHitTest`, `setSettings`). Nada disso entrou no núcleo; `test/noiseCore.test.js` varre `noise-core/` inteiro (com `cd-case/`) e falha com qualquer import de React, Electron, `@react-three/*` ou da ponte.

**`bands.js` e `voronoi.js` dependem de algo além de Three e Web Audio?**
Não. Foram movidos sem mudanças.

**Uniforms e valores padrão.**
Iguais aos da versão anterior (ver `createUniforms()` em `orbMaterial.js`): não existe `uBlend`; as faixas chegam numa `DataTexture` 64×1. A `main` acrescentou um pulso na troca de linha da letra (`uLive` e `uPulse` sobem um instante), que o núcleo agora reproduz quando a fonte informa `lineChangedAt`.

*Decisão:* o crossfade de 400 ms entre o modo demo e o áudio real é feito na CPU, antes da textura, e não com um `uBlend`: a barra de espectro mostra os mesmos números que o orbe. `setTheme` recebe `{ deep, bright }`: o orbe não desenha costura entre células.

**O contrato de quadro.**
Na `main` todas as skins leem o mesmo quadro (`frameRef`), atualizado por um laço só no `App`. O núcleo adotou os mesmos campos: o orbe lê `{ level, bass, lineChangedAt }` da fonte; a CD Case lê `{ np, playing, level, bass, treble, lineChangedAt, trackChangedAt }`. A demo web monta esse quadro a partir do `<audio>` e da letra.

**Licença e visibilidade.**
Sem `LICENSE`. O repositório está privado; o link "Ver código" da demo aponta para ele.

## No Serra

Sem mudança em relação à primeira investigação (ver o `NOTES.md` do portfólio): um `WebGLRenderer` (terreno + garoa), cena de terminal é a `DataBridgeScene`, temas por CSS, three 0.167 nos dois, hospedagem não definida no repositório.

## Paridade

Screenshots com relógio congelado (Playwright `clock.pauseAt`), antes e depois, servidos lado a lado: o orbe nos três estilos (com som, em silêncio e com o pulso da letra) e a CD Case fechada, aberta, nas quatro variantes, com capa, sem faixa e nas qualidades baixa e média. Os resultados estão na descrição do PR.
