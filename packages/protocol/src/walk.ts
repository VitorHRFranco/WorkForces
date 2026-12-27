import { inDeskArea } from "./desk-bubble.js";
import type { MapBoard, MapDoor, Point, Rect, Seat } from "./map.js";
import { doorRect } from "./meeting.js";

// O que barra a passagem no mapa e onde dá para andar: o app usa para caminhar, e o app e o servidor, para conferir a decoração (#127).

/** Caixa de colisão nos pés, em px do mapa: a cabeça passa na frente da parede e dos móveis, como numa vista de cima. */
export const FOOTPRINT = { width: 16, height: 8 };

/** A caixa dos pés de quem está em `at` (com a base nos pés). */
export function feetBox(at: Point): Rect {
  return { x: at.x - FOOTPRINT.width / 2, y: at.y - FOOTPRINT.height, width: FOOTPRINT.width, height: FOOTPRINT.height };
}

/** Os pés em `at` entram em algum bloqueio? Encostar na borda não conta. */
export function feetBlocked(at: Point, solids: readonly Rect[]): boolean {
  const box = feetBox(at);
  return solids.some((solid) => box.x < solid.x + solid.width && solid.x < box.x + box.width && box.y < solid.y + solid.height && solid.y < box.y + box.height);
}

/** Largura das paredes invisíveis nas bordas do mapa (maior que a caixa dos pés). */
const BORDER_THICKNESS = 100;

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

/** Largura do batente que barra os pés, de cada lado do vão. */
const DOOR_JAMB = 8;

/**
 * O que barra a passagem dos dois lados do vão: os pés são mais estreitos que o corpo, e encostados na parede deixavam o braço por
 * cima dela.
 */
export function doorJambs(door: Pick<MapDoor, "zone">): Rect[] {
  const { x, y, width, height } = doorRect(door);
  return [x, x + width - DOOR_JAMB].map((left) => ({ x: left, y, width: DOOR_JAMB, height }));
}

/** Quanto abaixo do quadro a pessoa para: já no chão, de frente para a parede. */
const BOARD_FRONT_PX = 40;

/** Onde parar para usar o quadro: na frente dele. */
export function boardSpot({ zone }: MapBoard): Point {
  return { x: zone.x + zone.width / 2, y: zone.y + zone.height + BOARD_FRONT_PX };
}

/** Até quantos px dos pés um assento "puxa" quem para perto dele. */
export const SIT_RADIUS = 14;
/** Um sofá ou poltrona de lado para a pessoa na borda, longe do assento: na frente dele, esta parte do caminho não conta. */
const SIDE_REACH = 12;

/** A que distância de um assento a pessoa está, para sentar nele (`SIT_RADIUS`). */
export function seatDistance(seat: Seat, at: Point): number {
  const dx = at.x - seat.x;
  const ahead = seat.dir === "left" ? -dx : seat.dir === "right" ? dx : 0;
  return Math.hypot(ahead > 0 ? Math.max(0, ahead - SIDE_REACH) : dx, at.y - seat.y);
}
/** Chegou a um ponto da rota quando está a até 3 px dele. */
export const ARRIVE_PX = 3;

/** Lado de cada célula da grade de passagem, em px do mapa. */
export const WALK_CELL = 8;

/** Uma célula na grade de passagem (coluna e linha). */
export interface WalkCell {
  cx: number;
  cy: number;
}

/**
 * Grade de células livres para caminhada no escritório.
 * Cada célula de 8×8 px é livre se a caixa dos pés centrada nela fica a pelo menos `ARRIVE_PX` de todo bloqueio e da borda do mapa:
 * a caminhada dá um ponto por alcançado a essa distância dele, e sem a folga ela virava cedo e batia na quina de um móvel (#126).
 */
export class WalkGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly passable: Uint8Array;
  /** As células dentro de uma mesa fechada (#109): mudam com o escritório, ao contrário das paredes. */
  private blocked: Uint8Array;

  constructor(widthPx: number, heightPx: number, blocks: readonly Rect[]) {
    this.cols = Math.max(0, Math.floor(widthPx / WALK_CELL));
    this.rows = Math.max(0, Math.floor(heightPx / WALK_CELL));
    this.passable = new Uint8Array(this.cols * this.rows);
    this.blocked = new Uint8Array(this.cols * this.rows);

    const allBlocks = [...blocks, ...mapBorders(widthPx, heightPx)].map((block) => ({
      x: block.x - ARRIVE_PX,
      y: block.y - ARRIVE_PX,
      width: block.width + 2 * ARRIVE_PX,
      height: block.height + 2 * ARRIVE_PX,
    }));

    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        if (!feetBlocked(this.center({ cx, cy }), allBlocks)) {
          this.passable[cy * this.cols + cx] = 1;
        }
      }
    }
  }

  /** Fecha as células com o centro numa destas zonas (#109); as de antes voltam a abrir. */
  setBlocked(zones: readonly Rect[]): void {
    this.blocked = new Uint8Array(this.cols * this.rows);
    if (zones.length === 0) return;
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const center = this.center({ cx, cy });
        if (zones.some((zone) => inDeskArea(zone, center))) this.blocked[cy * this.cols + cx] = 1;
      }
    }
  }

  /** A célula existe na grade e está livre para os pés do personagem? */
  free(cell: WalkCell): boolean {
    if (cell.cx < 0 || cell.cx >= this.cols || cell.cy < 0 || cell.cy >= this.rows) return false;
    const index = cell.cy * this.cols + cell.cx;
    return this.passable[index] === 1 && this.blocked[index] === 0;
  }

  /** Índice da célula que contém o ponto em pixels do mapa. */
  cellOf(p: Point): WalkCell {
    return { cx: Math.floor(p.x / WALK_CELL), cy: Math.floor(p.y / WALK_CELL) };
  }

  /** Centro da célula em pixels do mapa. */
  center(cell: WalkCell): Point {
    return { x: cell.cx * WALK_CELL + WALK_CELL / 2, y: cell.cy * WALK_CELL + WALK_CELL / 2 };
  }

  /** Centro da célula livre mais perto de `p`, pulando células que contenham algum ponto de `avoid`. */
  nearestFree(p: Point, avoid?: readonly Point[]): Point | null {
    if (this.cols === 0 || this.rows === 0) return null;

    const avoided = avoid && avoid.length > 0 ? this.cellsAt(avoid) : null;
    const origin = this.cellOf(p);
    const scx = Math.min(this.cols - 1, Math.max(0, origin.cx));
    const scy = Math.min(this.rows - 1, Math.max(0, origin.cy));
    const anchor = this.center({ cx: scx, cy: scy });
    const offset = Math.hypot(p.x - anchor.x, p.y - anchor.y);

    let best: Point | null = null;
    let bestDistSq = Infinity;

    const check = (cx: number, cy: number): void => {
      if (cx < 0 || cx >= this.cols || cy < 0 || cy >= this.rows) return;
      const index = cy * this.cols + cx;
      if (this.passable[index] !== 1 || this.blocked[index] === 1) return;
      if (avoided?.has(index)) return;
      const point = this.center({ cx, cy });
      const dx = point.x - p.x;
      const dy = point.y - p.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = point;
      }
    };

    check(scx, scy);
    if (best !== null && origin.cx === scx && origin.cy === scy) return best;

    const maxRadius = Math.max(scx, this.cols - 1 - scx, scy, this.rows - 1 - scy);
    for (let r = 1; r <= maxRadius; r++) {
      // Pela desigualdade triangular, nenhuma célula a partir do anel `r` pode vencer `best`.
      if (best !== null && r * WALK_CELL - offset > Math.sqrt(bestDistSq)) break;
      for (let cx = scx - r; cx <= scx + r; cx++) {
        check(cx, scy - r);
        check(cx, scy + r);
      }
      for (let cy = scy - r + 1; cy <= scy + r - 1; cy++) {
        check(scx - r, cy);
        check(scx + r, cy);
      }
    }
    return best;
  }

  /** Os índices das células que contêm estes pontos. */
  cellsAt(points: readonly Point[]): Set<number> {
    const set = new Set<number>();
    for (const point of points) {
      const cell = this.cellOf(point);
      if (cell.cx >= 0 && cell.cx < this.cols && cell.cy >= 0 && cell.cy < this.rows) set.add(cell.cy * this.cols + cell.cx);
    }
    return set;
  }
}

/** As casas a que se chega andando a partir de `from`: 1 em cada índice alcançado. */
export function reachable(grid: WalkGrid, from: Point): Uint8Array {
  const seen = new Uint8Array(grid.cols * grid.rows);
  const start = grid.nearestFree(from);
  if (!start) return seen;
  const { cx, cy } = grid.cellOf(start);
  const queue = [cy * grid.cols + cx];
  seen[queue[0]!] = 1;
  while (queue.length > 0) {
    const cell = queue.pop()!;
    const x = cell % grid.cols;
    const y = (cell - x) / grid.cols;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      const next = ny * grid.cols + nx;
      if (!grid.free({ cx: nx, cy: ny }) || seen[next]) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return seen;
}
