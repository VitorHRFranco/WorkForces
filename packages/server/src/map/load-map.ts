import { readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { MapError, mapMark, parseOfficeMap, withFloor, type OfficeFloor, type OfficeMap } from "@workforces/protocol";
import { ServerConfigError } from "../config.js";

export interface LoadedMap {
  map: OfficeMap;
  /** O .tmj, já com o piso escolhido: o navegador desenha a partir dele. */
  raw: Buffer;
  /** A imagem do tileset (`map.tilesetImage`), lida da pasta do mapa. */
  image: Buffer;
  /** Identifica o conteúdo do mapa: a página que o abriu antes de ele mudar recarrega. */
  mark: string;
}

export const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/** Lê e confere o mapa na subida: um mapa que o escritório não sabe usar impede o servidor de subir. */
export function loadMap(file: string, floor: OfficeFloor | null = null): LoadedMap {
  let raw: Buffer;
  try {
    raw = readFileSync(file);
  } catch (error) {
    throw new ServerConfigError(`couldn't read the map ${file}: ${(error as Error).message}`);
  }
  let map: OfficeMap;
  let mark: string;
  try {
    const json = withFloor(JSON.parse(raw.toString("utf8").replace(/^\uFEFF/, "")), floor);
    map = parseOfficeMap(json);
    if (floor !== null) raw = Buffer.from(JSON.stringify(json));
    mark = mapMark(json);
  } catch (error) {
    if (error instanceof SyntaxError) throw new ServerConfigError(`invalid map (${file}): not valid JSON`);
    if (error instanceof MapError) throw new ServerConfigError(`invalid map (${file}): ${error.message}`);
    throw error;
  }
  if (!(extname(map.tilesetImage).toLowerCase() in IMAGE_TYPES)) {
    throw new ServerConfigError(`invalid map (${file}): the tileset image must be png, webp, gif or jpg: ${map.tilesetImage}`);
  }
  let image: Buffer;
  try {
    image = readFileSync(join(dirname(file), map.tilesetImage));
  } catch {
    throw new ServerConfigError(`tileset image not found: ${map.tilesetImage} (it must sit next to ${file})`);
  }
  return { map, raw, image, mark };
}
