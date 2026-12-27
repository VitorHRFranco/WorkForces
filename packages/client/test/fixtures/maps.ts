import { doorJambs, mapBorders, parseOfficeMap, solidRect, type OfficeMap, type Rect } from "@workforces/protocol";

/** Um mapa de assets/map/ e o que barra a passagem nele, como a cena do jogo monta. */
export interface MapUnderTest {
  file: string;
  map: OfficeMap;
  walls: Rect[];
  jambs: Rect[];
  /** Os móveis que barram, na ordem do mapa. */
  furniture: { sprite: string; rect: Rect }[];
  /** Paredes, batentes, móveis e a borda do mapa. */
  solids: Rect[];
}

function read(file: string, text: string): MapUnderTest {
  const map = parseOfficeMap(JSON.parse(text));
  const { walls } = map;
  const jambs = map.doors.flatMap(doorJambs);
  const furniture = map.props.flatMap((prop) => {
    const rect = solidRect(prop);
    return rect ? [{ sprite: prop.sprite, rect }] : [];
  });
  return { file, map, walls, jambs, furniture, solids: [...walls, ...jambs, ...furniture.map(({ rect }) => rect), ...mapBorders(map.widthPx, map.heightPx)] };
}

const files = import.meta.glob<string>("../../../../assets/map/*.tmj", { query: "?raw", import: "default", eager: true });

/** Todos os mapas do repositório: cada planta em cada visual (#126). */
export const MAPS: MapUnderTest[] = Object.entries(files).map(([path, text]) => read(path.split("/").pop()!, text));
/** O mapa de sempre: a Clássica no Acolhedor. */
export const OFFICE = MAPS.find(({ file }) => file === "office.tmj")!;
