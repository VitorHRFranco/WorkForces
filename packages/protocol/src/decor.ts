import { z } from "zod";
import { itemOf } from "./decor-catalog.js";
import { DOOR_FOOT, inZone, type MapProp, type OfficeMap, type Point, type Rect, type Seat } from "./map.js";
import { isMusicPiece } from "./music.js";
import { propDef, propOrigin, solidRect } from "./props.js";
import { ARRIVE_PX, SIT_RADIUS, WALK_CELL, WalkGrid, boardSpot, doorJambs, reachable } from "./walk.js";

// A decoração do escritório (#127): quais móveis se movem, onde cada um pode ficar e o mapa com eles no lugar.
// O app usa as regras para mostrar se a peça cabe, e o servidor, para conferir a lista inteira antes de guardar.

/** As plantas prontas têm de 13 a 56. */
export const MAX_DECOR = 200;

/** Uma peça solta: o desenho e onde fica o meio da base dela, em pixels inteiros do mapa. */
export type DecorPiece = MapProp;
export const DecorPiece = z.object({
  sprite: z.string().refine((sprite) => itemOf(sprite) !== null),
  x: z.number().int(),
  y: z.number().int(),
});
export const DecorPieces = z.array(DecorPiece).max(MAX_DECOR);

/** O servidor guarda a decoração e a manda a todos (#127). */
export const FEATURE_DECOR = "decor";

// Entre o app e o servidor, uma peça que o outro lado não conhece não derruba a mensagem: quem confere é `DecorPieces`.
const SentPieces = z.array(z.object({ sprite: z.string().max(40), x: z.number(), y: z.number() })).max(MAX_DECOR).nullable();
/** A decoração em uso: `pieces` null são as peças que vieram com a planta; `rev` sobe a cada mudança. */
export const DecorState = z.object({ rev: z.number().int().min(0), pieces: SentPieces });
export type DecorState = z.infer<typeof DecorState>;
const DecorPerson = z.object({ id: z.number().int().min(1), name: z.string() });

/** Pede a vez de decorar; `take` a toma de quem está decorando. Só vai a um servidor que anunciou `FEATURE_DECOR`. */
export const DecorOpen = z.object({ type: z.literal("decorOpen"), take: z.boolean().optional() });
/** Devolve a vez sem salvar. */
export const DecorClose = z.object({ type: z.literal("decorClose") });
/** Troca a decoração de todos; `rev` é o número da que a pessoa começou a mudar. */
export const DecorSave = DecorState.extend({ type: z.literal("decorSave") });
/** Com quem está a vez: a resposta a `decorOpen`, e o aviso a quem a perdeu (null: perdeu o cargo). */
export const DecorTurn = z.object({ type: z.literal("decorTurn"), by: DecorPerson.nullable() });
/** A decoração mudou; vai a todos, também a quem salvou. */
export const DecorUpdated = DecorState.extend({ type: z.literal("decorUpdated"), by: DecorPerson });
/** O `decorSave` não valeu: a vez não é da pessoa, a decoração já é outra ou uma peça não pode ficar onde está. */
export const DecorRefused = z.object({ type: z.literal("decorRefused"), reason: z.enum(["turn", "rev", "invalid"]) });

/** Por que uma peça não pode ficar onde está. */
export type DecorProblem = "outside" | "wall" | "notWall" | "desk" | "door" | "entrance" | "occupied" | "path" | "stays";

/** O móvel faz parte da decoração? As mesas, as cadeiras delas e o que é da reunião (mesa, TV e quadro branco) ficam com a planta. */
export function isLoose(map: Pick<OfficeMap, "boards">, prop: MapProp): boolean {
  if (itemOf(prop.sprite) === null) return false;
  return !map.boards.some((board) => inZone(board.zone, { x: prop.x, y: prop.y - 4 }));
}

/** As peças que vieram com a planta. */
export function loosePieces(map: Pick<OfficeMap, "boards" | "props">): DecorPiece[] {
  return map.props.filter((prop) => isLoose(map, prop)).map(({ sprite, x, y }) => ({ sprite, x: Math.round(x), y: Math.round(y) }));
}

/** Os aparelhos de som da planta: cada um fica sempre no lugar dele, e a decoração só troca o desenho (#125). */
const devicesOf = (map: Pick<OfficeMap, "boards" | "props">): DecorPiece[] => loosePieces(map).filter(({ sprite }) => isMusicPiece(sprite));

/** Os aparelhos da planta que não estão na lista: valem como vieram, e um escritório nunca fica sem o dele. */
const missingDevices = (devices: readonly DecorPiece[], pieces: readonly DecorPiece[]): DecorPiece[] =>
  devices.filter((device) => !pieces.some((piece) => isMusicPiece(piece.sprite) && piece.x === device.x && piece.y === device.y));

/** A lista com os aparelhos que faltam nela. */
export function withDevices(map: Pick<OfficeMap, "boards" | "props">, pieces: readonly DecorPiece[]): DecorPiece[] {
  return [...missingDevices(devicesOf(map), pieces), ...pieces];
}

/** Os assentos que as peças trazem. */
function seatsOf(pieces: readonly DecorPiece[]): Seat[] {
  return pieces.flatMap((piece) => (propDef(piece.sprite)?.seats ?? []).map(([x, y, dir]) => ({ x: piece.x + x, y: piece.y + y, dir })));
}

/** Um assento do mapa a até isto do que a peça traz é o dela (num mapa feito à mão, ele pode estar um pouco ao lado). */
const SAME_SEAT_PX = 8;

/** O mapa com estas peças no lugar das que vieram com a planta; null deixa como veio. */
export function withDecor(map: OfficeMap, pieces: readonly DecorPiece[] | null): OfficeMap {
  if (pieces === null) return map;
  const gone = seatsOf(loosePieces(map));
  const fixed = map.seats.filter((seat) => !gone.some((other) => Math.hypot(other.x - seat.x, other.y - seat.y) <= SAME_SEAT_PX));
  return { ...map, props: [...map.props.filter((prop) => !isLoose(map, prop)), ...withDevices(map, pieces)], seats: [...fixed, ...seatsOf(pieces)] };
}

/** O que as regras precisam de um mapa, calculado uma vez só. */
export interface DecorContext {
  map: OfficeMap;
  /** Os móveis que ficam com a planta. */
  fixed: readonly MapProp[];
  /** Os aparelhos de som da planta (#125). */
  devices: readonly DecorPiece[];
  /** As casas de face de parede ("coluna,linha"), onde vão os quadros. */
  faces: ReadonlySet<string>;
  /** O que barra a passagem sem nenhuma peça. */
  blocks: readonly Rect[];
  /** Os lugares que precisam continuar com caminho desde a entrada; cada um vale se uma das casas dele for alcançada. */
  goals: readonly (readonly number[])[];
}

const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const shrink = (rect: Rect, by: number): Rect => ({ x: rect.x + by, y: rect.y + by, width: rect.width - 2 * by, height: rect.height - 2 * by });

/** O retângulo do desenho no mapa. */
export function pieceImage(piece: DecorPiece): Rect {
  const def = propDef(piece.sprite) ?? { w: 0, h: 0 };
  const origin = propOrigin(def);
  return { x: piece.x - origin.x, y: piece.y - origin.y, width: def.w, height: def.h };
}

/** O pé da peça no chão: o que ela bloqueia, ou uma faixa na base das que não bloqueiam. */
export function pieceFoot(piece: DecorPiece): Rect {
  const { x, width } = pieceImage(piece);
  return solidRect(piece) ?? { x, y: piece.y - FOOT, width, height: FOOT };
}
const FOOT = 8;

const placeOf = (sprite: string) => propDef(sprite)?.place ?? "floor";
/** As divisórias encostam umas nas outras e nas paredes, e entram na área de uma mesa. */
const isPartition = (sprite: string): boolean => {
  const id = itemOf(sprite)?.item.id;
  return id === "cubicle" || id === "glass-divider";
};

/** A face de uma parede: as duas casas de baixo de cada trecho de três ou mais com chão embaixo. */
function wallFaces(map: OfficeMap): Set<string> {
  const size = map.tileSize;
  const walls = new Set(map.walls.map(({ x, y }) => `${x / size},${y / size}`));
  const faces = new Set<string>();
  for (const wall of map.walls) {
    const x = wall.x / size;
    const y = wall.y / size;
    if (y + 1 >= map.rows || walls.has(`${x},${y + 1}`) || !walls.has(`${x},${y - 1}`) || !walls.has(`${x},${y - 2}`)) continue;
    faces.add(`${x},${y}`).add(`${x},${y - 1}`);
  }
  return faces;
}

const gridWith = ({ map, blocks }: Pick<DecorContext, "map" | "blocks">, pieces: readonly DecorPiece[]): WalkGrid =>
  new WalkGrid(map.widthPx, map.heightPx, [...blocks, ...pieces.flatMap((piece) => solidRect(piece) ?? [])]);

/** A folga, em px, em volta do ponto em frente a uma porta e a um quadro branco. */
const DOOR_FRONT = 12;
const BOARD_FRONT = 16;

export function decorContext(map: OfficeMap): DecorContext {
  const fixed = map.props.filter((prop) => !isLoose(map, prop));
  const blocks = [...map.walls, ...map.doors.flatMap(doorJambs), ...fixed.flatMap((prop) => solidRect(prop) ?? [])];
  const grid = gridWith({ map, blocks }, []);
  const open = reachable(grid, map.spawn);
  /** As casas cujo meio passa em `inside`; as que já não têm caminho na planta não contam. */
  const cells = (zone: Rect, inside: (center: Point) => boolean): number[] => {
    const from = grid.cellOf({ x: Math.max(0, zone.x), y: Math.max(0, zone.y) });
    const to = grid.cellOf({ x: Math.min(map.widthPx - 1, zone.x + zone.width), y: Math.min(map.heightPx - 1, zone.y + zone.height) });
    const found: number[] = [];
    for (let cy = from.cy; cy <= Math.min(to.cy, grid.rows - 1); cy++) {
      for (let cx = from.cx; cx <= Math.min(to.cx, grid.cols - 1); cx++) {
        const cell = cy * grid.cols + cx;
        if (open[cell] && inside(grid.center({ cx, cy }))) found.push(cell);
      }
    }
    return found;
  };
  const near = (at: Point, radius: number) =>
    cells({ x: at.x - radius, y: at.y - radius, width: 2 * radius, height: 2 * radius }, (center) => Math.hypot(center.x - at.x, center.y - at.y) <= radius);
  const goals = [
    // Em cada mesa, o assento de quem é dono e um lugar para quem visita.
    ...map.desks.flatMap(({ zone }) => {
      const seat = map.seats.find((candidate) => inZone(zone, candidate));
      const visit = cells(zone, (center) => inZone(zone, center) && !(seat && Math.hypot(center.x - seat.x, center.y - seat.y) <= SIT_RADIUS + ARRIVE_PX));
      return seat ? [near(seat, SIT_RADIUS), visit] : [visit];
    }),
    ...map.seats.filter((seat) => map.rooms.some(({ zone }) => inZone(zone, seat))).map((seat) => near(seat, SIT_RADIUS)),
    ...map.doors.flatMap(({ zone }) => {
      const x = zone.x + zone.width / 2;
      return [near({ x, y: zone.y - DOOR_FRONT }, DOOR_FRONT), near({ x, y: zone.y + DOOR_FOOT + DOOR_FRONT }, DOOR_FRONT)];
    }),
    ...map.boards.map((board) => near(boardSpot(board), BOARD_FRONT)),
  ].filter((goal) => goal.length > 0);
  return { map, fixed, devices: devicesOf(map), faces: wallFaces(map), blocks, goals };
}

/** Quanto de um quadro pode passar da face da parede em cima, e de cada lado. */
const FRAME_ABOVE = 8;
const FRAME_SIDE = 4;
/** Quanto do fundo de um móvel pode ficar dentro da parede em que ele encosta. */
const WALL_LEAN = 8;
/** Quanto do chão fica livre antes e depois do vão de uma porta. */
const DOOR_CLEAR = 16;
/** As folhas que abrem para baixo passam dos 90 graus: quanto elas saem de cada lado do vão, e até onde chegam na frente da parede. */
const LEAF_SIDE = 12;
const LEAF_REACH = 28;
/** O chão que as folhas de uma porta varrem ao abrir. */
const leaves = (zone: Rect): Rect => ({ x: zone.x - LEAF_SIDE, y: zone.y + DOOR_FOOT, width: zone.width + 2 * LEAF_SIDE, height: LEAF_REACH });
/** Metade do lado do quadrado livre em volta de onde as pessoas aparecem. */
const ENTRANCE = 20;

/** O que impede a peça de ficar ali, sem contar o caminho. */
function placeProblem({ map, fixed, devices, faces }: DecorContext, piece: DecorPiece, others: readonly DecorPiece[]): Exclude<DecorProblem, "path"> | null {
  if (isMusicPiece(piece.sprite) && !devices.some(({ x, y }) => x === piece.x && y === piece.y)) return "stays";
  const image = pieceImage(piece);
  const place = placeOf(piece.sprite);
  // O topo de um móvel alto pode passar da borda de cima: o que conta é o pé.
  if (image.x < 0 || (place === "floor" ? piece.y : image.y) < 0 || image.x + image.width > map.widthPx || piece.y > map.heightPx) return "outside";
  if (place === "rug") return map.walls.some((wall) => overlap(wall, shrink(image, 2))) ? "wall" : null;
  if (place === "wall") {
    const size = map.tileSize;
    for (let y = Math.floor((image.y + FRAME_ABOVE) / size); y <= Math.floor((piece.y - 1) / size); y++) {
      for (let x = Math.floor((image.x + FRAME_SIDE) / size); x <= Math.floor((image.x + image.width - FRAME_SIDE - 1) / size); x++) if (!faces.has(`${x},${y}`)) return "notWall";
    }
    if (map.doors.some(({ zone }) => overlap(image, { ...leaves(zone), y: zone.y, height: DOOR_FOOT }))) return "door";
    const slim = shrink(image, 2);
    return [...fixed, ...others].some((other) => placeOf(other.sprite) === "wall" && overlap(slim, pieceImage(other))) ? "occupied" : null;
  }
  const partition = isPartition(piece.sprite);
  const foot = pieceFoot(piece);
  // Uma divisória corre pela parede: dela só conta a base.
  const deep = partition ? FOOT : Math.max(FOOT, foot.height - WALL_LEAN);
  const base = { ...foot, y: piece.y - deep, height: deep };
  if (map.walls.some((wall) => overlap(wall, partition ? shrink(base, 3) : base))) return "wall";
  if (map.doors.some(({ zone }) => overlap(foot, { ...zone, y: zone.y - DOOR_CLEAR, height: DOOR_FOOT + 2 * DOOR_CLEAR }) || overlap(foot, leaves(zone)))) return "door";
  const inDesk = partition
    ? map.desks.some(({ slots }) => slots.some((slot) => overlap(foot, { x: slot.x - 6, y: slot.y - 8, width: 12, height: 8 })))
    : map.desks.some(({ zone }) => overlap(foot, zone));
  if (inDesk) return "desk";
  const blocked = fixed.some((prop) => {
    const solid = solidRect(prop);
    return solid !== null && overlap(foot, solid);
  });
  if (blocked) return "occupied";
  const onOther = others.some((other) => placeOf(other.sprite) === "floor" && !(partition && isPartition(other.sprite)) && overlap(shrink(foot, 2), shrink(pieceFoot(other), 2)));
  if (onOther) return "occupied";
  const { spawn } = map;
  return solidRect(piece) && overlap(foot, { x: spawn.x - ENTRANCE, y: spawn.y - ENTRANCE, width: 2 * ENTRANCE, height: 2 * ENTRANCE }) ? "entrance" : null;
}

/** Com estas peças, dá para ir da entrada até cada mesa, cadeira da reunião, porta e quadro branco? */
function pathOpen(ctx: DecorContext, pieces: readonly DecorPiece[]): boolean {
  const open = reachable(gridWith(ctx, pieces), ctx.map.spawn);
  return ctx.goals.every((goal) => goal.some((cell) => open[cell]));
}

/** Por que a peça não pode ficar onde está, com as outras no lugar; null: pode. */
export function decorProblem(ctx: DecorContext, piece: DecorPiece, others: readonly DecorPiece[]): DecorProblem | null {
  const all = [...missingDevices(ctx.devices, [...others, piece]), ...others];
  const problem = placeProblem(ctx, piece, all);
  if (problem || !solidRect(piece)) return problem;
  return pathOpen(ctx, [...all, piece]) ? null : "path";
}

/** A primeira peça da lista que não pode ficar onde está; null: a lista inteira vale. */
export function checkDecor(ctx: DecorContext, pieces: readonly DecorPiece[]): { index: number; problem: DecorProblem } | null {
  const missing = missingDevices(ctx.devices, pieces);
  for (const [index, piece] of pieces.entries()) {
    const problem = placeProblem(ctx, piece, [...missing, ...pieces.slice(0, index)]);
    if (problem) return { index, problem };
  }
  return pathOpen(ctx, [...missing, ...pieces]) ? null : { index: pieces.length - 1, problem: "path" };
}

/** O que ainda cabe de uma decoração guardada: uma regra ou um desenho pode ter mudado numa versão nova. */
export function fitDecor(ctx: DecorContext, pieces: readonly DecorPiece[]): { pieces: DecorPiece[]; dropped: DecorPiece[] } {
  const kept: DecorPiece[] = [];
  const dropped: DecorPiece[] = [];
  const isDevice = ({ sprite }: DecorPiece) => isMusicPiece(sprite);
  // Os aparelhos primeiro, com os que faltam: quem está no lugar de um deles é que sai.
  const devices: DecorPiece[] = [];
  for (const piece of pieces.filter(isDevice)) (placeProblem(ctx, piece, devices) ? dropped : devices).push(piece);
  const standing = [...missingDevices(ctx.devices, devices), ...devices];
  for (const piece of pieces.filter((piece) => !isDevice(piece))) (placeProblem(ctx, piece, [...standing, ...kept]) ? dropped : kept).push(piece);
  while (!pathOpen(ctx, [...standing, ...kept])) {
    const last = kept.findLastIndex((piece) => solidRect(piece) !== null);
    if (last === -1) break;
    dropped.push(...kept.splice(last, 1));
  }
  const stay = new Set([...devices, ...kept]);
  return { pieces: pieces.filter((piece) => stay.has(piece)), dropped };
}
