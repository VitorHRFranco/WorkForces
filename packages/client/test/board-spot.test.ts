import { readFileSync } from "node:fs";
import { parseOfficeMap, roomAt } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { boardAt, boardSpot } from "../src/game/board-spot";

const map = parseOfficeMap(JSON.parse(readFileSync(new URL("../../../assets/map/office.tmj", import.meta.url), "utf8")));

describe("quadro na parede (#119)", () => {
  it("o mapa do escritório tem um quadro, na sala de reunião, no lugar do desenho dele", () => {
    expect(map.boards).toEqual([{ id: "quadro-reuniao", room: "reuniao", zone: { x: 983, y: 40, width: 64, height: 42 } }]);
    const prop = map.props.find(({ sprite }) => sprite === "whiteboard")!;
    expect(boardAt(map, { x: prop.x, y: prop.y - 10 })).toBe(map.boards[0]);
  });

  it("só o ponto em cima do quadro conta", () => {
    expect(boardAt(map, { x: 940, y: 60 })).toBeNull();
    expect(boardAt(map, { x: 1015, y: 120 })).toBeNull();
    expect(boardAt(map, null)).toBeNull();
  });

  it("a pessoa para na frente do quadro, dentro da sala dele", () => {
    const spot = boardSpot(map.boards[0]!);
    expect(spot).toEqual({ x: 1015, y: 122 });
    expect(roomAt(map, spot)).toBe("reuniao");
  });
});
