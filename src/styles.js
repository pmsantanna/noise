const css = `
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400&display=swap');

:root {
  --void:     #0b0c0e;
  --hairline: rgba(220, 230, 234, 0.10);
  --ash:      #6f7479;
  --mercury:  #dce6ea;
  --indigo:   #3e3c82;
}

* { margin: 0; padding: 0; box-sizing: border-box; }

html, body, #root { height: 100%; background: transparent; overflow: hidden; }

body {
  font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 300;
  color: var(--mercury);
  -webkit-font-smoothing: antialiased;
  user-select: none;
  cursor: default;
}

/* O arrasto fica nas áreas de cima, não no shell inteiro.
   Região de arrasto no Electron não recebe evento de mouse nenhum: se o
   shell inteiro arrasta, :hover nunca dispara dentro dele e qualquer
   controle que dependa de hover fica inalcançável. */
.shell {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: transparent;
  border-radius: 14px;
  overflow: hidden;
}
.shell.dropping { box-shadow: inset 0 0 0 1px rgba(220, 230, 234, 0.4); }

/* a skin ocupa o que sobra; dentro dela, as camadas do cross-fade */
.skin-area { position: relative; flex: 1; min-height: 0; }
.skin-area.drag { -webkit-app-region: drag; }
.skin-host, .skin-camada { position: absolute; inset: 0; }
.skin-camada { transition: opacity 0.3s ease; }
.skin-entrando, .skin-saindo { opacity: 0; }
.skin-saindo { pointer-events: none; }
.skin-dentro { opacity: 1; }
.skin-canvas { width: 100%; height: 100%; display: block; }
.skin-canvas canvas { display: block; }

/* arrasto feito à mão (CD Case): mesma cara, outro mecanismo */
.mover { -webkit-app-region: no-drag; cursor: grab; }
.mover:active { cursor: grabbing; }

/* leitura */
.readout {
  -webkit-app-region: drag;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  padding: 0 16px 8px;
  font-size: 9px;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--ash);
}
.readout .name {
  color: var(--mercury);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.readout .hz { flex-shrink: 0; font-variant-numeric: tabular-nums; }

.spectrum { height: 34px; width: 100%; padding: 0 16px; -webkit-app-region: drag; }

/* controles: sempre presentes, discretos até o ponteiro chegar */
.controls {
  -webkit-app-region: no-drag;
  display: flex;
  gap: 4px;
  padding: 10px 12px 12px;
  border-top: 1px solid var(--hairline);
  opacity: 0.55;
  transition: opacity 0.22s ease;
}
.controls:hover,
.shell:focus-within .controls { opacity: 1; }

/* conectar o Spotify Web: linha própria, porque a barra não cabe um
   quinto botão nos tamanhos pequenos */
.connect {
  -webkit-app-region: no-drag;
  display: flex;
  padding: 0 12px 6px;
}

.btn {
  flex: 1;
  appearance: none;
  background: transparent;
  border: 1px solid var(--hairline);
  border-radius: 6px;
  color: var(--ash);
  font: inherit;
  font-size: 8.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  padding: 6px 0;
  cursor: pointer;
  transition: color 0.18s ease, border-color 0.18s ease;
}
.btn:hover { color: var(--mercury); border-color: rgba(220, 230, 234, 0.28); }
.btn:focus-visible { outline: 1px solid var(--mercury); outline-offset: 2px; }
.btn[aria-pressed='true'] { color: var(--mercury); border-color: rgba(220, 230, 234, 0.34); }

/* estado vazio e erro ocupam o mesmo lugar, sobre o orbe */
.notice {
  position: absolute;
  left: 0; right: 0;
  top: 52%;
  padding: 0 34px;
  text-align: center;
  font-size: 9.5px;
  line-height: 1.9;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--ash);
  pointer-events: none;
  -webkit-app-region: drag;
}
.notice em { font-style: normal; color: var(--mercury); }

/* now playing: a faixa embaixo da skin */
.np {
  -webkit-app-region: drag;
  padding: 0 14px 8px;
  --lyr-lh: 16px;
}
.np-faixa {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  height: 22px;
  font-size: 9px;
  letter-spacing: 0.06em;
  color: var(--ash);
}
.np-capa {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border-radius: 3px;
  object-fit: cover;
  box-shadow: 0 0 0 1px var(--hairline);
}
.np-capa-vazia { background: rgba(220, 230, 234, 0.06); }
.np-txt {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.np-txt b { color: var(--mercury); font-weight: 400; }
.np-toast {
  flex: 0 0 auto;
  font-size: 8px;
  color: var(--mercury);
  font-variant-numeric: tabular-nums;
  animation: np-aparece 0.15s ease;
}
.np-fonte {
  -webkit-app-region: no-drag;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--ash);
  cursor: pointer;
}
.np-fonte:hover { color: var(--mercury); border-color: var(--hairline); }
.np-fixado { color: var(--mercury); border-color: rgba(220, 230, 234, 0.3); }

/* letra: janela fixa de N linhas, a ativa sempre na mesma altura */
.lyr-area {
  position: relative;
  height: calc(var(--lyr-n, 3) * var(--lyr-lh, 16px));
  overflow: hidden;
  font-size: 10.5px;
  line-height: var(--lyr-lh, 16px);
  text-align: center;
}
.lyr-janela { display: flex; flex-direction: column; }
.lyr-anima { animation: lyr-troca 0.15s ease-out; }
@keyframes lyr-troca {
  from { transform: translateY(5px); opacity: 0.55; }
  to   { transform: none; opacity: 1; }
}
.lyr-linha {
  height: var(--lyr-lh, 16px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ash);
  opacity: 0.5;
  transition: opacity 0.15s ease, color 0.15s ease;
}
.lyr-ativa { color: var(--mercury); opacity: 1; font-weight: 400; }
.lyr-vazia { opacity: 0; }

.lyr-plano-txt {
  white-space: pre-line;
  color: var(--ash);
  will-change: transform;
}

.lyr-recado {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 8.5px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--ash);
}
/* discretos: somem sozinhos em 3 s */
.lyr-some { animation: lyr-some 3s ease forwards; }
@keyframes lyr-some {
  0%, 75% { opacity: 1; }
  100%    { opacity: 0; }
}
.lyr-retry {
  -webkit-app-region: no-drag;
  appearance: none;
  background: transparent;
  border: 1px solid var(--hairline);
  border-radius: 5px;
  color: var(--mercury);
  font: inherit;
  padding: 3px 7px;
  cursor: pointer;
}
@keyframes np-aparece { from { opacity: 0; } to { opacity: 1; } }

/* a skin que é só letra: mais linhas, quebrando em vez de cortar */
.lyr-skin {
  -webkit-app-region: drag;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 10px 16px;
  --lyr-lh: 19px;
}
.lyr-skin .lyr-area { height: auto; flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; font-size: 11px; }
.lyr-skin .lyr-linha { height: auto; white-space: normal; padding: 2px 0; }
.lyr-skin .lyr-plano { display: block; }
.lyr-skin-vazia { align-items: center; }

/* CD Case: dica e barra de discos, por cima do canvas */
.cd-skin { position: relative; }
.cd-dica {
  position: absolute;
  left: 0; right: 0; bottom: 46px;
  text-align: center;
  font-size: 8.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ash);
  pointer-events: none;
  animation: np-aparece 0.6s ease;
}
.discbar {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translate(-50%, 6px);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 999px;
  background: rgba(11, 12, 14, 0.72);
  box-shadow: 0 0 0 1px var(--hairline), 0 6px 18px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(8px);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease, transform 0.2s ease;
}
.skin-area:hover .discbar,
.discbar:focus-within { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.discbar-disco {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 0;
  cursor: pointer;
  box-shadow: inset 0 0 0 6px rgba(11, 12, 14, 0) , 0 0 0 1px rgba(255, 255, 255, 0.18);
  -webkit-mask: radial-gradient(circle, transparent 2.5px, #000 3px);
          mask: radial-gradient(circle, transparent 2.5px, #000 3px);
  transition: transform 0.15s ease;
}
.discbar-disco:hover { transform: scale(1.12); }
.discbar-disco.ativo { box-shadow: 0 0 0 1.5px var(--mercury); }
.discbar-sep { width: 1px; height: 14px; background: var(--hairline); }
.discbar-btn {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  color: var(--ash);
  cursor: pointer;
}
.discbar-btn:hover, .discbar-btn[aria-pressed='true'] { color: var(--mercury); }

/* nos tamanhos menores a moldura encolhe junto — com o espaçamento de
   letra do tamanho grande, quatro botões não cabem em 200 px */
@media (max-width: 289px) {
  .readout  { font-size: 8px; letter-spacing: 0.18em; padding: 0 12px 7px; }
  .spectrum { height: 28px; padding: 0 12px; }
  .controls { gap: 3px; padding: 8px 9px 10px; }
  .btn      { font-size: 7.5px; letter-spacing: 0.1em; padding: 5px 0; }
  .notice   { font-size: 8.5px; padding: 0 24px; line-height: 1.8; }
  .np        { padding: 0 11px 7px; --lyr-lh: 14px; }
  .lyr-area  { font-size: 9.5px; }
  .np-faixa  { font-size: 8px; }
}

@media (max-width: 229px) {
  .readout  { font-size: 7px; letter-spacing: 0.14em; padding: 0 9px 6px; }
  .spectrum { height: 22px; padding: 0 9px; }
  .controls { gap: 2px; padding: 6px 7px 8px; }
  .btn      { font-size: 6.5px; letter-spacing: 0.06em; padding: 4px 0; }
  .notice   { font-size: 7.5px; padding: 0 16px; line-height: 1.7; }
}

/* No Mini o espaçamento entre letras é o que estoura: some por completo,
   e o nome da faixa perde o lugar para os Hz em vez de espremer os dois */
@media (max-width: 189px) {
  .readout      { font-size: 6.5px; letter-spacing: 0.08em; padding: 0 7px 5px; gap: 6px; }
  .readout .name { min-width: 0; }
  .spectrum     { height: 18px; padding: 0 7px; }
  .controls     { gap: 2px; padding: 5px 5px 6px; }
  .btn          { font-size: 6px; letter-spacing: 0; padding: 4px 0; }
  .notice       { font-size: 7px; padding: 0 10px; line-height: 1.65; }
  .np           { padding: 0 7px 5px; --lyr-lh: 12px; }
  .lyr-area     { font-size: 8px; }
  .np-faixa     { font-size: 7px; gap: 5px; height: 18px; }
  .np-capa      { width: 14px; height: 14px; }
  .lyr-recado   { font-size: 7px; letter-spacing: 0.08em; }
}

@media (prefers-reduced-motion: reduce) {
  .controls { transition: none; }
  .skin-camada { transition: none; }
  .lyr-anima { animation: none; }
}
`

export default css
