import { readFileSync } from "node:fs";
import { parseOfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { DOOR_STEP_MS, doorImage, doorMiddle, doorViews, nextDoorStep } from "../src/game/doors";

const map = parseOfficeMap(JSON.parse(readFileSync(new URL("../../../assets/map/office.tmj", import.meta.url), "utf8")));
const NONE: ReadonlySet<string> = new Set();
const CLOSED: ReadonlySet<string> = new Set(["reuniao"]);
const OUTSIDE = { x: 535, y: 480 };
const OUTSIDE_NEAR = { x: 543, y: 480 };
const INSIDE = { x: 582, y: 480 };
const open = (people: { point: { x: number; y: number }; me: boolean }[], closed = NONE, may = false) =>
  doorViews(map, people, closed, () => may).filter((door) => door.open).map((door) => door.id);

describe("as portas (#121)", () => {
  it("encostam sem ninguém perto e abrem para qualquer um que chega", () => {
    expect(open([])).toEqual([]);
    expect(open([{ point: { x: 288, y: 304 }, me: true }])).toEqual([]);
    expect(open([{ point: OUTSIDE, me: true }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: OUTSIDE, me: false }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: { x: 768, y: 280 }, me: false }])).toEqual(["porta-lounge-reuniao"]);
    expect(open([{ point: { x: 768, y: 410 }, me: false }])).toEqual(["porta-lounge-reuniao"]);
  });

  it("com a sala fechada, só abrem para quem está dentro ou pode entrar", () => {
    expect(open([{ point: OUTSIDE, me: true }], CLOSED)).toEqual([]);
    expect(open([{ point: OUTSIDE, me: false }], CLOSED, true)).toEqual([]);
    expect(open([{ point: OUTSIDE_NEAR, me: false }], CLOSED)).toEqual([]);
    expect(open([{ point: OUTSIDE_NEAR, me: true }], CLOSED, true)).toEqual(["porta-reuniao"]);
    expect(open([{ point: { x: 600, y: 480 }, me: true }], CLOSED, true)).toEqual([]);
    expect(open([{ point: INSIDE, me: false }], CLOSED)).toEqual(["porta-reuniao"]);
  });

  it("só as portas da sala fechada ficam vermelhas; a do lounge continua abrindo", () => {
    expect(doorViews(map, [], CLOSED, () => false).map((door) => door.closed)).toEqual([false, true, true]);
    expect(open([{ point: { x: 535, y: 224 }, me: false }], CLOSED)).toEqual(["porta-lounge"]);
  });

  it("a de frente cobre quem passa atrás do batente; a de lado fica por baixo dele", () => {
    const [lounge, , front] = map.doors;
    expect(doorImage(front!, 0, false)).toEqual({ x: 736, y: 288, frame: 0, base: 384 });
    expect(doorImage(front!, 3, true)).toMatchObject({ frame: 11 });
    expect(doorImage(lounge!, 0, false)).toEqual({ x: 544, y: 192, frame: 4, base: 192 });
    expect(doorMiddle(lounge!)).toEqual({ x: 560, y: 224 });
  });

  it("gira aos poucos e para nas pontas; sem animação, troca na hora", () => {
    expect(nextDoorStep(0, true, DOOR_STEP_MS, true)).toBe(1);
    expect(nextDoorStep(2.5, true, DOOR_STEP_MS, true)).toBe(3);
    expect(nextDoorStep(0.5, false, DOOR_STEP_MS, true)).toBe(0);
    expect(nextDoorStep(0, true, 1, false)).toBe(3);
  });
});
