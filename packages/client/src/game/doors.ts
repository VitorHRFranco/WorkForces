import { roomAt, zoneDistance, type MapDoor, type OfficeMap, type Point } from "@workforces/protocol";

/** A que distância do vão alguém abre a porta (#121), em pixels do mapa. */
export const DOOR_NEAR_PX = 40;
/** Quanto dura cada quadro da porta girando. */
export const DOOR_STEP_MS = 60;

/** Os quadros de sprites/doors.png (tools/art/build_art.py), um por passo do giro: a porta de frente e, no fim, de lado. */
export const DOOR_FRAME = { width: 64, height: 96, columns: 4 };
/** Da porta de frente à de lado são quatro quadros, com três passos entre eles. */
const LAST_STEP = DOOR_FRAME.columns - 1;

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
  return map.doors.map(({ id, zone, room }) => {
    const closed = room !== null && closedRooms.has(room);
    const open = people.some(
      ({ point, me }) => zoneDistance(zone, point) <= DOOR_NEAR_PX && (!closed || roomAt(map, point) === room || (me && mayEnter(room!))),
    );
    return { id, open, closed };
  });
}

/** Uma folha da porta na cena: onde fica o canto do quadro, qual quadro e a base (para a ordem de desenho). */
export interface DoorLeaf {
  x: number;
  y: number;
  frame: number;
  flip: boolean;
  base: number;
}

/**
 * As folhas de uma porta no passo `step` do giro (0 encostada, `LAST_STEP` aberta). Numa parede horizontal são duas, que abrem para
 * baixo; numa vertical, uma, que encostada é vista de lado e aberta se apoia na parede de cima, sem tapar a passagem.
 */
export function doorLeaves(door: Pick<MapDoor, "zone" | "side">, step: number): DoorLeaf[] {
  const { x, y, width, height } = door.zone;
  if (door.side) {
    const lift = Math.round((step * 40) / LAST_STEP);
    return [{ x: x + width / 2 - 32 + Math.round((step * 16) / LAST_STEP), y: y - 16 - lift, frame: LAST_STEP - step, flip: false, base: step === 0 ? y + height : y + 48 - lift }];
  }
  const top = y + height - 64;
  const base = y + height + Math.round((step * 16) / LAST_STEP);
  const left = { x: x - 32, y: top, frame: step, flip: false, base };
  return [left, { ...left, x: x + width - 32, flip: true }];
}

/** O passo seguinte do giro, rumo a aberta ou encostada; sem animação, vai direto. */
export function nextDoorStep(step: number, open: boolean, deltaMs: number, animated: boolean): number {
  const target = open ? LAST_STEP : 0;
  if (!animated) return target;
  const change = deltaMs / DOOR_STEP_MS;
  return open ? Math.min(target, step + change) : Math.max(target, step - change);
}
