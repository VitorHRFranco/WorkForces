import { describe, expect, it } from "vitest";
import { DESK_COLORS, DESK_PLANTS, LAPTOP_COLORS, deskStyleKey, parseDeskStyle } from "../src/index.js";

describe("estilo da mesa (#63)", () => {
  const style = { v: 1, desk: "gray", laptop: "light", plant: "none" };

  it("parseDeskStyle devolve o estilo válido igual", () => {
    expect(parseDeskStyle(style)).toEqual(style);
  });

  it("parseDeskStyle dá null para cor desconhecida, outra versão ou lixo, sem lançar", () => {
    expect(parseDeskStyle({ ...style, desk: "pink" })).toBeNull();
    expect(parseDeskStyle({ ...style, v: 2 })).toBeNull();
    expect(parseDeskStyle("x")).toBeNull();
    expect(parseDeskStyle(null)).toBeNull();
    expect(parseDeskStyle(undefined)).toBeNull();
  });

  it("deskStyleKey dá o mesmo texto qualquer que seja a ordem das chaves", () => {
    const a = parseDeskStyle({ v: 1, desk: "wood", laptop: "dark", plant: "flowers" });
    const b = parseDeskStyle({ plant: "flowers", laptop: "dark", desk: "wood", v: 1 });
    expect(a && b && deskStyleKey(a)).toBe(b && deskStyleKey(b));
    expect(a && deskStyleKey(a)).not.toBe(deskStyleKey({ v: 1, desk: "wood", laptop: "light", plant: "flowers" }));
  });

  it("as escolhas, na ordem da aba", () => {
    expect(DESK_COLORS).toEqual(["wood", "white", "black", "gray"]);
    expect(LAPTOP_COLORS).toEqual(["dark", "light"]);
    expect(DESK_PLANTS).toEqual(["none", "bromeliad", "flowers"]);
  });
});
