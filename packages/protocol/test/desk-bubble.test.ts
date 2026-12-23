import { describe, expect, it } from "vitest";
import { bubbleAt, deskRefuses, hearingGain, zoneDistance } from "../src/desk-bubble.js";
import type { DeskSpot, MapRoom, Point } from "../src/map.js";
import { voiceGain } from "../src/voice.js";

const desk = (id: string, x: number): DeskSpot => ({ id, zone: { x, y: 144, width: 120, height: 88 }, slots: [] });
const rooms: MapRoom[] = [{ id: "reuniao", name: "Sala", zone: { x: 576, y: 320, width: 224, height: 256 } }];
/** mesa-1 e mesa-2 têm dono (1 e 2); a mesa-3 é livre. */
const map = { rooms, desks: [desk("mesa-1", 36), desk("mesa-2", 156), desk("mesa-3", 276)] };
const states = (closed: string[] = []) =>
  new Map([
    ["mesa-1", { ownerId: 1, closed: closed.includes("mesa-1") }],
    ["mesa-2", { ownerId: 2, closed: closed.includes("mesa-2") }],
    ["mesa-3", { ownerId: null, closed: closed.includes("mesa-3") }],
  ]);

const IN_1: Point = { x: 72, y: 198 };
const IN_2: Point = { x: 192, y: 198 };
const IN_3: Point = { x: 312, y: 198 };
const below = (px: number): Point => ({ x: 96, y: 232 + px });
const both = (desks: ReturnType<typeof states>, a: Point, b: Point) => [hearingGain(map, desks, a, b), hearingGain(map, desks, b, a)];

describe("bubbleAt e zoneDistance (#109)", () => {
  it("só a mesa com dono é bolha", () => {
    expect(bubbleAt(map, states(), IN_1)?.id).toBe("mesa-1");
    expect(bubbleAt(map, states(), IN_3)).toBeNull();
    expect(bubbleAt(map, states(), below(1))).toBeNull();
  });
  it("a distância é 0 dentro e a da borda fora, também na diagonal", () => {
    const { zone } = map.desks[0]!;
    expect(zoneDistance(zone, IN_1)).toBe(0);
    expect(zoneDistance(zone, below(24))).toBe(24);
    expect(zoneDistance(zone, { x: 33, y: 140 })).toBe(5);
  });
});

describe("a divisa entre duas mesas encostadas (#109)", () => {
  // x = 156 é o fim da mesa-1 e o começo da mesa-2: cada ponto é de uma mesa só.
  const edge = { x: 156, y: 220 };
  it.each([
    ["aberta", ["mesa-2"]],
    ["fechada", ["mesa-1", "mesa-2"]],
  ])("com a vizinha %s, quem está na linha da mesa fechada só ouve e é ouvido dentro dela", (_, closed) => {
    const desks = states(closed);
    expect(bubbleAt(map, desks, edge)?.id).toBe("mesa-2");
    expect(both(desks, edge, { x: 160, y: 260 })).toEqual([0, 0]);
    expect(both(desks, edge, { x: 120, y: 220 })).toEqual([0, 0]);
    expect(both(desks, edge, { x: 200, y: 220 })).toEqual([1, 1]);
    expect(deskRefuses(map, desks, 3, { x: 157, y: 220 }, edge)).toBe(false);
    expect(deskRefuses(map, desks, 3, { x: 155, y: 220 }, edge)).toBe(true);
    expect(deskRefuses(map, desks, 2, { x: 157, y: 220 }, edge)).toBe(false);
  });
  it("com a vizinha livre também", () => {
    const desks = new Map([...states(["mesa-2"]), ["mesa-1", { ownerId: null, closed: false }]] as const);
    expect(both(desks, edge, { x: 160, y: 260 })).toEqual([0, 0]);
    expect(both(desks, edge, { x: 200, y: 220 })).toEqual([1, 1]);
  });
});

describe("hearingGain (#109)", () => {
  it("a sala isola como sempre", () => {
    expect(both(states(), { x: 600, y: 330 }, { x: 600, y: 310 })).toEqual([0, 0]);
    expect(both(states(), { x: 600, y: 330 }, { x: 790, y: 570 })).toEqual([1, 1]);
  });
  it("na mesma mesa todos se ouvem inteiros, aberta ou fechada", () => {
    const corner = { x: 150, y: 230 };
    expect(both(states(), IN_1, corner)).toEqual([1, 1]);
    expect(both(states(["mesa-1"]), IN_1, corner)).toEqual([1, 1]);
  });
  it("sentados em mesas vizinhas, não se ouvem", () => {
    expect(both(states(), IN_1, IN_2)).toEqual([0, 0]);
  });
  it("da mesa aberta para fora, a voz some em 48 px, nos dois sentidos", () => {
    expect(both(states(), IN_1, below(24))).toEqual([0.5, 0.5]);
    expect(both(states(), IN_1, below(48))).toEqual([0, 0]);
  });
  it("da mesa fechada nada sai nem entra, nem a 1 px da borda", () => {
    expect(both(states(["mesa-1"]), { x: 96, y: 231 }, below(1))).toEqual([0, 0]);
    expect(both(states(["mesa-2"]), { x: 150, y: 198 }, { x: 158, y: 198 })).toEqual([0, 0]);
  });
  it("mesa livre é chão comum: vale só a distância", () => {
    const corridor = { x: 312, y: 330 };
    expect(hearingGain(map, states(["mesa-3"]), IN_3, corridor)).toBe(voiceGain(132));
  });
});

describe("deskRefuses (#109)", () => {
  const closed = states(["mesa-1", "mesa-3"]);
  it("fechada, ninguém de fora entra, nem quem acabou de chegar", () => {
    expect(deskRefuses(map, closed, 2, below(1), IN_1)).toBe(true);
    expect(deskRefuses(map, closed, 2, IN_2, IN_1)).toBe(true);
    expect(deskRefuses(map, closed, 2, null, IN_1)).toBe(true);
  });
  it("quem está dentro anda e sai; o dono sempre entra", () => {
    expect(deskRefuses(map, closed, 2, IN_1, { x: 100, y: 220 })).toBe(false);
    expect(deskRefuses(map, closed, 2, IN_1, below(1))).toBe(false);
    expect(deskRefuses(map, closed, 1, below(1), IN_1)).toBe(false);
  });
  it("aberta ou sem dono, entra qualquer um", () => {
    expect(deskRefuses(map, states(), 2, below(1), IN_1)).toBe(false);
    expect(deskRefuses(map, closed, 2, below(1), IN_3)).toBe(false);
  });
});
