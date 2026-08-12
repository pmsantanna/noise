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

.orb { flex: 1; min-height: 0; -webkit-app-region: drag; }
.orb canvas { display: block; }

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

/* letra: rola no lugar do orbe e da tira */
.lyr {
  -webkit-app-region: drag;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 10px 16px;
  scrollbar-width: none;
}
.lyr::-webkit-scrollbar { display: none; }

.lyr-linha {
  font-size: 11px;
  line-height: 1.45;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--ash);
  opacity: 0.45;
  transition: opacity 0.25s ease, color 0.25s ease;
}
.lyr-ativa {
  color: var(--mercury);
  opacity: 1;
  font-weight: 400;
}
.lyr-vazia { opacity: 0; }

.lyr-aviso {
  -webkit-app-region: drag;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 22px;
  text-align: center;
  font-size: 9.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ash);
}
.lyr-aviso .btn { -webkit-app-region: no-drag; flex: 0 0 auto; padding: 6px 14px; }
.lyr-faixa { color: var(--mercury); }
/* mensagem de falha crua, do jeito que a rede devolveu: vem longa e com
   pontuação estranha, então quebra em qualquer lugar em vez de vazar */
.lyr-erro {
  color: #d4756a;
  font-size: 8px;
  line-height: 1.5;
  letter-spacing: 0.02em;
  text-transform: none;
  max-width: 100%;
  overflow-wrap: anywhere;
}

/* nos tamanhos menores a moldura encolhe junto — com o espaçamento de
   letra do tamanho grande, quatro botões não cabem em 200 px */
@media (max-width: 289px) {
  .readout  { font-size: 8px; letter-spacing: 0.18em; padding: 0 12px 7px; }
  .spectrum { height: 28px; padding: 0 12px; }
  .controls { gap: 3px; padding: 8px 9px 10px; }
  .btn      { font-size: 7.5px; letter-spacing: 0.1em; padding: 5px 0; }
  .notice   { font-size: 8.5px; padding: 0 24px; line-height: 1.8; }
  .lyr      { padding: 8px 12px; gap: 4px; }
  .lyr-linha { font-size: 9.5px; }
  .lyr-aviso { font-size: 8.5px; padding: 0 14px; }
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
  .lyr          { padding: 6px 9px; gap: 3px; }
  .lyr-linha    { font-size: 8px; line-height: 1.35; }
  .lyr-aviso    { font-size: 7px; padding: 0 9px; gap: 7px; }
}

@media (prefers-reduced-motion: reduce) {
  .controls { transition: none; }
}
`

export default css
