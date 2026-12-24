import { parseOfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { blockedZones, keepOut, shutRooms } from "../src/game/closed-desks";

const map = parseOfficeMap(JSON.parse(officeTmj));
const desks = new Map([
  ["mesa-1", { ownerId: 1, closed: true }],
  ["mesa-2", { ownerId: 2, closed: true }],
  ["mesa-3", { ownerId: 3, closed: false }],
  ["mesa-4", { ownerId: null, closed: false }],
]);
const zoneOf = (id: string) => map.desks.find((desk) => desk.id === id)!.zone;

describe("blockedZones (#109)", () => {
  it("só a fechada de outra pessoa, e não a que já me tem dentro", () => {
    expect(blockedZones(map, desks, 1, { x: 288, y: 304 })).toEqual([zoneOf("mesa-2")]);
    expect(blockedZones(map, desks, 3, { x: 288, y: 304 })).toEqual([zoneOf("mesa-1"), zoneOf("mesa-2")]);
    expect(blockedZones(map, desks, 3, { x: 72, y: 220 })).toEqual([zoneOf("mesa-2")]);
  });
});

describe("keepOut (#109)", () => {
  /** Tudo acima de y = 100 é proibido. */
  const refuses = (to: { x: number; y: number }) => to.y <= 100;
  const at = { x: 50, y: 103 };
  it("de frente para; na diagonal desliza; saindo ou ao lado, nada muda", () => {
    expect(keepOut(refuses, at, { x: 0, y: -100 }, 0.05)).toEqual({ x: 0, y: 0 });
    expect(keepOut(refuses, at, { x: 70, y: -70 }, 0.05)).toEqual({ x: 70, y: 0 });
    expect(keepOut(refuses, at, { x: 0, y: 100 }, 0.05)).toEqual({ x: 0, y: 100 });
    expect(keepOut(refuses, at, { x: 100, y: 0 }, 0.05)).toEqual({ x: 100, y: 0 });
  });
  it("confere a posição arredondada, que é a que o servidor recebe", () => {
    expect(keepOut(refuses, { x: 50, y: 101 }, { x: 0, y: -10 }, 0.06)).toEqual({ x: 0, y: 0 });
  });
});

describe("shutRooms (#122)", () => {
  const zone = map.rooms[0]!.zone;
  it("a sala fechada para mim é parede, a não ser que eu já esteja nela", () => {
    expect(shutRooms(map, () => true, { x: 288, y: 304 })).toEqual([zone]);
    expect(shutRooms(map, () => true, { x: 900, y: 260 })).toEqual([]);
    expect(shutRooms(map, () => false, { x: 288, y: 304 })).toEqual([]);
  });
});
