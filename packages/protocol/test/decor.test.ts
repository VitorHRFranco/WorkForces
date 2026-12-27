import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DecorPieces, MAX_DECOR, checkDecor, decorContext, decorProblem, fitDecor, isLoose, loosePieces, pieceFoot, pieceImage, withDecor, type DecorPiece } from "../src/decor.js";
import { parseOfficeMap, type OfficeMap, type Seat } from "../src/map.js";
import { isMusicPiece, musicPieceOf } from "../src/music.js";

const MAPS = new URL("../../../assets/map/", import.meta.url);
const load = (file: string): OfficeMap => parseOfficeMap(JSON.parse(readFileSync(new URL(file, MAPS), "utf8")));
const maps = readdirSync(MAPS).filter((file) => file.endsWith(".tmj")).map((file) => [file, load(file)] as const);
const decorated = (name: string): DecorPiece[] => JSON.parse(readFileSync(new URL(`fixtures/decor-${name}.json`, import.meta.url), "utf8")) as DecorPiece[];
const byPlace = (seats: readonly Seat[]) => [...seats].sort((a, b) => a.x - b.x || a.y - b.y);

describe.each(maps)("a decoração de fábrica de %s (#127)", (_file, map) => {
  it("as mesas, a reunião, a TV, o quadro branco e a soleira ficam com a planta, e o resto se move", () => {
    const fixed = map.props.filter((prop) => !isLoose(map, prop)).map(({ sprite }) => sprite.replace(/-(back|front|wood|white|dark|light|black|gray)\b.*/, ""));
    expect([...new Set(fixed)].sort().filter((name) => !["board-table", "chair", "desk", "meeting-table", "threshold", "tv", "whiteboard"].includes(name))).toEqual([]);
    expect(map.props.filter((prop) => prop.sprite === "whiteboard" && !isLoose(map, prop))).toHaveLength(map.boards.length);
    expect(loosePieces(map).length).toBeGreaterThan(10);
  });

  it("trocar as peças pelas mesmas não muda nada: nem os móveis, nem os assentos", () => {
    const same = withDecor(map, loosePieces(map));
    expect(new Set(same.props)).toEqual(new Set(map.props));
    expect(same.props).toHaveLength(map.props.length);
    expect(byPlace(same.seats)).toEqual(byPlace(map.seats));
    expect(withDecor(map, null)).toBe(map);
  });

  it("todas as peças valem onde estão, uma a uma e juntas", () => {
    const ctx = decorContext(map);
    const pieces = loosePieces(map);
    const bad = pieces.flatMap((piece, i) => {
      const problem = decorProblem(ctx, piece, pieces.filter((_, j) => j !== i));
      return problem ? [`${piece.sprite} em ${piece.x},${piece.y}: ${problem}`] : [];
    });
    expect(bad).toEqual([]);
    expect(checkDecor(ctx, pieces)).toBeNull();
    expect(fitDecor(ctx, pieces)).toEqual({ pieces, dropped: [] });
  });

  it("vazio também vale: fica só o aparelho de som, e não sobra assento de sofá", () => {
    const empty = withDecor(map, []);
    expect(checkDecor(decorContext(map), [])).toBeNull();
    expect(empty.props.filter((prop) => isLoose(map, prop))).toEqual([musicPieceOf(map)]);
    const mine = (seat: Seat) => map.desks.some(({ zone }) => seat.x >= zone.x && seat.x <= zone.x + zone.width && seat.y >= zone.y && seat.y <= zone.y + zone.height);
    const meeting = (seat: Seat) => map.rooms.some(({ zone }) => seat.x >= zone.x && seat.x <= zone.x + zone.width && seat.y >= zone.y && seat.y <= zone.y + zone.height);
    expect(empty.seats.filter((seat) => !mine(seat) && !meeting(seat))).toEqual([]);
    expect(empty.seats.length).toBeGreaterThanOrEqual(map.desks.length);
  });
});

describe("os escritórios decorados da maquete valem inteiros", () => {
  it.each(["open-studio", "classic-corporate"])("%s", (name) => {
    const ctx = decorContext(load(`${name}.tmj`));
    const pieces = decorated(name);
    expect(pieces.length).toBeGreaterThan(40);
    expect(checkDecor(ctx, pieces)).toBeNull();
  });
});

/** Três sofás em volta da porta da sala de reunião da Aberta: cada um vale sozinho, e os três fecham a passagem. */
function closedDoor() {
  const map = load("open-corporate.tmj");
  const { x, y, width } = map.doors[0]!.zone;
  const around: DecorPiece[] = [
    { sprite: "sofa-navy-right", x: x - 27, y: y + 170 },
    { sprite: "sofa-navy-left", x: x + width + 26, y: y + 170 },
    { sprite: "sofa-navy", x: x + width / 2, y: y + 192 },
  ];
  return { ctx: decorContext(map), around };
}

describe("onde uma peça não pode ficar", () => {
  const map = load("classic-corporate.tmj");
  const ctx = decorContext(map);
  const at = (sprite: string, x: number, y: number, others: DecorPiece[] = []) => decorProblem(ctx, { sprite, x: Math.round(x), y: Math.round(y) }, others);
  const door = map.doors[0]!.zone;
  const desk = map.desks[0]!.zone;

  it("no chão livre, pode", () => {
    expect(at("sofa-blue", 440, 288)).toBeNull();
  });

  it("fora do escritório", () => {
    expect(at("bin", -40, 200)).toBe("outside");
    expect(at("bin", 440, map.heightPx + 40)).toBe("outside");
  });

  it("no giro das folhas de uma porta, que abertas passam do vão; ao lado delas, pode", () => {
    const ground = door.y + 96 + 8;
    const half = pieceFoot({ sprite: "bin", x: 0, y: 0 }).width / 2;
    for (const [free, taken] of [[door.x - 12 - half, door.x - 11 - half], [door.x + door.width + 12 + half, door.x + door.width + 11 + half]] as const) {
      expect(at("bin", taken, ground)).toBe("door");
      expect(at("bin", free, ground)).not.toBe("door");
      // Mais para dentro da sala, a folha já não chega.
      expect(at("bin", taken, ground + 28)).not.toBe("door");
    }
    // Na parede, a folha aberta cobriria o quadro.
    const frame = pieceImage({ sprite: "clock", x: 0, y: 0 }).width / 2;
    expect(at("clock", Math.ceil(door.x - 12 - frame) + 1, door.y + 80)).toBe("door");
    expect(at("clock", Math.floor(door.x - 12 - frame), door.y + 80)).toBeNull();
  });

  it("uma peça funda encosta na parede, mas não entra nela", () => {
    const floor = 96; // onde acaba a parede de cima
    for (const [sprite, x] of [["sofa-navy-right", 688], ["pingpong-side", 688], ["reception-white-left", 688]] as const) {
      const depth = pieceFoot({ sprite, x: 0, y: 0 }).height;
      expect(at(sprite, x, floor + 20), sprite).toBe("wall");
      expect(at(sprite, x, floor + depth - 9), sprite).toBe("wall");
      expect(at(sprite, x, floor + depth - 8), sprite).toBeNull();
    }
  });

  it("um móvel em cima da parede, e um quadro fora dela", () => {
    expect(at("tree-white", 440, 20)).toBe("wall");
    expect(at("tree-white", 440, 90)).toBe("wall");
    expect(at("kanban", 440, 288)).toBe("notWall");
    expect(at("rug-plain-navy", 440, 120)).toBe("wall");
  });

  it("na área de uma mesa; o tapete pode", () => {
    const middle = [desk.x + desk.width / 2, desk.y + desk.height - 8] as const;
    expect(at("bin", ...middle)).toBe("desk");
    expect(at("rug-plain-navy", ...middle)).toBeNull();
  });

  it("no vão de uma porta, e logo antes e depois dela", () => {
    expect(at("bin", door.x + door.width / 2, door.y + 60)).toBe("door");
    expect(at("office-chair-front", door.x + door.width / 2, door.y + 104)).toBe("door");
  });

  it("onde as pessoas aparecem ao entrar", () => {
    expect(at("tree-white", map.spawn.x, map.spawn.y)).toBe("entrance");
  });

  it("em cima de outra peça, e um quadro por cima de outro ou da TV; embaixo de tudo, o tapete", () => {
    const sofa = { sprite: "sofa-blue", x: 440, y: 288 };
    expect(at("tree-white", 440, 288, [sofa])).toBe("occupied");
    expect(at("rug-plain-navy", 440, 304, [sofa])).toBeNull();
    const clock = loosePieces(map).find(({ sprite }) => sprite === "clock")!;
    expect(at("poster-a", clock.x, 80)).toBeNull();
    expect(at("poster-a", clock.x, 80, [clock])).toBe("occupied");
    const tv = map.props.find(({ sprite }) => sprite === "tv")!;
    expect(at("poster-a", tv.x, tv.y)).toBe("occupied");
    const board = map.boards[0]!.zone;
    expect(at("poster-a", board.x + board.width / 2, board.y + board.height)).toBe("occupied");
  });

  it("três peças que sozinhas valem fecham a porta da sala: a última não pode, e a lista inteira é recusada", () => {
    const { ctx, around } = closedDoor();
    for (const piece of around) expect(decorProblem(ctx, piece, []), piece.sprite).toBeNull();
    expect(decorProblem(ctx, around[2]!, around.slice(0, 2))).toBe("path");
    expect(checkDecor(ctx, around)).toEqual({ index: 2, problem: "path" });
  });
});

describe("o aparelho de som fica sempre no lugar dele (#125)", () => {
  const map = load("classic-corporate.tmj");
  const ctx = decorContext(map);
  const { x, y } = musicPieceOf(map)!;
  const radio = { sprite: "music-radio-wood", x, y };
  const bin = { sprite: "bin", x: 440, y: 288 };
  const devices = (pieces: DecorPiece[]) => withDecor(map, pieces).props.filter(({ sprite }) => isMusicPiece(sprite));

  it("qualquer aparelho vale ali, e uma lista sem nenhum mostra o da planta", () => {
    for (const table of ["wood", "white"]) for (const device of ["vinyl", "radio", "tape", "speaker"]) expect(checkDecor(ctx, [{ sprite: `music-${device}-${table}`, x, y }, bin])).toBeNull();
    expect(devices([bin, radio])).toEqual([radio]);
    expect(checkDecor(ctx, [bin])).toBeNull();
    expect(devices([bin])).toEqual([musicPieceOf(map)]);
  });

  it("fora do lugar, ou dois, não valem; nem outra peça em cima dele, esteja ou não na lista", () => {
    expect(checkDecor(ctx, [{ ...radio, x: x + 8 }])).toEqual({ index: 0, problem: "stays" });
    expect(checkDecor(ctx, [radio, { ...radio, sprite: "music-tape-wood" }])).toEqual({ index: 1, problem: "occupied" });
    expect(checkDecor(ctx, [{ sprite: "coffee-table", x, y }])).toEqual({ index: 0, problem: "occupied" });
    expect(decorProblem(ctx, { sprite: "coffee-table", x, y }, [radio])).toBe("occupied");
    expect(decorProblem(ctx, radio, [bin])).toBeNull();
  });

  it("uma decoração guardada antes dele, com outra mesa ali, perde só essa mesa; o aparelho escolhido fica, na mesma ordem", () => {
    const table = { sprite: "coffee-table", x, y };
    expect(fitDecor(ctx, [table, bin])).toEqual({ pieces: [bin], dropped: [table] });
    expect(fitDecor(ctx, [bin, table, radio])).toEqual({ pieces: [bin, radio], dropped: [table] });
    const lost = { ...radio, x: x + 8 };
    expect(fitDecor(ctx, [lost, bin])).toEqual({ pieces: [bin], dropped: [lost] });
  });
});

describe("a lista que chega de fora", () => {
  const map = load("classic-corporate.tmj");
  const ctx = decorContext(map);
  const bin = (x: number) => ({ sprite: "bin", x, y: 288 });

  it("só peças do catálogo, em pixels inteiros, e até o limite", () => {
    expect(DecorPieces.safeParse([bin(440)]).success).toBe(true);
    for (const piece of [{ ...bin(440), sprite: "nao-existe" }, { ...bin(440), sprite: "desk-wood" }, { ...bin(440), sprite: "constructor" }, bin(440.5), { sprite: "bin", x: 440 }, bin(Number.NaN), "bin", null]) {
      expect(DecorPieces.safeParse([piece]).success, JSON.stringify(piece)).toBe(false);
    }
    expect(DecorPieces.safeParse(Array.from({ length: MAX_DECOR }, () => bin(440))).success).toBe(true);
    expect(DecorPieces.safeParse(Array.from({ length: MAX_DECOR + 1 }, () => bin(440))).success).toBe(false);
    expect(DecorPieces.parse([{ ...bin(440), extra: 1 }])).toEqual([bin(440)]);
  });

  it("ao abrir, só sai o que não cabe mais; o resto fica, na mesma ordem", () => {
    const good = [bin(440), { sprite: "tree-white", x: 480, y: 288 }];
    const onSpawn = { sprite: "sofa", ...map.spawn };
    expect(fitDecor(ctx, [good[0]!, onSpawn, good[1]!])).toEqual({ pieces: good, dropped: [onSpawn] });
  });

  it("se for o caminho, saem as últimas peças até ele abrir", () => {
    const { ctx: open, around } = closedDoor();
    const rug = { sprite: "rug-plain-navy", x: 440, y: 304 };
    expect(fitDecor(open, [...around, rug])).toEqual({ pieces: [around[0], around[1], rug], dropped: [around[2]] });
  });
});
