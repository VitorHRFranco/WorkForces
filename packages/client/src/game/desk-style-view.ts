import { inZone, type DeskStyle, type MapProp, type OfficeMap, type Point, type Rect } from "@workforces/protocol";

/**
 * O móvel da mesa `deskId` no mapa (#63): o `desk-*` cuja base fica dentro da zona dela. Null se a mesa não existe ou se o
 * mapa (feito à mão) não tem móvel de mesa ali: o estilo então não tem onde aparecer, e nada mais muda.
 */
export function deskPropOf(map: OfficeMap, deskId: string): MapProp | null {
  const desk = map.desks.find((candidate) => candidate.id === deskId);
  if (!desk) return null;
  return map.props.find((prop) => prop.sprite.startsWith("desk-") && inZone(desk.zone, prop)) ?? null;
}

/** O que vai em cima da mesa: o sprite e a base dele, a partir da base da mesa. */
export interface DeskThing {
  sprite: string;
  offset: Point;
}

/** Os dois lugares do tampo (#156): a planta à esquerda do notebook e o enfeite à direita, abaixo da plaquinha com o nome. */
const PLANT_OFFSET: Point = { x: -19, y: -22 };
const TOY_OFFSET: Point = { x: 19, y: -22 };

/** Os sprites da mesa com o estilo do dono; sem estilo, o do mapa (`original`) e nada em cima. */
export function deskSprites(style: DeskStyle | null, original: string): { desk: string; things: DeskThing[] } {
  if (!style) return { desk: original, things: [] };
  const things: DeskThing[] = [];
  if (style.plant !== "none") things.push({ sprite: `pot-${style.plant}`, offset: PLANT_OFFSET });
  if (style.toy !== "none") things.push({ sprite: `toy-${style.toy}`, offset: TOY_OFFSET });
  return { desk: `desk-${style.desk}-${style.laptop}`, things };
}

/** O retângulo das mesas na escolha (#68), com `padding` em volta, sem sair do mapa. Sem mesas no mapa, o mapa inteiro. */
export function desksFrame(map: OfficeMap, padding: number): Rect {
  if (map.desks.length === 0) return { x: 0, y: 0, width: map.widthPx, height: map.heightPx };
  const x0 = Math.max(0, Math.min(...map.desks.map((desk) => desk.zone.x)) - padding);
  const y0 = Math.max(0, Math.min(...map.desks.map((desk) => desk.zone.y)) - padding);
  const x1 = Math.min(map.widthPx, Math.max(...map.desks.map((desk) => desk.zone.x + desk.zone.width)) + padding);
  const y1 = Math.min(map.heightPx, Math.max(...map.desks.map((desk) => desk.zone.y + desk.zone.height)) + padding);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** A folga em volta das mesas na câmera da escolha, em pixels do mapa: deixa ver as plaquinhas e as cadeiras. */
const CHOOSE_PADDING = 16;
/** O que o aviso "Escolha sua mesa" cobre no alto do jogo, em pixels da tela. */
export const CHOOSE_TOP_PX = 116;

/** A câmera da escolha da mesa (#68): todas as mesas inteiras, no que sobra da janela abaixo do aviso (#126). */
export function chooseView(map: OfficeMap, screen: { width: number; height: number }): { zoom: number; center: Point } {
  const frame = desksFrame(map, CHOOSE_PADDING);
  const zoom = Math.min(screen.width / frame.width, (screen.height - CHOOSE_TOP_PX) / frame.height);
  return { zoom, center: { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 - CHOOSE_TOP_PX / 2 / zoom } };
}
