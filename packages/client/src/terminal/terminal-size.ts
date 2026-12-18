/** Largura da letra em relação ao tamanho, nas fontes monoespaçadas do terminal (JetBrains Mono: 600/1000). */
export const CHAR_WIDTH_RATIO = 0.6;

/** Altura de linha usada até medir a fonte de verdade (a da JetBrains Mono é 1,32). */
export const DEFAULT_LINE_RATIO = 1.32;

/** A maior letra do terminal: um agente estreito (poucas colunas) enche a largura do painel até aqui. */
export const MAX_FONT_SIZE = 24;

/** O maior tamanho de letra (8 a MAX_FONT_SIZE) em que a grade cols×rows do agente cabe inteira na caixa. `lineRatio` é a altura da linha medida. */
export function fontSizeFor(width: number, height: number, cols: number, rows: number, lineRatio: number = DEFAULT_LINE_RATIO): number {
  return Math.max(8, Math.min(MAX_FONT_SIZE, Math.floor(width / (cols * CHAR_WIDTH_RATIO)), Math.floor(height / (rows * lineRatio))));
}

/** A margem da caixa do terminal no painel (16 de cada lado) e a moldura dela (8 de recuo e 1 de borda, de cada lado): styles.css. */
const HOST_MARGIN_X = 32;
export const HOST_CHROME = 18;
/** O painel fica a 12 px do topo e do fundo do palco: styles.css (.desk-panel). */
const PANEL_MARGIN_Y = 24;

/**
 * Quanto espaço a grade do terminal pode ocupar. O painel encolhe até a altura da caixa, então a altura vem do palco, e não da
 * caixa de agora: `panelHeight - hostHeight` é o resto do painel (cabeçalho, abas, margem de baixo), que não muda com a caixa.
 */
export function terminalArea(sizes: { panelWidth: number; stageHeight: number; panelHeight: number; hostHeight: number }): { width: number; height: number } {
  return {
    width: sizes.panelWidth - HOST_MARGIN_X - HOST_CHROME,
    height: sizes.stageHeight - PANEL_MARGIN_Y - (sizes.panelHeight - sizes.hostHeight) - HOST_CHROME,
  };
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
