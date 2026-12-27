import { z } from "zod";

/** Até 3 robôs por mesa (spec 8); do quarto em diante o cliente mostra "+N". */
export const MAX_ROBOT_SLOTS = 3;
/** Id de mesa: é o nome do objeto `desk` no Tiled e vai para o banco (`users.desk_id`). */
export const DESK_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
/** Nome de um móvel no atlas (props-atlas.ts). */
export const PROP_SPRITE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** A imagem do tileset fica na mesma pasta do .tmj: só o nome do arquivo, sem caminho. */
const IMAGE_NAME_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

const SEAT_DIRECTIONS = ["up", "down", "left", "right"] as const;

/** Para onde olha quem senta (as mesmas direções do `Direction` das mensagens). */
export type SeatDirection = (typeof SEAT_DIRECTIONS)[number];

const isSeatDirection = (value: unknown): value is SeatDirection => typeof value === "string" && (SEAT_DIRECTIONS as readonly string[]).includes(value);

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DeskSpot {
  id: string;
  /** Zona de proximidade, em pixels do mapa. */
  zone: Rect;
  /** Onde os robôs dos agentes aparecem (os pés de cada um). */
  slots: Point[];
}

/** Assento: quem para perto dele senta aqui, olhando para `dir`. */
export interface Seat extends Point {
  dir: SeatDirection;
}

/** Móvel ou decoração: a imagem `sprite` do atlas do cliente, com a base em (x, y). */
export interface MapProp extends Point {
  sprite: string;
}

/** Sala com chat próprio (#78): quem está dentro conversa só com quem está dentro. */
export interface MapRoom {
  id: string;
  /** O nome para mostrar (propriedade `label` do objeto no Tiled; sem ela, o id). */
  name: string;
  zone: Rect;
}

/** Os tipos de porta, na ordem das linhas de sprites/doors.png (#126). */
export const DOOR_STYLES = ["wood", "glass-light", "glass-dark"] as const;
export type DoorStyle = (typeof DOOR_STYLES)[number];
const isDoorStyle = (value: unknown): value is DoorStyle => (DOOR_STYLES as readonly unknown[]).includes(value);

/** Do topo da `zone` de uma porta ao pé dela: o vão e a face da parede abaixo dele, onde ficam as folhas (#121). */
export const DOOR_FOOT = 96;

/** Porta numa passagem de parede horizontal (#121): só desenho; quem barra a entrada é a regra da sala. */
export interface MapDoor {
  id: string;
  /** O vão da passagem. */
  zone: Rect;
  /** A sala que ela fecha; null quando não é de nenhuma. */
  room: string | null;
}

/** Quadro branco numa parede (#119): abre o quadro da sala indicada em `room`. */
export interface MapBoard {
  id: string;
  zone: Rect;
  room: string;
}

export interface OfficeMap {
  tileSize: number;
  cols: number;
  rows: number;
  widthPx: number;
  heightPx: number;
  backgroundColor: string | null;
  /** Os blocos das camadas que barram a passagem (propriedade `collides`). */
  walls: Rect[];
  /** Todas as posições do mapa são as dos pés (o meio da base do sprite). */
  spawn: Point;
  /** Na ordem do mapa: é a ordem em que as mesas são atribuídas. */
  desks: DeskSpot[];
  seats: Seat[];
  /** Na ordem do mapa. */
  props: MapProp[];
  /** As salas com chat próprio, na ordem do mapa; vazio num mapa sem objetos `room`. */
  rooms: MapRoom[];
  /** As portas, na ordem do mapa; vazio num mapa sem objetos `door`. */
  doors: MapDoor[];
  /** O tipo de todas as portas (propriedade `doors` do mapa; sem ela, madeira). */
  doorStyle: DoorStyle;
  /** Os quadros brancos, na ordem do mapa; vazio num mapa sem objetos `board` (#119). */
  boards: MapBoard[];
  /** Onde a música do lounge toca (#125); vazio num mapa sem objetos `music`. */
  music: Rect[];
  /** Nome do arquivo da imagem do tileset, ao lado do .tmj. */
  tilesetImage: string;
}

export class MapError extends Error {}

const Property = z.object({ name: z.string(), value: z.unknown() });
const MapObject = z.object({
  id: z.number(),
  name: z.string().optional(),
  type: z.string().optional(),
  class: z.string().optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  properties: z.array(Property).optional(),
});
type MapObject = z.infer<typeof MapObject>;
const TileLayer = z.object({
  type: z.literal("tilelayer"),
  name: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  data: z.array(z.number().int().min(0)),
  properties: z.array(Property).optional(),
});
const ObjectLayer = z.object({ type: z.literal("objectgroup"), name: z.string(), objects: z.array(MapObject) });
const Tileset = z.object({ firstgid: z.number().int().min(1), name: z.string(), image: z.string(), tilewidth: z.number().int(), tileheight: z.number().int() });
const TiledMap = z.object({
  orientation: z.literal("orthogonal"),
  infinite: z.boolean().optional(),
  width: z.number().int().min(1).max(1000),
  height: z.number().int().min(1).max(1000),
  tilewidth: z.number().int().min(1).max(256),
  tileheight: z.number().int().min(1).max(256),
  backgroundcolor: z.string().optional(),
  properties: z.array(Property).optional(),
  layers: z.array(z.discriminatedUnion("type", [TileLayer, ObjectLayer])),
  tilesets: z.array(z.unknown()),
});

// Tiled 1.9 gravava o tipo do objeto em "class"; as outras versões, em "type".
const kindOf = (object: MapObject) => object.type || object.class || "";

/** Confere o .tmj e extrai o que o escritório usa. Lança MapError com o motivo. */
export function parseOfficeMap(raw: unknown): OfficeMap {
  const parsed = TiledMap.safeParse(raw);
  if (!parsed.success) {
    throw new MapError(`unsupported format: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  }
  const tiled = parsed.data;
  if (tiled.infinite) throw new MapError("infinite maps aren't supported");
  if (tiled.tilewidth !== tiled.tileheight) throw new MapError("tiles must be square");
  const tileSize = tiled.tilewidth;
  const widthPx = tiled.width * tileSize;
  const heightPx = tiled.height * tileSize;

  if (tiled.tilesets.length !== 1) throw new MapError("the map must have exactly one tileset");
  const tilesetImage = readTileset(tiled.tilesets[0], tileSize);

  for (const layer of tiled.layers) {
    if (layer.type === "tilelayer" && (layer.width !== tiled.width || layer.height !== tiled.height || layer.data.length !== tiled.width * tiled.height)) {
      throw new MapError(`layer ${layer.name} has a different size than the map`);
    }
  }

  const walls: Rect[] = [];
  for (const layer of tiled.layers) {
    if (layer.type !== "tilelayer" || !layer.properties?.some((property) => property.name === "collides" && property.value === true)) continue;
    layer.data.forEach((tile, i) => {
      if (tile !== 0) walls.push({ x: (i % tiled.width) * tileSize, y: Math.floor(i / tiled.width) * tileSize, width: tileSize, height: tileSize });
    });
  }

  const objects = tiled.layers.flatMap((layer) => (layer.type === "objectgroup" ? layer.objects : []));
  const insidePoint = (point: Point) => point.x >= 0 && point.y >= 0 && point.x <= widthPx && point.y <= heightPx;
  const insideRect = (rect: Rect) => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= widthPx && rect.y + rect.height <= heightPx;
  const propertyOf = (object: MapObject, name: string): unknown => object.properties?.find((property) => property.name === name)?.value;

  const spawnObject = objects.find((object) => kindOf(object) === "spawn");
  if (!spawnObject) throw new MapError("the map needs an entrance object (type spawn)");
  const spawn = { x: spawnObject.x, y: spawnObject.y };
  if (!insidePoint(spawn)) throw new MapError("entrance outside the map");

  const desks: DeskSpot[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "desk")) {
    const id = object.name ?? "";
    if (!DESK_ID_PATTERN.test(id)) throw new MapError(`desk with invalid name: "${id}" (use lowercase letters, numbers and hyphens)`);
    if (desks.some((desk) => desk.id === id)) throw new MapError(`duplicate desk: ${id}`);
    const zone = { x: object.x, y: object.y, width: object.width ?? 0, height: object.height ?? 0 };
    if (zone.width <= 0 || zone.height <= 0) throw new MapError(`desk ${id} must be a rectangle`);
    if (!insideRect(zone)) throw new MapError(`desk ${id} outside the map`);
    desks.push({ id, zone, slots: [] });
  }

  for (const object of objects.filter((candidate) => kindOf(candidate) === "robot")) {
    const deskId = propertyOf(object, "desk");
    const desk = desks.find((candidate) => candidate.id === deskId);
    if (!desk) throw new MapError(`robot points to a desk that doesn't exist: ${String(deskId)}`);
    if (desk.slots.length >= MAX_ROBOT_SLOTS) throw new MapError(`desk ${desk.id} has more than ${MAX_ROBOT_SLOTS} robot slots`);
    const slot = { x: object.x, y: object.y };
    if (!insidePoint(slot)) throw new MapError(`robot of desk ${desk.id} outside the map`);
    desk.slots.push(slot);
  }

  const seats: Seat[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "seat")) {
    const dir = propertyOf(object, "dir");
    if (!isSeatDirection(dir)) throw new MapError(`seat with invalid direction: ${String(dir)} (use up, down, left or right)`);
    // O Tiled grava coordenadas em double; os clientes enviam posições inteiras e detectam "sentado" por igualdade exata.
    const seat = { x: Math.round(object.x), y: Math.round(object.y), dir };
    if (!insidePoint(seat)) throw new MapError("seat outside the map");
    seats.push(seat);
  }

  const props: MapProp[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "prop")) {
    const sprite = propertyOf(object, "sprite");
    if (typeof sprite !== "string" || !PROP_SPRITE_PATTERN.test(sprite)) throw new MapError(`prop with invalid sprite: ${String(sprite)}`);
    const prop = { x: object.x, y: object.y, sprite };
    if (!insidePoint(prop)) throw new MapError(`prop ${sprite} outside the map`);
    props.push(prop);
  }

  // Salas são opcionais: uma `room` inválida (sem retângulo, nome ruim, fora do mapa, repetida) é ignorada.
  const rooms: MapRoom[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "room")) {
    const id = object.name ?? "";
    const zone = { x: object.x, y: object.y, width: object.width ?? 0, height: object.height ?? 0 };
    if (!DESK_ID_PATTERN.test(id) || rooms.some((room) => room.id === id) || zone.width <= 0 || zone.height <= 0 || !insideRect(zone)) continue;
    const label = propertyOf(object, "label");
    rooms.push({ id, name: typeof label === "string" && label.trim() ? label.trim().slice(0, 40) : id, zone });
  }

  // Portas também são opcionais: uma inválida é ignorada, e uma sala desconhecida vira porta de nenhuma.
  const doors: MapDoor[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "door")) {
    const id = object.name ?? "";
    const zone = { x: object.x, y: object.y, width: object.width ?? 0, height: object.height ?? 0 };
    if (!DESK_ID_PATTERN.test(id) || doors.some((door) => door.id === id) || zone.width <= 0 || zone.height <= 0 || !insideRect(zone)) continue;
    const room = propertyOf(object, "room");
    doors.push({ id, zone, room: rooms.find((candidate) => candidate.id === room)?.id ?? null });
  }

  const doorStyle = tiled.properties?.find((property) => property.name === "doors")?.value;

  // Quadros brancos são opcionais (#119): um inválido ou de sala desconhecida é ignorado.
  const boards: MapBoard[] = [];
  for (const object of objects.filter((candidate) => kindOf(candidate) === "board")) {
    const id = object.name ?? "";
    const zone = { x: object.x, y: object.y, width: object.width ?? 0, height: object.height ?? 0 };
    if (!DESK_ID_PATTERN.test(id) || boards.some((board) => board.id === id) || zone.width <= 0 || zone.height <= 0 || !insideRect(zone)) continue;
    const room = rooms.find((candidate) => candidate.id === propertyOf(object, "room"))?.id;
    if (!room) continue;
    boards.push({ id, zone, room });
  }

  // A área de música também é opcional (#125): sem retângulo ou fora do mapa, é ignorada.
  const music = objects
    .filter((candidate) => kindOf(candidate) === "music")
    .map(({ x, y, width = 0, height = 0 }) => ({ x, y, width, height }))
    .filter((area) => area.width > 0 && area.height > 0 && insideRect(area));

  const backgroundColor = tiled.backgroundcolor && COLOR_PATTERN.test(tiled.backgroundcolor) ? tiled.backgroundcolor : null;
  return { tileSize, cols: tiled.width, rows: tiled.height, widthPx, heightPx, backgroundColor, walls, spawn, desks, seats, props, rooms, doors, doorStyle: isDoorStyle(doorStyle) ? doorStyle : "wood", boards, music, tilesetImage };
}

function readTileset(value: unknown, tileSize: number): string {
  if (typeof value === "object" && value !== null && "source" in value) {
    throw new MapError("external tilesets (.tsx) aren't supported: in Tiled, embed the tileset in the map");
  }
  const result = Tileset.safeParse(value);
  if (!result.success) throw new MapError("invalid tileset");
  const tileset = result.data;
  if (tileset.tilewidth !== tileSize || tileset.tileheight !== tileSize) throw new MapError(`tileset ${tileset.name} has tiles of a different size`);
  if (!IMAGE_NAME_PATTERN.test(tileset.image)) {
    throw new MapError(`the image of tileset ${tileset.name} must sit in the map folder (file name only): ${tileset.image}`);
  }
  return tileset.image;
}

/** Ponto dentro do retângulo, com folga (em px) para todos os lados. */
export function inZone(zone: Rect, point: Point, slack = 0): boolean {
  return (
    point.x >= zone.x - slack &&
    point.x <= zone.x + zone.width + slack &&
    point.y >= zone.y - slack &&
    point.y <= zone.y + zone.height + slack
  );
}

/** Primeira mesa (na ordem do mapa) cuja zona contém o ponto, sem folga. */
export function deskAt(map: OfficeMap, point: Point): DeskSpot | null {
  return map.desks.find((desk) => inZone(desk.zone, point)) ?? null;
}

/** A sala (o id) cujo retângulo contém o ponto, sem folga (#78); null fora de todas. */
export function roomAt(map: Pick<OfficeMap, "rooms">, point: Point): string | null {
  return map.rooms.find((room) => inZone(room.zone, point))?.id ?? null;
}
