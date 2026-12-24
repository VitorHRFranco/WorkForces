import { roomAt, zoneDistance, type MapDoor, type OfficeMap, type Point } from "@workforces/protocol";

/** A que distância da soleira os pés de alguém abrem a porta (#121), em pixels do mapa: quase dentro do vão. */
export const DOOR_NEAR_PX = 6;
/** Quanto dura cada quadro da porta girando. */
export const DOOR_STEP_MS = 45;

/** Quantos quadros tem cada porta, da encostada à aberta. */
const DOOR_STEPS = 4;
const LAST_STEP = DOOR_STEPS - 1;
/** Os quadros de sprites/doors.png (tools/art/build_art.py): por linha, os de quando ela abre para cima e os de quando abre para baixo. */
export const DOOR_FRAME = { width: 128, height: 128, columns: 2 * DOOR_STEPS };
/** O que o quadro tem a mais de cada lado do vão, para as folhas abertas em leque. */
const DOOR_MARGIN = 32;
/** Do topo da parede ao pé da porta: o vão e a face da parede abaixo dele, onde ficam as folhas. */
const DOOR_FOOT = 96;
/** Daqui até o pé é a soleira. Quem vem de cima anda antes por trás da parede e do batente, e ainda não chegou à porta. */
const DOOR_HEAD = 64;

/** Para onde as folhas abrem no mapa. */
export type DoorWay = "up" | "down";

export interface DoorView {
  id: string;
  open: boolean;
  /** A sala desta porta está fechada para reunião. */
  closed: boolean;
  /** Ela se afasta de quem a abre: para cima com quem vem de baixo, e para baixo com quem vem de cima. */
  way: DoorWay;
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
    const passage = { ...zone, y: zone.y + DOOR_HEAD, height: DOOR_FOOT - DOOR_HEAD };
    const closed = room !== null && closedRooms.has(room);
    let opener: Point | null = null;
    let nearest = DOOR_NEAR_PX;
    for (const { point, me } of people) {
      const distance = zoneDistance(passage, point);
      if (distance > nearest || (closed && roomAt(map, point) !== room && !(me && mayEnter(room!)))) continue;
      opener = point;
      nearest = distance;
    }
    return { id, open: opener !== null, closed, way: opener && opener.y < passage.y + passage.height / 2 ? "down" : "up" };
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
 * A porta no passo `step` (0 encostada, `LAST_STEP` aberta). Ela cobre o topo da parede e a face abaixo dele: quem passa fica atrás
 * do batente e aparece pelo vão.
 */
export function doorImage({ zone }: Pick<MapDoor, "zone">, step: number, way: DoorWay, closed: boolean): DoorImage {
  const frame = step + (way === "down" ? DOOR_STEPS : 0) + (closed ? DOOR_FRAME.columns : 0);
  return { x: zone.x - DOOR_MARGIN, y: zone.y, frame, base: zone.y + DOOR_FOOT };
}

/** Onde fica a placa "fechada". */
export function doorSignAt({ zone }: Pick<MapDoor, "zone">): Point {
  return { x: zone.x + zone.width / 2, y: zone.y + 62 };
}

/** O passo seguinte, rumo a aberta ou encostada; sem animação, vai direto. */
export function nextDoorStep(step: number, open: boolean, deltaMs: number, animated: boolean): number {
  const target = open ? LAST_STEP : 0;
  if (!animated) return target;
  const change = deltaMs / DOOR_STEP_MS;
  return open ? Math.min(target, step + change) : Math.max(target, step - change);
}
