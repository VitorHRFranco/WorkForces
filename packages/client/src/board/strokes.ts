import { BOARD_SIZE, type BoardStroke, type NoteColor, type PenColor } from "@workforces/protocol";

/** Cores de tinta da caneta (#119), alinhadas à maquete. */
export const PEN_HEX: Record<PenColor, string> = {
  preto: "#1f2324",
  vermelho: "#d6453d",
  azul: "#2f7fd0",
  verde: "#3a9a50",
};

/** Cores dos papéis de post-it (#119), iguais às variáveis de `theme.css`. */
export const NOTE_HEX: Record<NoteColor, string> = {
  amarelo: "#ffe24a",
  rosa: "#ff94c6",
  azul: "#6cc8f5",
  verde: "#7fdc8f",
  laranja: "#ffb36b",
  roxo: "#c39bff",
};

/** Largura do traço da caneta em unidades do quadro (1600×900). */
export const STROKE_WIDTH = 5.5;
/** Raio de acerto da borracha em unidades do quadro. */
export const ERASER_RADIUS = 16;

const clampX = (x: number) => Math.min(BOARD_SIZE.width, Math.max(0, Math.round(x)));
const clampY = (y: number) => Math.min(BOARD_SIZE.height, Math.max(0, Math.round(y)));

/** Distância ao quadrado do ponto `(px, py)` ao segmento `(ax, ay)-(bx, by)`. */
function distSqPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(ax: number, ay: number, bx: number, by: number, px: number, py: number): boolean {
  return px >= Math.min(ax, bx) && px <= Math.max(ax, bx) && py >= Math.min(ay, by) && py <= Math.max(ay, by);
}

function segmentsIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  if (o1 === 0 && onSegment(ax, ay, bx, by, cx, cy)) return true;
  if (o2 === 0 && onSegment(ax, ay, bx, by, dx, dy)) return true;
  if (o3 === 0 && onSegment(cx, cy, dx, dy, ax, ay)) return true;
  if (o4 === 0 && onSegment(cx, cy, dx, dy, bx, by)) return true;
  return false;
}

/** Distância ao quadrado entre dois segmentos `(ax, ay)-(bx, by)` e `(cx, cy)-(dx, dy)`. */
function distSqSegments(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distSqPointToSegment(ax, ay, cx, cy, dx, dy),
    distSqPointToSegment(bx, by, cx, cy, dx, dy),
    distSqPointToSegment(cx, cy, ax, ay, bx, by),
    distSqPointToSegment(dx, dy, ax, ay, bx, by),
  );
}

/**
 * Simplifica uma lista de coordenadas `[x0, y0, x1, y1, ...]` (Douglas-Peucker) mantendo sempre as pontas
 * e garantindo inteiros dentro da área do quadro (1600×900).
 */
export function simplifyPoints(raw: readonly number[], epsilon = 2): number[] {
  const count = Math.floor(raw.length / 2);
  if (count === 0) return [];

  // Arredonda/limita ao quadro e elimina pontos consecutivos idênticos.
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const x = clampX(raw[i * 2]!);
    const y = clampY(raw[i * 2 + 1]!);
    const prev = pts[pts.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) pts.push([x, y]);
  }
  if (pts.length <= 2) {
    const flat: number[] = [];
    for (const [x, y] of pts) flat.push(x, y);
    return flat;
  }

  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;

  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const [ax, ay] = pts[start]!;
    const [bx, by] = pts[end]!;
    let maxDistSq = -1;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const [px, py] = pts[i]!;
      const dSq = distSqPointToSegment(px, py, ax, ay, bx, by);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        index = i;
      }
    }
    if (maxDistSq > epsSq && index !== -1) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const out: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (!keep[i]) continue;
    out.push(pts[i]![0], pts[i]![1]);
  }
  return out;
}

/** Menor distância ao quadrado do ponto `(x, y)` até um traço. */
function strokeDistSqToPoint(stroke: Pick<BoardStroke, "points">, x: number, y: number): number {
  const { points } = stroke;
  if (points.length < 2) return Number.POSITIVE_INFINITY;
  if (points.length === 2) {
    const dx = x - points[0]!;
    const dy = y - points[1]!;
    return dx * dx + dy * dy;
  }
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const d = distSqPointToSegment(x, y, points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!);
    if (d < best) best = d;
  }
  return best;
}

/** Acha o traço mais próximo sob o ponto `(x, y)` dentro de `radius`; em empate, prefere o desenhado por último. */
export function findStrokeAt<T extends Pick<BoardStroke, "points">>(
  strokes: readonly T[],
  x: number,
  y: number,
  radius = ERASER_RADIUS,
): T | null {
  const maxSq = radius * radius;
  let best: T | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = strokes.length - 1; i >= 0; i--) {
    const candidate = strokes[i]!;
    const dSq = strokeDistSqToPoint(candidate, x, y);
    if (dSq <= maxSq && dSq < bestDistSq) {
      bestDistSq = dSq;
      best = candidate;
    }
  }
  return best;
}

/** Acha todos os traços tocados pelo segmento `(x0, y0)-(x1, y1)` da borracha (não perde traços em movimentos rápidos). */
export function findStrokesCrossing<T extends Pick<BoardStroke, "points">>(
  strokes: readonly T[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius = ERASER_RADIUS,
): T[] {
  const maxSq = radius * radius;
  const hit: T[] = [];
  for (const stroke of strokes) {
    const { points } = stroke;
    if (points.length < 2) continue;
    if (points.length === 2) {
      if (distSqPointToSegment(points[0]!, points[1]!, x0, y0, x1, y1) <= maxSq) hit.push(stroke);
      continue;
    }
    let touched = false;
    for (let i = 0; i + 3 < points.length; i += 2) {
      if (distSqSegments(x0, y0, x1, y1, points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!) <= maxSq) {
        touched = true;
        break;
      }
    }
    if (touched) hit.push(stroke);
  }
  return hit;
}

/** Desenha um traço no contexto 2D do canvas, escalando das unidades do quadro (1600×900) para `scale`. */
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Pick<BoardStroke, "color" | "points">, scale = 1): void {
  const { points, color } = stroke;
  if (points.length < 2) return;
  const hex = PEN_HEX[color];
  const width = STROKE_WIDTH * scale;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = hex;
  ctx.fillStyle = hex;

  if (points.length === 2) {
    ctx.beginPath();
    ctx.arc(points[0]! * scale, points[1]! * scale, width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0]! * scale, points[1]! * scale);
  if (points.length === 4) {
    ctx.lineTo(points[2]! * scale, points[3]! * scale);
  } else {
    for (let i = 2; i < points.length - 2; i += 2) {
      const x = points[i]! * scale;
      const y = points[i + 1]! * scale;
      const nextX = points[i + 2]! * scale;
      const nextY = points[i + 3]! * scale;
      ctx.quadraticCurveTo(x, y, (x + nextX) / 2, (y + nextY) / 2);
    }
    ctx.lineTo(points[points.length - 2]! * scale, points[points.length - 1]! * scale);
  }
  ctx.stroke();
  ctx.restore();
}
