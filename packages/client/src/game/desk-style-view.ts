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

/** Os sprites da mesa com o estilo do dono; sem estilo, o do mapa (`original`) e nenhum enfeite. */
export function deskSprites(style: DeskStyle | null, original: string): { desk: string; deco: string | null } {
  if (!style) return { desk: original, deco: null };
  return { desk: `desk-${style.desk}-${style.laptop}`, deco: style.plant === "none" ? null : `deco-${style.plant}` };
}

/**
 * A base do enfeite (#63): no chão, na frente da mesa e à esquerda da cadeira. À direita ficam os robôs dos agentes (que o
 * cobririam), e à esquerda da primeira mesa de cada fileira fica a parede.
 */
export const DECO_OFFSET = { x: -20, y: 14 } as const;

export function decoBase(prop: Point): Point {
  return { x: prop.x + DECO_OFFSET.x, y: prop.y + DECO_OFFSET.y };
}

/**
 * O retângulo que a câmera enquadra na escolha da mesa (#68): todas as mesas, com `padding` em volta (e `top` em cima, onde
 * fica o aviso da página), sem sair do mapa. Sem mesas no mapa, o mapa inteiro.
 */
export function desksFrame(map: OfficeMap, padding: number, top = padding): Rect {
  if (map.desks.length === 0) return { x: 0, y: 0, width: map.widthPx, height: map.heightPx };
  const x0 = Math.max(0, Math.min(...map.desks.map((desk) => desk.zone.x)) - padding);
  const y0 = Math.max(0, Math.min(...map.desks.map((desk) => desk.zone.y)) - top);
  const x1 = Math.min(map.widthPx, Math.max(...map.desks.map((desk) => desk.zone.x + desk.zone.width)) + padding);
  const y1 = Math.min(map.heightPx, Math.max(...map.desks.map((desk) => desk.zone.y + desk.zone.height)) + padding);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
