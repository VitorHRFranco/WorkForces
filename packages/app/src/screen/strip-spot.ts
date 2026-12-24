export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Entre a faixa e a barra de tarefas. */
const GAP = 10;
/** O pé da janela do app: a barrinha da voz, com o botão que troca ou para a tela. */
const APP_BAR = 84;

/** Onde a faixa de quem compartilha fica (#118): embaixo e no meio de `area`, o monitor sem a barra de tarefas. Se cobriria a barrinha do app (`app`, a janela à vista), sobe para cima dela. */
export function stripSpot(area: Box, size: { width: number; height: number }, app: Box | null): { x: number; y: number } {
  const x = Math.round(area.x + (area.width - size.width) / 2);
  const y = area.y + area.height - size.height - GAP;
  if (!app) return { x, y };
  const bar = { top: app.y + app.height - APP_BAR, bottom: app.y + app.height };
  const covers = x < app.x + app.width && x + size.width > app.x && y < bar.bottom && y + size.height > bar.top;
  return { x, y: covers ? Math.max(area.y, bar.top - size.height) : y };
}
