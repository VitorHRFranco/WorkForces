import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DECOR_ITEMS, itemOf } from "../src/decor-catalog.js";
import { withDecor } from "../src/decor.js";
import { inZone, parseOfficeMap } from "../src/map.js";
import { MUSIC_LEAVE_PX, inMusic, isMusicPiece, musicPieceOf, trackAt } from "../src/music.js";
import { propDef, solidRect } from "../src/props.js";
import { WalkGrid, doorJambs, reachable } from "../src/walk.js";

// JSON do Tiled, mexido à vontade nos testes.
type Json = any;

const MAPS = new URL("../../../assets/map/", import.meta.url);
const files = readdirSync(MAPS).filter((file) => file.endsWith(".tmj"));
const read = (file: string): Json => JSON.parse(readFileSync(new URL(file, MAPS), "utf8"));

describe("a área de música do mapa (#125)", () => {
  const withMusic = (...areas: Json[]) => {
    const raw = read("office.tmj");
    const layer = raw.layers.find((item: Json) => item.type === "objectgroup");
    layer.objects = [...layer.objects.filter((object: Json) => object.type !== "music"), ...areas.map((area, i) => ({ id: 950 + i, name: "", type: "music", x: 600, y: 40, width: 100, height: 80, ...area }))];
    return parseOfficeMap(raw).music;
  };

  it("num mapa feito à mão, ela é opcional, pode haver mais de uma, e a inválida é ignorada", () => {
    expect(withMusic()).toEqual([]);
    expect(withMusic({}, { width: 0 }, { height: 0 }, { x: 1080 }, { x: 40 })).toEqual([
      { x: 600, y: 40, width: 100, height: 80 },
      { x: 40, y: 40, width: 100, height: 80 },
    ]);
  });

  it("entra quem pisa nela, e sai só quem se afasta: parado na borda, não liga e desliga", () => {
    const map = { music: [{ x: 100, y: 100, width: 50, height: 50 }] };
    expect(inMusic(map, { x: 100, y: 100 }, false)).toBe(true);
    expect(inMusic(map, { x: 99, y: 100 }, false)).toBe(false);
    expect(inMusic(map, { x: 100 - MUSIC_LEAVE_PX, y: 100 }, true)).toBe(true);
    expect(inMusic(map, { x: 99 - MUSIC_LEAVE_PX, y: 100 }, true)).toBe(false);
    expect(inMusic({ music: [] }, { x: 0, y: 0 }, true)).toBe(false);
  });

  it.each(files)("%s: uma área só, com um toca-discos e lugar para sentar, longe das mesas e da sala de reunião", (file) => {
    const map = parseOfficeMap(read(file));
    expect(map.music).toHaveLength(1);
    const area = map.music[0]!;
    const devices = map.props.filter(({ sprite }) => isMusicPiece(sprite));
    expect(devices.map(({ sprite }) => sprite)).toEqual([file.includes("corporate") ? "music-vinyl-white" : "music-vinyl-wood"]);
    expect(musicPieceOf(map)).toEqual(devices[0]);
    expect(map.seats.filter((seat) => inZone(area, seat)).length).toBeGreaterThanOrEqual(3);
    expect(inZone(area, map.spawn, MUSIC_LEAVE_PX)).toBe(false);
    // Nem quem está sentado à própria mesa, nem quem está em reunião, ouve a música, também com a folga de quem sai.
    const near = { x: area.x - MUSIC_LEAVE_PX, y: area.y - MUSIC_LEAVE_PX, width: area.width + 2 * MUSIC_LEAVE_PX, height: area.height + 2 * MUSIC_LEAVE_PX };
    const touches = (zone: typeof area) => zone.x < near.x + near.width && near.x < zone.x + zone.width && zone.y < near.y + near.height && near.y < zone.y + zone.height;
    expect(map.desks.filter(({ zone }) => touches(zone)).map(({ id }) => id)).toEqual([]);
    expect(map.seats.filter((seat) => inZone(near, seat) && map.rooms.some(({ zone }) => inZone(zone, seat)))).toEqual([]);
    expect(map.rooms.some(({ zone }) => zone.x < area.x + area.width && area.x < zone.x + zone.width && zone.y < area.y + area.height && area.y < zone.y + zone.height)).toBe(false);
  });

  it.each(files)("%s: dá para andar até o aparelho e parar ao lado dele, dentro da área", (file) => {
    const map = parseOfficeMap(read(file));
    const grid = new WalkGrid(map.widthPx, map.heightPx, [...map.walls, ...map.doors.flatMap(doorJambs), ...map.props.flatMap((prop) => solidRect(prop) ?? [])]);
    const spot = grid.nearestFree(musicPieceOf(map)!)!;
    expect(inZone(map.music[0]!, spot)).toBe(true);
    const cell = grid.cellOf(spot);
    expect(reachable(grid, map.spawn)[cell.cy * grid.cols + cell.cx]).toBe(1);
  });
});

describe("o aparelho de som (#125)", () => {
  it("quatro aparelhos em duas mesas, cada um com quatro quadros do mesmo tamanho; trocar um pelo outro não muda o que barra a passagem", () => {
    const item = DECOR_ITEMS.find(({ id }) => id === "music")!;
    const names = ["wood", "white"].flatMap((table) => ["vinyl", "radio", "tape", "speaker"].map((device) => `music-${device}-${table}`));
    expect(item.turns.map((variants) => variants.map(({ sprite }) => sprite))).toEqual([names]);
    const [first] = names.map((name) => propDef(name)!);
    for (const name of names) {
      expect(isMusicPiece(name)).toBe(true);
      expect(propDef(name)).toMatchObject({ solid: first!.solid, place: "floor", seats: [] });
      for (const frame of [1, 2, 3]) {
        const { w, h, solid } = propDef(`${name}-${frame}`)!;
        expect({ w, h, solid }, `${name}-${frame}`).toEqual({ w: propDef(name)!.w, h: propDef(name)!.h, solid: first!.solid });
        expect(itemOf(`${name}-${frame}`)).toBeNull();
      }
    }
    expect(isMusicPiece("coffee-table")).toBe(false);
  });

  it("só vale o que está numa área, e a decoração não mexe nela", () => {
    const map = parseOfficeMap(read("office.tmj"));
    expect(musicPieceOf({ music: map.music, props: [{ sprite: "music-radio-wood", x: 40, y: 200 }] })).toBeNull();
    expect(musicPieceOf({ music: [], props: map.props })).toBeNull();
    const { x, y } = musicPieceOf(map)!;
    const other = withDecor(map, [{ sprite: "music-radio-white", x, y }]);
    expect(other.music).toEqual(map.music);
    expect(musicPieceOf(other)).toEqual({ sprite: "music-radio-white", x, y });
  });
});

describe("a faixa de agora (#125)", () => {
  const tracks = [{ seconds: 100 }, { seconds: 50.5 }, { seconds: 30 }];

  it("anda dentro da faixa, vira para a próxima e, depois da última, volta à primeira", () => {
    expect(trackAt(tracks, { index: 0, at: 0 }, 0)).toEqual({ index: 0, at: 0 });
    expect(trackAt(tracks, { index: 0, at: 10 }, 60)).toEqual({ index: 0, at: 70 });
    expect(trackAt(tracks, { index: 0, at: 10 }, 90)).toEqual({ index: 1, at: 0 });
    expect(trackAt(tracks, { index: 1, at: 50 }, 1)).toEqual({ index: 2, at: 0.5 });
    expect(trackAt(tracks, { index: 2, at: 29 }, 11)).toEqual({ index: 0, at: 10 });
  });

  it("um escritório aberto há meses, ou um relógio que voltou, não a perdem", () => {
    expect(trackAt(tracks, { index: 1, at: 10 }, 180.5 * 1_000_000)).toMatchObject({ index: 1 });
    expect(trackAt(tracks, { index: 1, at: 10 }, 180.5 * 1_000_000).at).toBeCloseTo(10, 3);
    expect(trackAt(tracks, { index: 1, at: 10 }, -5)).toEqual({ index: 1, at: 10 });
  });
});
