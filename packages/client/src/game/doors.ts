import { DOOR_FOOT, DOOR_STYLES, KNOCK_NEAR_PX, atDoorOf, doorRect, inZone, roomAt, zoneDistance, type DoorStyle, type MapDoor, type OfficeMap, type Point, type Rect } from "@workforces/protocol";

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
/** Daqui até o pé é a soleira. Quem vem de cima passa antes por baixo do topo da parede e por trás do batente. */
const DOOR_HEAD = 64;

/** Onde o batente começa, abaixo do topo da parede. */
export const DOOR_TOP = 30;

/** Cada tipo de porta (#126) tem três linhas: a porta, a da sala fechada e o topo da parede que passa por cima do vão. */
const firstFrame = (style: DoorStyle) => DOOR_STYLES.indexOf(style) * 3 * DOOR_FRAME.columns;

/** O quadro do topo da parede por cima do vão. */
export function doorCapFrame(style: DoorStyle): number {
  return firstFrame(style) + 2 * DOOR_FRAME.columns;
}
/** A altura dele. */
const DOOR_CAP = 32;
/** Quanto do topo da parede se vê com alguém embaixo dele, e quanto dura a troca. */
const DOOR_CAP_SEEN = 0.35;
export const DOOR_CAP_MS = 150;
/** Da cabeça aos pés, em px do mapa. */
const PERSON_HEIGHT = 48;

/** Largura do batente que barra os pés, de cada lado do vão. */
const DOOR_JAMB = 8;

/** Para onde as folhas abrem no mapa. */
export type DoorWay = "up" | "down";

export interface DoorView {
  id: string;
  open: boolean;
  /** A sala desta porta está fechada para reunião. */
  closed: boolean;
  /** Há alguém embaixo do topo da parede, por cima do vão. */
  covers: boolean;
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
    const cap = { ...zone, y: zone.y + 1, height: DOOR_CAP + PERSON_HEIGHT - 2 };
    const covers = people.some(({ point }) => inZone(cap, point));
    return { id, open: opener !== null, closed, covers, way: opener && opener.y < passage.y + passage.height / 2 ? "down" : "up" };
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
 * A porta no passo `step` (0 encostada, `LAST_STEP` aberta). Ela fica na face da parede: quem passa fica atrás do batente e aparece
 * pelo vão. O topo da parede por cima é outra imagem, no mesmo lugar (`doorCapFrame`).
 */
export function doorImage({ zone }: Pick<MapDoor, "zone">, style: DoorStyle, step: number, way: DoorWay, closed: boolean): DoorImage {
  const frame = firstFrame(style) + step + (way === "down" ? DOOR_STEPS : 0) + (closed ? DOOR_FRAME.columns : 0);
  return { x: zone.x - DOOR_MARGIN, y: zone.y, frame, base: zone.y + DOOR_FOOT };
}

/**
 * O que barra a passagem dos dois lados do vão: os pés são mais estreitos que o corpo, e encostados na parede deixavam o braço por
 * cima dela.
 */
export function doorJambs(door: Pick<MapDoor, "zone">): Rect[] {
  const { x, y, width, height } = doorRect(door);
  return [x, x + width - DOOR_JAMB].map((left) => ({ x: left, y, width: DOOR_JAMB, height }));
}

/** Onde fica a placa "fechada". */
export function doorSignAt({ zone }: Pick<MapDoor, "zone">): Point {
  return { x: zone.x + zone.width / 2, y: zone.y + 62 };
}

/** A porta sob o ponteiro que leva a uma sala em que dá para bater (#123). */
export function knockDoorAt(map: Pick<OfficeMap, "doors">, shut: (room: string) => boolean, point: Point | null): (MapDoor & { room: string }) | null {
  if (!point) return null;
  return map.doors.find((door): door is MapDoor & { room: string } => door.room !== null && shut(door.room) && inZone(doorRect(door), point)) ?? null;
}

/** Onde parar para bater nesta porta: na frente dela, do lado de fora da sala. */
export function knockSpots(map: Pick<OfficeMap, "doors" | "rooms">, door: MapDoor & { room: string }): Point[] {
  const { x, y, width, height } = doorRect(door);
  const middle = x + width / 2;
  const gap = KNOCK_NEAR_PX / 2;
  return [{ x: middle, y: y + height + gap }, { x: middle, y: y - gap }].filter((spot) => atDoorOf(map, door.room, spot));
}

/** A opacidade seguinte do topo da parede: translúcido com alguém embaixo (`covers`), como nos jogos antigos, e inteiro sem ninguém. */
export function nextCapAlpha(alpha: number, covers: boolean, deltaMs: number, animated: boolean): number {
  const target = covers ? DOOR_CAP_SEEN : 1;
  if (!animated) return target;
  const change = ((1 - DOOR_CAP_SEEN) * deltaMs) / DOOR_CAP_MS;
  return covers ? Math.max(target, alpha - change) : Math.min(target, alpha + change);
}

/** O passo seguinte, rumo a aberta ou encostada; sem animação, vai direto. */
export function nextDoorStep(step: number, open: boolean, deltaMs: number, animated: boolean): number {
  const target = open ? LAST_STEP : 0;
  if (!animated) return target;
  const change = deltaMs / DOOR_STEP_MS;
  return open ? Math.min(target, step + change) : Math.max(target, step - change);
}
