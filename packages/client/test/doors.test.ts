import { readFileSync } from "node:fs";
import { parseOfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { DOOR_STEP_MS, doorLeaves, doorViews, nextDoorStep } from "../src/game/doors";

const map = parseOfficeMap(JSON.parse(readFileSync(new URL("../../../assets/map/office.tmj", import.meta.url), "utf8")));
const NONE: ReadonlySet<string> = new Set();
const CLOSED: ReadonlySet<string> = new Set(["reuniao"]);
const OUTSIDE = { x: 535, y: 480 };
const INSIDE = { x: 590, y: 480 };
const open = (people: { point: { x: number; y: number }; me: boolean }[], closed = NONE, may = false) =>
  doorViews(map, people, closed, () => may).filter((door) => door.open).map((door) => door.id);

describe("as portas (#121)", () => {
  it("encostam sem ninguém perto e abrem para qualquer um que chega", () => {
    expect(open([])).toEqual([]);
    expect(open([{ point: { x: 288, y: 304 }, me: true }])).toEqual([]);
    expect(open([{ point: OUTSIDE, me: true }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: OUTSIDE, me: false }])).toEqual(["porta-reuniao"]);
    expect(open([{ point: { x: 768, y: 280 }, me: false }])).toEqual(["porta-lounge-reuniao"]);
  });

  it("com a sala fechada, só abrem para quem está dentro ou pode entrar", () => {
    expect(open([{ point: OUTSIDE, me: true }], CLOSED)).toEqual([]);
    expect(open([{ point: OUTSIDE, me: false }], CLOSED, true)).toEqual([]);
    expect(open([{ point: OUTSIDE, me: true }], CLOSED, true)).toEqual(["porta-reuniao"]);
    expect(open([{ point: INSIDE, me: false }], CLOSED)).toEqual(["porta-reuniao"]);
  });

  it("só as portas da sala fechada ficam vermelhas; a do lounge continua abrindo", () => {
    expect(doorViews(map, [], CLOSED, () => false).map((door) => door.closed)).toEqual([false, true, true]);
    expect(open([{ point: { x: 535, y: 224 }, me: false }], CLOSED)).toEqual(["porta-lounge"]);
  });

  it("de lado é uma folha, que aberta sai da passagem; de frente são duas, espelhadas nas pontas do vão", () => {
    const [lounge, , front] = map.doors;
    const [shut] = doorLeaves(lounge!, 0);
    expect(shut).toMatchObject({ x: 528, y: 176, frame: 3, base: 256 });
    const [wide] = doorLeaves(lounge!, 3);
    expect(wide!.frame).toBe(0);
    expect(wide!.base).toBeLessThanOrEqual(200);
    expect(doorLeaves(front!, 0)).toEqual([
      { x: 704, y: 256, frame: 0, flip: false, base: 320 },
      { x: 768, y: 256, frame: 0, flip: true, base: 320 },
    ]);
  });

  it("gira aos poucos e para nas pontas; sem animação, troca na hora", () => {
    expect(nextDoorStep(0, true, DOOR_STEP_MS, true)).toBe(1);
    expect(nextDoorStep(2.5, true, DOOR_STEP_MS, true)).toBe(3);
    expect(nextDoorStep(0.5, false, DOOR_STEP_MS, true)).toBe(0);
    expect(nextDoorStep(0, true, 1, false)).toBe(3);
  });
});
