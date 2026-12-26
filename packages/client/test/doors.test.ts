import { readFileSync } from "node:fs";
import { DOOR_STYLES, parseOfficeMap } from "@workforces/protocol";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { DOOR_CAP_MS, DOOR_FRAME, DOOR_STEP_MS, doorCapFrame, doorImage, doorSignAt, doorViews, nextCapAlpha, nextDoorStep, knockDoorAt, knockSpots } from "../src/game/doors";

const map = parseOfficeMap(JSON.parse(readFileSync(new URL("../../../assets/map/office.tmj", import.meta.url), "utf8")));
const NONE: ReadonlySet<string> = new Set();
const CLOSED: ReadonlySet<string> = new Set(["reuniao"]);
const HALL = { x: 288, y: 284 };
/** No corredor, na frente da porta da reunião; já na soleira dela; e chegando à soleira por dentro. */
const OUTSIDE = { x: 992, y: 392 };
const ENTERING = { x: 992, y: 388 };
const INSIDE = { x: 992, y: 348 };
/** Na soleira da porta do lounge, vindo de dentro. */
const LOUNGE = { x: 736, y: 348 };
type Person = { point: { x: number; y: number }; me: boolean };
const views = (people: Person[], closed = NONE, may = false) => doorViews(map, people, closed, () => may);
const open = (people: Person[], closed = NONE, may = false) => views(people, closed, may).filter((door) => door.open).map((door) => door.id);
const way = (id: string, ...points: { x: number; y: number }[]) => views(points.map((point) => ({ point, me: false }))).find((door) => door.id === id)!.way;

describe("as portas (#121)", () => {
  it("encostam sem ninguém perto e abrem para qualquer um que chega", () => {
    expect(open([])).toEqual([]);
    expect(open([{ point: HALL, me: true }])).toEqual([]);
    // Só no vão: nem do corredor, nem do lounge ou da sala encostado na parede.
    expect(open([OUTSIDE, { x: 736, y: 392 }, { x: 736, y: 330 }, { x: 992, y: 330 }].map((point) => ({ point, me: true })))).toEqual([]);
    expect(open([{ point: ENTERING, me: true }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: ENTERING, me: false }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: INSIDE, me: false }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: LOUNGE, me: false }])).toEqual(["porta-lounge"]);
  });

  it("abrem para longe de quem chega: para baixo com quem vem de cima, para cima com quem vem de baixo", () => {
    expect(way("porta-reuniao", ENTERING)).toBe("up");
    expect(way("porta-reuniao", INSIDE)).toBe("down");
    expect(way("porta-lounge", LOUNGE)).toBe("down");
    expect(way("porta-lounge", { x: 736, y: 389 })).toBe("up");
    // Com gente dos dois lados, vale quem está mais perto.
    expect(way("porta-reuniao", { x: 992, y: 385 }, INSIDE)).toBe("up");
    expect(way("porta-reuniao", ENTERING, { x: 992, y: 351 })).toBe("down");
  });

  it("com a sala fechada, só abrem para quem está dentro ou pode entrar", () => {
    expect(open([{ point: OUTSIDE, me: true }], CLOSED)).toEqual([]);
    expect(open([{ point: OUTSIDE, me: true }], CLOSED, true)).toEqual([]);
    expect(open([{ point: ENTERING, me: true }, { point: ENTERING, me: false }], CLOSED)).toEqual([]);
    expect(open([{ point: ENTERING, me: true }], CLOSED, true)).toEqual(["porta-reuniao"]);
    expect(open([{ point: INSIDE, me: false }], CLOSED)).toEqual(["porta-reuniao"]);
  });

  it("só a porta da sala fechada fica vermelha; a do lounge continua abrindo", () => {
    expect(doorViews(map, [], CLOSED, () => false).map((door) => door.closed)).toEqual([false, true]);
    expect(open([{ point: LOUNGE, me: false }], CLOSED)).toEqual(["porta-lounge"]);
  });

  it("cobre quem passa atrás do batente, com o quadro do lado e da cor certos", () => {
    const [lounge] = map.doors;
    expect(doorImage(lounge!, "wood", 0, "up", false)).toEqual({ x: 672, y: 288, frame: 0, base: 384 });
    expect(doorImage(lounge!, "wood", 3, "down", false)).toMatchObject({ frame: 7 });
    expect(doorImage(lounge!, "wood", 3, "up", true)).toMatchObject({ frame: 11 });
    expect(doorSignAt(lounge!)).toEqual({ x: 736, y: 350 });
  });

  it("cada tipo de porta tem os seus quadros no doors.png, sem repetir os de outro (#126)", () => {
    const { width, height } = PNG.sync.read(readFileSync(new URL("../public/sprites/doors.png", import.meta.url)));
    const frames = DOOR_STYLES.flatMap((style) => [doorCapFrame(style), ...[false, true].flatMap((closed) => (["up", "down"] as const).flatMap((side) => [0, 1, 2, 3].map((step) => doorImage(map.doors[0]!, style, step, side, closed).frame)))]);
    expect(new Set(frames).size).toBe(frames.length);
    expect(Math.max(...frames)).toBeLessThan((width / DOOR_FRAME.width) * (height / DOOR_FRAME.height));
    expect([doorCapFrame("wood"), doorImage(map.doors[0]!, "glass-dark", 3, "down", true).frame]).toEqual([16, 63]);
  });

  it("gira aos poucos e para nas pontas; sem animação, troca na hora", () => {
    expect(nextDoorStep(0, true, DOOR_STEP_MS, true)).toBe(1);
    expect(nextDoorStep(2.5, true, DOOR_STEP_MS, true)).toBe(3);
    expect(nextDoorStep(0.5, false, DOOR_STEP_MS, true)).toBe(0);
    expect(nextDoorStep(0, true, 1, false)).toBe(3);
  });
});

describe("o topo da parede por cima do vão", () => {
  const covers = (point: { x: number; y: number }) => doorViews(map, [{ point, me: false }], NONE, () => true).filter((door) => door.covers).map((door) => door.id);
  it("fica translúcido só com alguém embaixo dele, venha de onde vier", () => {
    for (const y of [289, 304, 330, 352, 366]) expect(covers({ x: 992, y }), `y ${y}`).toEqual(["porta-reuniao"]);
    expect(covers({ x: 736, y: 330 })).toEqual(["porta-lounge"]);
    // Encostado na parede por dentro, já fora do topo dela, ou no corredor.
    for (const point of [{ x: 992, y: 288 }, { x: 900, y: 288 }, { x: 992, y: 370 }, OUTSIDE]) expect(covers(point)).toEqual([]);
  });
  it("muda aos poucos e para nas pontas; sem animação, troca na hora", () => {
    expect(nextCapAlpha(1, true, DOOR_CAP_MS / 2, true)).toBeCloseTo(0.675);
    expect(nextCapAlpha(0.5, true, DOOR_CAP_MS, true)).toBe(0.35);
    expect(nextCapAlpha(0.35, false, DOOR_CAP_MS * 2, true)).toBe(1);
    expect(nextCapAlpha(1, true, 1, false)).toBe(0.35);
  });
});

describe("bater na porta (#123)", () => {
  const door = map.doors.find((one) => one.room === "reuniao")!;
  it("o clique só pega a porta de uma sala fechada para você", () => {
    const at = { x: door.zone.x + 30, y: door.zone.y + 70 };
    expect(knockDoorAt(map, () => true, at)?.id).toBe("porta-reuniao");
    expect(knockDoorAt(map, () => false, at)).toBeNull();
    expect(knockDoorAt(map, () => true, { x: at.x, y: at.y + 60 })).toBeNull();
    expect(knockDoorAt(map, () => true, LOUNGE)).toBeNull();
  });
  it("para bater, para-se no corredor, na frente dela", () => {
    expect(knockSpots(map, { ...door, room: "reuniao" })).toEqual([{ x: 992, y: 396 }]);
  });
});
