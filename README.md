# ruído

Orbe wireframe reativo a áudio (Electron + Three.js).

![preview](docs/preview.png)

## Rodando

```bash
npm install
npm start
```

Requer microfone; sem permissão de áudio o orbe entra em **modo demo**
(espectro sintético). O indicador no painel mostra o estado: verde =
microfone ativo, vermelho = demo.

## Controles

- **Mover o mouse** — mostra o painel (some sozinho após 2,5 s)
- **Slider "fundo"** — regula a opacidade do fundo da janela, de 0 %
  (totalmente transparente, só o orbe sobre o desktop) a 100 % (fundo escuro)
- **Arrastar** — qualquer ponto da janela move o orbe pela tela
- **Esc / ✕** — fecha · **—** minimiza

## Ajustes desta versão

1. **Orbe centralizado** — o orbe fica na origem da cena com a câmera
   mirando o centro; no redimensionamento a distância da câmera é
   recalculada para o orbe permanecer no centro exato em qualquer proporção
   de janela.
2. **Janela totalmente transparente** — `BrowserWindow` sem moldura com
   `transparent: true`, canvas WebGL com alpha e um regulador (slider) para
   escolher qualquer nível de opacidade do fundo.
3. **Fluidez** — icosaedro com 80 subdivisões (~128 mil triângulos) e todo o
   cálculo de deformação (simplex noise 3D em três oitavas) movido para o
   **vertex shader**: a CPU não toca em nenhum vértice por frame, então a
   animação roda no limite do monitor mesmo com a malha densa da referência.
4. **Espectro correto no orbe** — a análise FFT (fftSize 4096) é reduzida a
   64 bandas em **escala logarítmica** (32 Hz–14 kHz) com compensação de
   inclinação para os agudos, enviada ao shader como textura 1D e amostrada
   por vértice: cada região do orbe responde à sua banda real. Além disso,
   graves movem as formas largas, médios a ondulação e agudos o detalhe fino.
