/** Largura da letra em relação ao tamanho, nas fontes monoespaçadas do terminal (JetBrains Mono: 600/1000). */
export const CHAR_WIDTH_RATIO = 0.6;

/** Altura de linha usada até medir a fonte de verdade (a da JetBrains Mono é 1,32). */
export const DEFAULT_LINE_RATIO = 1.32;

/** O maior tamanho de letra (8 a 16) em que a grade cols×rows do agente cabe inteira na caixa. `lineRatio` é a altura da linha medida. */
export function fontSizeFor(width: number, height: number, cols: number, rows: number, lineRatio: number = DEFAULT_LINE_RATIO): number {
  return Math.max(8, Math.min(16, Math.floor(width / (cols * CHAR_WIDTH_RATIO)), Math.floor(height / (rows * lineRatio))));
}

/** A altura de linha natural de uma fonte, medida na página (o xterm usa a mesma, no renderizador DOM). */
export function measureLineRatio(fontFamily: string): number {
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;visibility:hidden;font-size:100px;line-height:normal;font-family:${fontFamily}`;
  probe.textContent = "W";
  document.body.appendChild(probe);
  const ratio = probe.getBoundingClientRect().height / 100;
  probe.remove();
  return ratio > 0 ? ratio : DEFAULT_LINE_RATIO;
}
