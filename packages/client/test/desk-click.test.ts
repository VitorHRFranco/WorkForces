import type { DeskInfo, OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { freeDeskClicked, highlightedDesk, ownDeskClicked } from "../src/game/desk-click";

const map: OfficeMap = {
  tileSize: 16,
  cols: 20,
  rows: 10,
  widthPx: 320,
  heightPx: 160,
  backgroundColor: null,
  walls: [],
  spawn: { x: 8, y: 8 },
  tilesetImage: "tiles.png",
  seats: [],
  props: [],
  rooms: [], doors: [], doorStyle: "wood", boards: [],
  music: [],
  desks: [
    { id: "mesa-1", zone: { x: 0, y: 0, width: 96, height: 64 }, slots: [] },
    { id: "mesa-2", zone: { x: 112, y: 0, width: 96, height: 64 }, slots: [] },
  ],
};

describe("clicar na própria mesa", () => {
  it("o centro da zona da própria mesa abre Meus agentes", () => {
    expect(ownDeskClicked(map, { x: 48, y: 32 }, "mesa-1")).toBe(true);
  });

  it("a mesa de outra pessoa não abre nada", () => {
    expect(ownDeskClicked(map, { x: 48, y: 32 }, "mesa-2")).toBe(false);
  });

  it("perto da mesa, mas fora da zona, não abre nada", () => {
    expect(ownDeskClicked(map, { x: 96 + 1, y: 32 }, "mesa-1")).toBe(false);
    expect(ownDeskClicked(map, { x: 48, y: 64 + 1 }, "mesa-1")).toBe(false);
  });

  it("quem está sem mesa (escritório lotado) nunca abre", () => {
    expect(ownDeskClicked(map, { x: 48, y: 32 }, null)).toBe(false);
    expect(ownDeskClicked(map, { x: 160, y: 32 }, null)).toBe(false);
  });
});

describe("freeDeskClicked (#63)", () => {
  const desks = new Map<string, DeskInfo>([
    ["mesa-1", { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false }],
    ["mesa-2", { id: "mesa-2", ownerId: null, ownerName: null, closed: false }],
  ]);

  it("dentro da zona de uma mesa sem dono: o id dela", () => {
    expect(freeDeskClicked(map, desks, { x: 150, y: 30 })).toBe("mesa-2");
  });

  it("mesa com dono, ou fora de qualquer mesa: null", () => {
    expect(freeDeskClicked(map, desks, { x: 40, y: 30 })).toBeNull();
    expect(freeDeskClicked(map, desks, { x: 300, y: 150 })).toBeNull();
  });
});

describe("highlightedDesk (#68)", () => {
  const desks = new Map<string, DeskInfo>([
    ["mesa-1", { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false }],
    ["mesa-2", { id: "mesa-2", ownerId: null, ownerName: null, closed: false }],
  ]);

  it("a zona da mesa livre sob o ponto", () => {
    expect(highlightedDesk(map, desks, { x: 150, y: 30 }, true)).toEqual({ x: 112, y: 0, width: 96, height: 64 });
  });

  it("mesa com dono, fora de mesa, ou desligado: null", () => {
    expect(highlightedDesk(map, desks, { x: 40, y: 30 }, true)).toBeNull();
    expect(highlightedDesk(map, desks, { x: 300, y: 150 }, true)).toBeNull();
    expect(highlightedDesk(map, desks, { x: 150, y: 30 }, false)).toBeNull();
  });
});
