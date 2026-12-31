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

/**
 * O espaço entre letras (em pixels da tela) que devolve à grade a largura da fonte. A GPU só desenha letras em pixels
 * inteiros e arredonda para baixo: na letra 8, 4,8 px viram 4, e o texto fica espremido (#94). Só quando o pixel a mais
 * chega mais perto da largura certa e a grade ainda cabe.
 */
export function gpuLetterSpacing(fontSize: number, cols: number, width: number, pixelRatio: number): number {
  const exact = fontSize * CHAR_WIDTH_RATIO * pixelRatio;
  const whole = Math.floor(exact + 1e-6);
  return exact - whole >= 0.5 && ((whole + 1) * cols) / pixelRatio <= width ? 1 : 0;
}

/**
 * A margem da caixa do terminal no painel (8 de cada lado) e a moldura dela (6 de recuo e 1 de borda, de cada lado): styles.css.
 * Pequenas de propósito: a letra cresce em pixels inteiros, e assim 120 colunas no painel largo (e 90 no médio) já cabem com 6.
 */
const HOST_MARGIN_X = 16;
export const HOST_PADDING = 6;
export const HOST_CHROME = 2 * HOST_PADDING + 2;
/** O painel fica a 12 px do topo e do fundo do palco: styles.css (.desk-panel). */
const PANEL_MARGIN_Y = 24;

/** A margem de baixo da caixa (8) e a borda de baixo do painel (1): styles.css. */
const BELOW_HOST = 9;

/**
 * Quanto espaço a grade do terminal pode ocupar. O painel encolhe até a altura da caixa (e para no limite do palco), então a
 * altura vem do palco e de onde a caixa começa no painel (`hostTop`, do topo do painel), e não da altura de agora.
 */
export function terminalArea(sizes: { panelWidth: number; stageHeight: number; hostTop: number }): { width: number; height: number } {
  return {
    width: sizes.panelWidth - HOST_MARGIN_X - HOST_CHROME,
    height: sizes.stageHeight - PANEL_MARGIN_Y - sizes.hostTop - BELOW_HOST - HOST_CHROME,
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

/**
 * Quanto encolher a grade desenhada para caber no espaço (1 = do tamanho que o xterm desenhou). Só encolhe: é para quando nem
 * a letra mínima cabe (a janela do app pequena, ou um terminal enorme). Sem espaço medido ainda, fica 1.
 */
export function fitScale(drawn: { width: number; height: number }, area: { width: number; height: number }): number {
  if (drawn.width <= 0 || drawn.height <= 0 || area.width <= 0 || area.height <= 0) return 1;
  return Math.min(1, area.width / drawn.width, area.height / drawn.height);
}
