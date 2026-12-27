import { WALK_CELL, WalkGrid, doorJambs, feetBlocked, inZone, mapBorders, pieceImage, propDef, reachable, solidRect, type DecorPiece, type MapProp, type OfficeMap, type Point, type Rect, type Seat } from "@workforces/protocol";
import { seatAt } from "./seating";

// A cena com os móveis trocados (#127): o que barra a passagem, para onde vai quem estava no lugar de um móvel e quem aparece na
// frente de quem.

/** Até quantos px de uma casa livre a pessoa ainda está nela: encostada num móvel, os pés ficam um pouco fora. */
const BESIDE_PX = 16;
/** Metade do desenho de uma pessoa. */
const PERSON_HALF_PX = 16;

/** O chão de um mapa: o que barra os pés e onde dá para andar desde a entrada. */
export class Floor {
  /** Paredes, batentes, móveis e as bordas do mapa. */
  readonly solids: readonly Rect[];
  readonly grid: WalkGrid;
  private readonly reach: Uint8Array;
  private readonly walls: readonly Rect[];
  private readonly sideways: readonly { area: Rect; depth: number }[];

  constructor(readonly map: OfficeMap) {
    this.walls = [...map.walls, ...map.doors.flatMap(doorJambs)];
    const blocks = [...this.walls, ...map.props.flatMap((prop) => solidRect(prop) ?? [])];
    this.solids = [...blocks, ...mapBorders(map.widthPx, map.heightPx)];
    this.grid = new WalkGrid(map.widthPx, map.heightPx, blocks);
    this.reach = reachable(this.grid, map.spawn);
    this.sideways = map.props.flatMap(sidewaysSeat);
  }

  /**
   * A altura do desenho de uma pessoa: pela base dos pés, menos em quem está sentado (`seatDepth`) e em quem está em pé na frente de um
   * assento virado de lado: ele fica embaixo ou atrás dela, e não na frente.
   */
  depthAt(at: Point, seat: Seat | null): number {
    if (seat) return seatDepth(this.map, seat);
    return Math.max(SPRITE_DEPTH + at.y, ...this.sideways.filter(({ area }) => inZone(area, at)).map(({ depth }) => depth));
  }

  /** Dá para andar da entrada até a casa deste ponto? */
  open(at: Point): boolean {
    const { cx, cy } = this.grid.cellOf(at);
    return cx >= 0 && cy >= 0 && cx < this.grid.cols && cy < this.grid.rows && this.reach[cy * this.grid.cols + cx] === 1;
  }

  /** A pessoa pode ficar em pé aqui: fora de qualquer móvel, e com caminho até a entrada. */
  private stands(at: Point): boolean {
    if (feetBlocked(at, this.solids)) return false;
    const near = this.grid.nearestFree(at);
    return near !== null && Math.hypot(near.x - at.x, near.y - at.y) <= BESIDE_PX && this.open(near);
  }

  /**
   * Onde a pessoa que está em `at` fica: ali mesmo, se puder, ou no chão livre mais perto, contado por dentro das paredes (do outro
   * lado de uma delas pode ser mais perto em linha reta). `refuses`: onde o servidor não a deixaria entrar.
   */
  settle(at: Point, refuses: (to: Point) => boolean): Point {
    if (this.stands(at)) return at;
    const rooms = new WalkGrid(this.map.widthPx, this.map.heightPx, this.walls);
    const start = rooms.nearestFree(at);
    if (!start) return at;
    let best: Point | null = null;
    let bestDistance = Infinity;
    const first = rooms.cellOf(start);
    const seen = new Set([first.cy * rooms.cols + first.cx]);
    let ring = [first];
    // A `depth` passos, a casa fica a pelo menos `depth / √2` casas em linha reta: daí em diante nada mais perto aparece.
    for (let depth = 0; ring.length > 0 && ((depth - 1) * WALK_CELL) / Math.SQRT2 < bestDistance; depth++) {
      const next: typeof ring = [];
      for (const cell of ring) {
        const center = rooms.center(cell);
        const distance = Math.hypot(center.x - at.x, center.y - at.y);
        if (distance < bestDistance && this.open(center) && !refuses(center)) {
          best = center;
          bestDistance = distance;
        }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const side = { cx: cell.cx + dx, cy: cell.cy + dy };
          const id = side.cy * rooms.cols + side.cx;
          if (!rooms.free(side) || seen.has(id)) continue;
          seen.add(id);
          next.push(side);
        }
      }
      ring = next;
    }
    return best ?? this.map.spawn;
  }
}

/** Onde a pessoa está e, sentada, em que assento e para onde ela volta ao levantar. */
export interface Placed {
  at: Point;
  seat: Seat | null;
  standAt: Point | null;
}

/** A pessoa depois que os móveis mudaram: no mesmo assento, se ele continua lá; senão em pé, ali ou no chão livre mais perto. */
export function resettle(floor: Floor, me: Placed, refuses: (to: Point) => boolean): Placed {
  const seat = me.seat && seatAt(floor.map.seats, me.seat);
  if (seat) return { at: me.at, seat, standAt: me.standAt && floor.settle(me.standAt, refuses) };
  return { at: floor.settle(me.at, refuses), seat: null, standAt: null };
}

/** Os sprites ficam acima das camadas do mapa e se sobrepõem pela altura dos pés (y). */
export const SPRITE_DEPTH = 100;
/** Abaixo da área das mesas e do contorno da mesa livre, que são desenhados no chão. */
const RUG_DEPTH = SPRITE_DEPTH - 3;

export function pieceDepth(piece: MapProp): number {
  return propDef(piece.sprite)?.place === "rug" ? RUG_DEPTH : SPRITE_DEPTH + piece.y;
}

/** Num sofá, poltrona ou cadeira de lado, o assento e o chão na frente dele: ali, a pessoa aparece na frente do móvel. */
function sidewaysSeat(prop: MapProp): { area: Rect; depth: number }[] {
  const way = propDef(prop.sprite)?.seats[0]?.[2];
  if (way !== "left" && way !== "right") return [];
  const image = pieceImage(prop);
  const top = solidRect(prop)?.y ?? prop.y - image.height / 2;
  const width = image.width / 2 + PERSON_HALF_PX;
  return [{ area: { x: way === "left" ? prop.x - width : prop.x, y: top, width, height: prop.y - top }, depth: pieceDepth(prop) + 0.1 }];
}

/** Quem senta de frente ou de lado aparece na frente do móvel, que tem o encosto e o braço atrás; de costas, o encosto cobre a pessoa. */
export function seatDepth(map: Pick<OfficeMap, "props">, seat: Seat): number {
  const natural = SPRITE_DEPTH + seat.y;
  if (seat.dir === "up") return natural;
  const under = map.props.filter((prop) => propDef(prop.sprite)?.seats.some(([x, y]) => prop.x + x === seat.x && prop.y + y === seat.y));
  return Math.max(natural, ...under.map((prop) => pieceDepth(prop) + 0.1));
}

/** A peça na mão (#127): a cor do chão onde ela cabe e onde não, e a do desenho dela quando não cabe. */
export const HELD_FITS = 0x38d973;
export const HELD_REFUSED = 0xe5484d;
export const HELD_TINT = 0xff8080;

/** A seta em cima do aparelho de som, em Decorar (#125): em pixels do mapa, da ponta para cima. */
export const ARROW_ROWS = [1, 3, 5, 7, 9, 3, 3, 3, 3];
/** Quanto ela sobe, e em quanto tempo sobe e desce. */
export const ARROW_BOB = 4;
const ARROW_BOB_MS = 1_200;
/** A folga entre a ponta e o aparelho. */
const ARROW_GAP = 3;

export function arrowTip(device: DecorPiece): Point {
  return { x: device.x, y: pieceImage(device).y - ARROW_GAP };
}

export function arrowBob(time: number): number {
  return ((1 - Math.cos((time / ARROW_BOB_MS) * 2 * Math.PI)) / 2) * ARROW_BOB;
}

/** O ponto está na seta deste aparelho? `size`: de longe, ela cresce como os nomes. */
export function onArrow(device: DecorPiece, at: Point, size: number): boolean {
  const tip = arrowTip(device);
  return Math.abs(at.x - tip.x) <= (Math.max(...ARROW_ROWS) / 2 + 1) * size && at.y <= tip.y && at.y >= tip.y - (ARROW_ROWS.length + 1 + ARROW_BOB) * size;
}
