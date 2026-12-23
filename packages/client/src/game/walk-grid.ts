import { inDeskArea, type DeskSpot, type Point, type Rect, type Seat } from "@workforces/protocol";
import { feetBlocked } from "./props";
import { ARRIVE_PX } from "./route";
import { SIT_RADIUS } from "./seating";

/** Lado de cada célula da grade de passagem, em px do mapa. */
export const WALK_CELL = 8;

/** Para quem não tem mesa, o alvo fica 16 px abaixo dos pés da pessoa. */
const PERSON_TARGET_OFFSET_Y = 16;

/** Largura das paredes invisíveis nas bordas do mapa (maior que a caixa dos pés). */
const BORDER_THICKNESS = 100;

/** Uma célula na grade de passagem (coluna e linha). */
export interface WalkCell {
  cx: number;
  cy: number;
}

/** 8 vizinhos (ortogonais com custo 1 e diagonais com custo √2). */
const NEIGHBORS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Grade de células livres para caminhada no escritório.
 * Cada célula de 8×8 px é livre se a caixa dos pés centrada nela não entra em nenhum bloqueio nem sai do mapa.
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

    const allBlocks: Rect[] = [
      ...blocks,
      { x: -BORDER_THICKNESS, y: -BORDER_THICKNESS, width: BORDER_THICKNESS, height: heightPx + BORDER_THICKNESS * 2 },
      { x: widthPx, y: -BORDER_THICKNESS, width: BORDER_THICKNESS, height: heightPx + BORDER_THICKNESS * 2 },
      { x: -BORDER_THICKNESS, y: -BORDER_THICKNESS, width: widthPx + BORDER_THICKNESS * 2, height: BORDER_THICKNESS },
      { x: -BORDER_THICKNESS, y: heightPx, width: widthPx + BORDER_THICKNESS * 2, height: BORDER_THICKNESS },
    ];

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

    const avoided = avoid && avoid.length > 0 ? cellSet(this, avoid) : null;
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
}

/** Conjunto de índices de célula correspondentes a uma lista de pontos. */
function cellSet(grid: WalkGrid, points: readonly Point[]): Set<number> {
  const set = new Set<number>();
  for (const point of points) {
    const cell = grid.cellOf(point);
    if (cell.cx >= 0 && cell.cx < grid.cols && cell.cy >= 0 && cell.cy < grid.rows) {
      set.add(cell.cy * grid.cols + cell.cx);
    }
  }
  return set;
}

interface HeapEntry {
  id: number;
  f: number;
}

/** Fila de prioridade mínima (binary heap) usada pelo A*. */
class MinHeap {
  private readonly items: HeapEntry[] = [];

  get size(): number {
    return this.items.length;
  }

  push(entry: HeapEntry): void {
    this.items.push(entry);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent]!.f <= this.items[i]!.f) break;
      [this.items[parent], this.items[i]] = [this.items[i]!, this.items[parent]!];
      i = parent;
    }
  }

  pop(): HeapEntry | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last !== undefined) {
      this.items[0] = last;
      let i = 0;
      const length = this.items.length;
      while (true) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < length && this.items[left]!.f < this.items[smallest]!.f) smallest = left;
        if (right < length && this.items[right]!.f < this.items[smallest]!.f) smallest = right;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest]!, this.items[i]!];
        i = smallest;
      }
    }
    return top;
  }
}

/** Distância octil em células: heurística exata para 8 direções com custos 1 e √2. */
function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

/**
 * Acha o menor caminho A* em 8 direções (sem cortar quinas) de `from` até `to`.
 * Devolve os centros das células já simplificados, sem o ponto de partida e terminando no destino;
 * `[]` se já está na célula de destino; `null` se não existe caminho.
 * Se a célula de `from` estiver bloqueada (colado num móvel), parte da célula livre mais perto.
 */
export function findPath(grid: WalkGrid, from: Point, to: Point): Point[] | null {
  const goal = grid.cellOf(to);
  if (!grid.free(goal)) return null;

  let start = grid.cellOf(from);
  if (!grid.free(start)) {
    const nearest = grid.nearestFree(from);
    if (!nearest) return null;
    start = grid.cellOf(nearest);
  }

  if (start.cx === goal.cx && start.cy === goal.cy) return [];

  const { cols, rows } = grid;
  const total = cols * rows;
  const startId = start.cy * cols + start.cx;
  const goalId = goal.cy * cols + goal.cx;

  const gScore = new Float64Array(total);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);

  const open = new MinHeap();
  gScore[startId] = 0;
  open.push({ id: startId, f: octile(start.cx, start.cy, goal.cx, goal.cy) });

  while (open.size > 0) {
    const current = open.pop()!;
    const id = current.id;
    if (closed[id]) continue;
    closed[id] = 1;

    if (id === goalId) {
      return simplifyPath(grid, cameFrom, startId, goalId);
    }

    const cx = id % cols;
    const cy = (id - cx) / cols;
    const baseG = gScore[id]!;

    for (const [dcx, dcy, cost] of NEIGHBORS) {
      const nx = cx + dcx;
      const ny = cy + dcy;
      if (!grid.free({ cx: nx, cy: ny })) continue;
      // Diagonal só passa se as duas células ortogonais adjacentes também estiverem livres.
      if (dcx !== 0 && dcy !== 0 && (!grid.free({ cx: cx + dcx, cy }) || !grid.free({ cx, cy: cy + dcy }))) {
        continue;
      }
      const nextId = ny * cols + nx;
      if (closed[nextId]) continue;
      const tentative = baseG + cost;
      if (tentative < gScore[nextId]!) {
        cameFrom[nextId] = id;
        gScore[nextId] = tentative;
        open.push({ id: nextId, f: tentative + octile(nx, ny, goal.cx, goal.cy) });
      }
    }
  }

  return null;
}

/** Reconstrói o caminho da grade e descarta pontos intermediários que seguem na mesma direção. */
function simplifyPath(grid: WalkGrid, cameFrom: Int32Array, startId: number, goalId: number): Point[] {
  const { cols } = grid;
  const cells: WalkCell[] = [];
  let cursor = goalId;
  while (cursor !== -1) {
    const cx = cursor % cols;
    const cy = (cursor - cx) / cols;
    cells.push({ cx, cy });
    if (cursor === startId) break;
    cursor = cameFrom[cursor]!;
  }
  cells.reverse();

  const points: Point[] = [];
  for (let i = 1; i < cells.length; i++) {
    const prev = cells[i - 1]!;
    const curr = cells[i]!;
    const next = cells[i + 1];
    if (next && curr.cx - prev.cx === next.cx - curr.cx && curr.cy - prev.cy === next.cy - curr.cy) continue;
    points.push(grid.center(curr));
  }
  return points;
}

/**
 * Destino para ir até a mesa de alguém: célula livre dentro da `zone` mais perto do centro dela,
 * excluindo as células que contêm algum assento (para abrir o painel da mesa sem sentar no lugar do dono).
 */
export function deskTarget(grid: WalkGrid, desk: DeskSpot, seats: readonly Seat[]): Point | null {
  const avoided = cellSet(grid, seats);
  const { zone } = desk;
  const cx0 = Math.max(0, Math.floor(zone.x / WALK_CELL));
  const cy0 = Math.max(0, Math.floor(zone.y / WALK_CELL));
  const cx1 = Math.min(grid.cols - 1, Math.floor((zone.x + zone.width) / WALK_CELL));
  const cy1 = Math.min(grid.rows - 1, Math.floor((zone.y + zone.height) / WALK_CELL));
  const centerX = zone.x + zone.width / 2;
  const centerY = zone.y + zone.height / 2;

  let best: Point | null = null;
  let bestDistSq = Infinity;

  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      if (!grid.free({ cx, cy })) continue;
      if (avoided.has(cy * grid.cols + cx)) continue;
      const point = grid.center({ cx, cy });
      // Parado até SIT_RADIUS de um assento, o sentar automático puxaria para ele: seria o lugar do dono (#67). A caminhada
      // para até ARRIVE_PX antes do alvo, então a folga conta isso também.
      if (seats.some((seat) => Math.hypot(seat.x - point.x, seat.y - point.y) <= SIT_RADIUS + ARRIVE_PX)) continue;
      if (!inDeskArea(zone, point)) continue;
      const dx = point.x - centerX;
      const dy = point.y - centerY;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = point;
      }
    }
  }
  return best;
}

/** Destino para ir até alguém sem mesa: célula livre mais perto de 16 px abaixo da pessoa. */
export function personTarget(grid: WalkGrid, at: Point): Point | null {
  return grid.nearestFree({ x: at.x, y: at.y + PERSON_TARGET_OFFSET_Y });
}
