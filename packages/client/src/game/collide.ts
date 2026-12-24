import type { Point, Rect } from "@workforces/protocol";
import { feetBox } from "./people";

/** Largura das paredes invisíveis nas bordas do mapa (maior que a caixa dos pés). */
const BORDER_THICKNESS = 100;
/** Encostar não é entrar: a folga, em px, para as contas com vírgula. */
const SLACK = 0.01;

/** As bordas do mapa, como paredes. */
export function mapBorders(widthPx: number, heightPx: number): Rect[] {
  const edge = BORDER_THICKNESS;
  return [
    { x: -edge, y: -edge, width: edge, height: heightPx + edge * 2 },
    { x: widthPx, y: -edge, width: edge, height: heightPx + edge * 2 },
    { x: -edge, y: -edge, width: widthPx + edge * 2, height: edge },
    { x: -edge, y: heightPx, width: widthPx + edge * 2, height: edge },
  ];
}

/**
 * Onde os pés param ao andar `by` a partir de `at`: um eixo de cada vez, só até encostar no primeiro bloqueio, então a diagonal
 * desliza pela borda. Paredes e móveis entram juntos na conta: resolvidos em separado, um vaso encostado empurrava a pessoa para
 * dentro da parede. Quem já está dentro de um bloqueio (um mapa que mudou) consegue sair dele.
 */
export function slide(at: Point, by: Point, solids: readonly Rect[]): Point {
  const from = feetBox(at);
  const right = from.x + from.width;
  const bottom = from.y + from.height;
  const inside = (wall: Rect) => from.x + SLACK < wall.x + wall.width && wall.x + SLACK < right && from.y + SLACK < wall.y + wall.height && wall.y + SLACK < bottom;
  const walls = solids.filter((solid) => !inside(solid));
  let x = by.x;
  for (const wall of walls) {
    if (from.y + SLACK >= wall.y + wall.height || wall.y + SLACK >= bottom) continue;
    if (x > 0 && wall.x + SLACK >= right) x = Math.min(x, wall.x - right);
    else if (x < 0 && wall.x + wall.width <= from.x + SLACK) x = Math.max(x, wall.x + wall.width - from.x);
  }
  let y = by.y;
  for (const wall of walls) {
    if (from.x + x + SLACK >= wall.x + wall.width || wall.x + SLACK >= right + x) continue;
    if (y > 0 && wall.y + SLACK >= bottom) y = Math.min(y, wall.y - bottom);
    else if (y < 0 && wall.y + wall.height <= from.y + SLACK) y = Math.max(y, wall.y + wall.height - from.y);
  }
  return { x: at.x + x, y: at.y + y };
}
