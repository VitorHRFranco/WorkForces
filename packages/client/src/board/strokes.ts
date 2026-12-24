import { BOARD_SIZE, ERASER, strokeWidth, type BoardStroke, type NoteColor, type PenColor } from "@workforces/protocol";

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

/**
 * Desenha um traço no canvas, das unidades do quadro (1600×900) para `scale`. A borracha tira o que já está nesse
 * canvas: ele precisa ter só os traços, sem o fundo.
 */
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Pick<BoardStroke, "color" | "size" | "points">, scale = 1): void {
  const { points, color, size } = stroke;
  if (points.length < 2) return;
  const hex = color === ERASER ? "#000" : PEN_HEX[color];
  const width = strokeWidth(color, size) * scale;
  ctx.save();
  if (color === ERASER) ctx.globalCompositeOperation = "destination-out";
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
