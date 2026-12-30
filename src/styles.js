const css = `
@import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;600;700&display=swap');

:root {
  --void:     #0b0c0e;
  --hairline: rgba(220, 230, 234, 0.10);
  --ash:      #c6d0d5;
  --mercury:  #dce6ea;
  --lume:     #f4f8fa;
  --sombra:   drop-shadow(0 0 1px rgba(8, 9, 12, 0.85)) drop-shadow(0 1px 4px rgba(8, 9, 12, 0.6));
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

/* O texto fica direto sobre o que estiver atrás da janela: neve de um
   jogo, planilha, papel de parede. A sombra o descola de fundos claros. Vai
   como filtro no bloco, e não como text-shadow, porque as linhas cortam o
   que passa delas e a sombra sairia aparada. Pede texto claro: num cinza
   médio ela só borra. */
.np, .lyr-skin, .cd-dica { filter: var(--sombra); }

/* now playing: a faixa embaixo da skin */
.np {
  -webkit-app-region: drag;
  padding: 0 14px 14px;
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
.np-ociosa { justify-content: center; }
.np-ociosa .np-txt { flex: 0 1 auto; }
.np-txt b { color: var(--mercury); font-weight: 400; }
.np-toast {
  flex: 0 0 auto;
  font-size: 8px;
  color: var(--mercury);
  font-variant-numeric: tabular-nums;
  animation: np-aparece 0.15s ease;
}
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
  opacity: 0.76;
  transition: opacity 0.15s ease, color 0.15s ease;
}
.lyr-ativa { color: var(--lume); opacity: 1; font-weight: 400; }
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

/* CD Case: a dica dos primeiros usos, por cima do canvas */
.cd-skin { position: relative; }
.cd-dica {
  position: absolute;
  left: 0; right: 0; bottom: 12px;
  text-align: center;
  font-size: 9.5px;
  letter-spacing: 0.02em;
  color: var(--ash);
  pointer-events: none;
  animation: np-aparece 0.6s ease;
}
/* nos tamanhos menores a faixa encolhe junto */
@media (max-width: 289px) {
  .np        { padding: 0 11px 11px; --lyr-lh: 14px; }
  .lyr-area  { font-size: 9.5px; }
  .np-faixa  { font-size: 8px; }
}

@media (max-width: 189px) {
  .np           { padding: 0 7px 8px; --lyr-lh: 12px; }
  .lyr-area     { font-size: 8px; }
  .np-faixa     { font-size: 7px; gap: 5px; height: 18px; }
  .np-capa      { width: 14px; height: 14px; }
  .lyr-recado   { font-size: 7px; letter-spacing: 0.08em; }
}

@media (prefers-reduced-motion: reduce) {
  .skin-camada { transition: none; }
  .lyr-anima { animation: none; }
}
`

export default css
