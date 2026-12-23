import { roomAt, zoneDistance, type MapDoor, type OfficeMap, type Point } from "@workforces/protocol";

/** A que distância do vão alguém abre a porta (#121), em pixels do mapa. */
export const DOOR_NEAR_PX = 40;
/** Quanto dura cada quadro da porta girando. */
export const DOOR_STEP_MS = 60;

/** Na sala fechada a porta só abre para quem está passando por ela. */
export const DOOR_CLOSED_NEAR_PX = 12;

/** Quantos quadros tem cada porta, da encostada à aberta. */
const DOOR_STEPS = 4;
const LAST_STEP = DOOR_STEPS - 1;
/** Os quadros de sprites/doors.png (tools/art/build_art.py): por linha, os da porta de frente e os da de lado. */
export const DOOR_FRAME = { width: 96, height: 96, columns: 2 * DOOR_STEPS };

export interface DoorView {
  id: string;
  open: boolean;
  /** A sala desta porta está fechada para reunião. */
  closed: boolean;
}

/**
 * Como cada porta está (#121): abre com alguém por perto. Na sala fechada, quem ficou barrado do lado de fora não a abre: só
 * conta quem está dentro dela, e você, se puder entrar.
 */
export function doorViews(
  map: Pick<OfficeMap, "doors" | "rooms">,
  people: readonly { point: Point; me: boolean }[],
  closedRooms: ReadonlySet<string>,
  mayEnter: (room: string) => boolean,
): DoorView[] {
  return map.doors.map(({ id, zone, room, side }) => {
    // A porta de frente fica na face da parede, abaixo do vão: quem vem de baixo chega nela antes.
    const passage = side ? zone : { ...zone, height: DOOR_FRAME.height };
    const closed = room !== null && closedRooms.has(room);
    const open = people.some(
      ({ point, me }) => zoneDistance(passage, point) <= (closed ? DOOR_CLOSED_NEAR_PX : DOOR_NEAR_PX) && (!closed || roomAt(map, point) === room || (me && mayEnter(room!))),
    );
    return { id, open, closed };
  });
}

/** Onde desenhar uma porta, com qual quadro e em que ordem. */
export interface DoorImage {
  x: number;
  y: number;
  frame: number;
  base: number;
}

/**
 * A porta no passo `step` (0 encostada, `LAST_STEP` aberta). Numa parede horizontal ela cobre o topo da parede e a face abaixo dele:
 * quem passa fica atrás do batente e aparece pelo vão. Numa vertical, vista de cima, a folha abre para a direita, por baixo de quem passa.
 */
export function doorImage({ zone, side }: Pick<MapDoor, "zone" | "side">, step: number, closed: boolean): DoorImage {
  const frame = step + (side ? DOOR_STEPS : 0) + (closed ? DOOR_FRAME.columns : 0);
  return { x: zone.x, y: zone.y, frame, base: side ? zone.y : zone.y + DOOR_FRAME.height };
}

/** O meio da porta, onde fica a placa "fechada". */
export function doorMiddle({ zone, side }: Pick<MapDoor, "zone" | "side">): Point {
  return { x: zone.x + zone.width / 2, y: zone.y + (side ? zone.height / 2 : 62) };
}

/** O passo seguinte, rumo a aberta ou encostada; sem animação, vai direto. */
export function nextDoorStep(step: number, open: boolean, deltaMs: number, animated: boolean): number {
  const target = open ? LAST_STEP : 0;
  if (!animated) return target;
  const change = deltaMs / DOOR_STEP_MS;
  return open ? Math.min(target, step + change) : Math.max(target, step - change);
}
