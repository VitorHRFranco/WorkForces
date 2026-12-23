import { parseOfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { shownAreas } from "../src/game/desk-area";

const map = parseOfficeMap(JSON.parse(officeTmj));
const desks = new Map([
  ["mesa-1", { ownerId: 1, closed: true }],
  ["mesa-2", { ownerId: 2, closed: false }],
  ["mesa-3", { ownerId: null, closed: false }],
]);
const ids = (x: number, y: number) => shownAreas(map, desks, { x, y }).map(({ deskId, closed }) => [deskId, closed]);

describe("shownAreas (#109)", () => {
  it("aparece dentro e até 48 px da borda, com a porta de cada mesa", () => {
    expect(ids(50, 198)).toEqual([["mesa-1", true]]);
    expect(ids(50, 232 + 48)).toEqual([["mesa-1", true]]);
    expect(ids(50, 232 + 49)).toEqual([]);
    expect(ids(156, 240)).toEqual([["mesa-1", true], ["mesa-2", false]]);
  });
  it("mesa livre não tem área", () => {
    expect(ids(350, 198)).toEqual([]);
  });
});
