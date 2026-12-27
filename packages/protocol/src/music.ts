import { itemOf } from "./decor-catalog.js";
import { inZone, type MapProp, type OfficeMap, type Point } from "./map.js";

// A música do lounge (#125): onde ela toca e o aparelho de som em cima da mesa.

/** Quanto se afastar da área para a música parar: quem está parado na borda não a liga e desliga. */
export const MUSIC_LEAVE_PX = 24;

/** Quem está em `at` ouve a música? `wasIn`: já ouvia. */
export function inMusic(map: Pick<OfficeMap, "music">, at: Point, wasIn: boolean): boolean {
  return map.music.some((area) => inZone(area, at, wasIn ? MUSIC_LEAVE_PX : 0));
}

/** É um aparelho de som (toca-discos, rádio, toca-fitas ou caixa de som) na mesa dele? */
export function isMusicPiece(sprite: string): boolean {
  return itemOf(sprite)?.item.id === "music";
}

/** O aparelho que mostra a música e troca a faixa: o primeiro dentro de uma área; null num mapa sem ele. */
export function musicPieceOf(map: Pick<OfficeMap, "music" | "props">): MapProp | null {
  return map.props.find((prop) => isMusicPiece(prop.sprite) && inMusic(map, prop, false)) ?? null;
}
