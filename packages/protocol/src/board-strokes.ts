import { ERASER, type BoardStroke, type StrokeColor, type StrokeSize } from "./board.js";

type Shape = Pick<BoardStroke, "color" | "size" | "points">;

/** Largura da caneta e da borracha em unidades do quadro (#119), do tamanho 1 ao 4. */
export const PEN_WIDTHS = [3, 6, 12, 24] as const;
export const ERASER_WIDTHS = [24, 48, 90, 150] as const;

export function strokeWidth(color: StrokeColor, size: StrokeSize): number {
  return (color === ERASER ? ERASER_WIDTHS : PEN_WIDTHS)[size - 1]!;
}

const STEP = 4;

/** Pontos ao longo da curva desenhada na tela (a mesma do `drawStroke` do app), a cada ~4 unidades. */
export function strokePath(points: readonly number[]): number[] {
  if (points.length <= 2) return [...points];
  const path = [points[0]!, points[1]!];
  let x = points[0]!;
  let y = points[1]!;
  const curve = (cx: number, cy: number, ex: number, ey: number) => {
    const steps = Math.max(1, Math.ceil((Math.hypot(cx - x, cy - y) + Math.hypot(ex - cx, ey - cy)) / STEP));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      path.push(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey);
    }
    x = ex;
    y = ey;
  };
  for (let i = 2; i < points.length - 2; i += 2) {
    curve(points[i]!, points[i + 1]!, (points[i]! + points[i + 2]!) / 2, (points[i + 1]! + points[i + 3]!) / 2);
  }
  const ex = points[points.length - 2]!;
  const ey = points[points.length - 1]!;
  curve((x + ex) / 2, (y + ey) / 2, ex, ey);
  return path;
}

interface Path {
  points: number[];
  width: number;
  box: [number, number, number, number];
}

function pathOf(stroke: Shape): Path {
  const points = strokePath(stroke.points);
  const box: Path["box"] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    box[0] = Math.min(box[0], points[i]!);
    box[1] = Math.min(box[1], points[i + 1]!);
    box[2] = Math.max(box[2], points[i]!);
    box[3] = Math.max(box[3], points[i + 1]!);
  }
  return { points, width: strokeWidth(stroke.color, stroke.size), box };
}

/** O ponto fica a até `radius` da curva. */
function near(x: number, y: number, path: Path, radius: number): boolean {
  const { points, box } = path;
  if (radius < 0 || x < box[0] - radius || y < box[1] - radius || x > box[2] + radius || y > box[3] + radius) return false;
  const max = radius * radius;
  for (let i = 0; i < points.length; i += 2) {
    const ax = points[i]!;
    const ay = points[i + 1]!;
    const dx = (points[i + 2] ?? ax) - ax;
    const dy = (points[i + 3] ?? ay) - ay;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length));
    if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= max) return true;
  }
  return false;
}

function touches(ink: Path, eraser: Path): boolean {
  const radius = (ink.width + eraser.width) / 2;
  for (let i = 0; i < ink.points.length; i += 2) if (near(ink.points[i]!, ink.points[i + 1]!, eraser, radius)) return true;
  return false;
}

/** A borracha passou por cima de algum traço de caneta. */
export function erasesAny(eraser: Shape, strokes: readonly Shape[]): boolean {
  const path = pathOf(eraser);
  return strokes.some((stroke) => stroke.color !== ERASER && touches(pathOf(stroke), path));
}

/**
 * O que pode sair sem mudar o desenho: traço todo coberto por borrachas de depois, e borracha que já não apaga nada.
 * `strokes` vem na ordem em que foi desenhado; `busy` são os traços ainda em andamento, que ficam.
 */
export function redundantStrokes(strokes: readonly BoardStroke[], busy: ReadonlySet<number>): number[] {
  const all = strokes.map((stroke) => ({ stroke, path: pathOf(stroke), gone: false }));
  const erasers = all.flatMap((item, index) => (item.stroke.color === ERASER ? [{ item, index }] : []));
  if (erasers.length === 0) return [];
  all.forEach((ink, index) => {
    if (ink.stroke.color === ERASER || busy.has(ink.stroke.id)) return;
    const over = erasers.filter((eraser) => eraser.index > index).map((eraser) => eraser.item.path);
    if (over.length === 0) return;
    const { points, width } = ink.path;
    for (let i = 0; i < points.length; i += 2) {
      // Uma unidade de folga: a beirada suavizada do traço não pode sobrar.
      if (!over.some((path) => near(points[i]!, points[i + 1]!, path, (path.width - width) / 2 - 1))) return;
    }
    ink.gone = true;
  });
  for (const { item, index } of erasers) {
    if (busy.has(item.stroke.id)) continue;
    item.gone = !all.some((ink, i) => i < index && !ink.gone && ink.stroke.color !== ERASER && touches(ink.path, item.path));
  }
  return all.filter((item) => item.gone).map((item) => item.stroke.id);
}
