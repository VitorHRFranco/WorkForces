import { ARRIVE_PX, SIT_RADIUS, WALK_CELL, inDeskArea, inMusic, pieceImage, seatDistance, type DeskSpot, type MapProp, type OfficeMap, type Point, type Seat, type WalkCell, type WalkGrid } from "@workforces/protocol";

/** Para quem não tem mesa, o alvo fica 16 px abaixo dos pés da pessoa. */
const PERSON_TARGET_OFFSET_Y = 16;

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
 * Se a célula de `from` estiver bloqueada (sentado, ou colado num móvel), o primeiro ponto é a célula livre mais perto.
 */
export function findPath(grid: WalkGrid, from: Point, to: Point): Point[] | null {
  const goal = grid.cellOf(to);
  if (!grid.free(goal)) return null;

  let start = grid.cellOf(from);
  const first: Point[] = [];
  if (!grid.free(start)) {
    const nearest = grid.nearestFree(from);
    if (!nearest) return null;
    start = grid.cellOf(nearest);
    first.push(nearest);
  }

  if (start.cx === goal.cx && start.cy === goal.cy) return first;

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
      return [...first, ...simplifyPath(grid, cameFrom, startId, goalId)];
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
  const avoided = grid.cellsAt(seats);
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
      if (seats.some((seat) => seatDistance(seat, point) <= SIT_RADIUS + ARRIVE_PX)) continue;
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

/** Até onde do aparelho de som a pessoa para, e o espaço que o boneco dela ocupa na tela, a partir dos pés. */
const MUSIC_REACH = 64;
const PERSON_HALF_WIDTH = 12;
const PERSON_HEIGHT = 48;
/** Quantos lugares tentar: um pode ficar atrás de um móvel. */
const MUSIC_SPOTS = 8;

/**
 * Onde parar para mexer no aparelho de som (#125), do melhor ao pior: perto dele e do lado de quem chega, sem tapar o aparelho nem
 * ficar onde a pessoa sentaria sozinha. Por último, o chão livre mais perto.
 */
export function musicSpots(grid: WalkGrid, map: Pick<OfficeMap, "music" | "seats">, device: MapProp, from: Point): Point[] {
  const { width } = pieceImage(device);
  const spots: { point: Point; far: number }[] = [];
  const first = grid.cellOf({ x: device.x - MUSIC_REACH, y: device.y - MUSIC_REACH });
  const last = grid.cellOf({ x: device.x + MUSIC_REACH, y: device.y + MUSIC_REACH });
  for (let cy = first.cy; cy <= last.cy; cy++) {
    for (let cx = first.cx; cx <= last.cx; cx++) {
      if (!grid.free({ cx, cy })) continue;
      const point = grid.center({ cx, cy });
      const far = Math.hypot(point.x - device.x, point.y - device.y);
      const beside = Math.abs(point.x - device.x) >= width / 2 + PERSON_HALF_WIDTH || point.y >= device.y + PERSON_HEIGHT;
      if (far >= MUSIC_REACH || !beside || !inMusic(map, point, false)) continue;
      if (map.seats.some((seat) => seatDistance(seat, point) <= SIT_RADIUS + ARRIVE_PX)) continue;
      // A distância até quem chega só desempata.
      spots.push({ point, far: far + Math.hypot(point.x - from.x, point.y - from.y) / 1000 });
    }
  }
  const near = grid.nearestFree(device);
  return [...spots.sort((a, b) => a.far - b.far).slice(0, MUSIC_SPOTS).map(({ point }) => point), ...(near && inMusic(map, near, false) ? [near] : [])];
}
