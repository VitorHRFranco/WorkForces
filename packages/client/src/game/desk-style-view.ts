import { inZone, type DeskStyle, type MapProp, type OfficeMap } from "@workforces/protocol";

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
