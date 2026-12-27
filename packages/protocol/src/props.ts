import type { MapProp, Point, Rect, SeatDirection } from "./map.js";
import { PROPS_ATLAS } from "./props-atlas.js";

/** Um móvel no atlas props.png (gerado por tools/art/build_art.py). As medidas são relativas à âncora, o meio da base. */
export interface PropDef {
  x: number;
  y: number;
  w: number;
  h: number;
  /** [esquerda, topo, largura, altura], ou null quando o móvel não bloqueia a passagem. */
  solid: readonly number[] | null;
  /** Onde ele vai: no chão, na face de uma parede ou por baixo de tudo. */
  place: "floor" | "wall" | "rug";
  /** Onde se senta nele, e para onde a pessoa olha. */
  seats: readonly (readonly [number, number, SeatDirection])[];
}

/** O móvel com esse nome no atlas, ou null (o mapa pode citar um nome que o atlas não tem). */
export function propDef(sprite: string): PropDef | null {
  return Object.hasOwn(PROPS_ATLAS, sprite) ? PROPS_ATLAS[sprite]! : null;
}

/** A âncora dentro da imagem: o meio da base, arredondado para baixo para não cair em meio pixel. */
export function propOrigin(def: Pick<PropDef, "w" | "h">): Point {
  return { x: Math.floor(def.w / 2), y: def.h };
}

/** O retângulo que bloqueia a passagem, em pixels do mapa; null se o móvel não bloqueia ou não existe no atlas. */
export function solidRect(prop: MapProp): Rect | null {
  const solid = propDef(prop.sprite)?.solid;
  if (!solid) return null;
  const [left, top, width, height] = solid as [number, number, number, number];
  return { x: prop.x + left, y: prop.y + top, width, height };
}
