import { describe, expect, it } from "vitest";
import { DESK_COLORS, DESK_PLANTS, DESK_TOYS, LAPTOP_COLORS, deskStyleKey, parseDeskStyle } from "../src/index.js";

describe("estilo da mesa (#63)", () => {
  const style = { v: 1, desk: "gray", laptop: "light", plant: "none", toy: "duck" };

  it("parseDeskStyle devolve o estilo válido igual", () => {
    expect(parseDeskStyle(style)).toEqual(style);
  });

  it("um estilo gravado antes dos enfeites continua valendo, sem nenhum (#156)", () => {
    expect(parseDeskStyle({ v: 1, desk: "gray", laptop: "light", plant: "flowers" })).toEqual({ v: 1, desk: "gray", laptop: "light", plant: "flowers", toy: "none" });
  });

  it("parseDeskStyle dá null para cor desconhecida, outra versão ou lixo, sem lançar", () => {
    expect(parseDeskStyle({ ...style, desk: "pink" })).toBeNull();
    expect(parseDeskStyle({ ...style, toy: "sword" })).toBeNull();
    expect(parseDeskStyle({ ...style, v: 2 })).toBeNull();
    expect(parseDeskStyle("x")).toBeNull();
    expect(parseDeskStyle(null)).toBeNull();
    expect(parseDeskStyle(undefined)).toBeNull();
  });

  it("deskStyleKey dá o mesmo texto qualquer que seja a ordem das chaves", () => {
    const a = parseDeskStyle({ v: 1, desk: "wood", laptop: "dark", plant: "flowers", toy: "mug" });
    const b = parseDeskStyle({ toy: "mug", plant: "flowers", laptop: "dark", desk: "wood", v: 1 });
    expect(a && b && deskStyleKey(a)).toBe(b && deskStyleKey(b));
    expect(a && deskStyleKey(a)).not.toBe(deskStyleKey({ v: 1, desk: "wood", laptop: "light", plant: "flowers", toy: "mug" }));
    expect(a && deskStyleKey(a)).not.toBe(deskStyleKey({ v: 1, desk: "wood", laptop: "dark", plant: "flowers", toy: "duck" }));
  });

  it("as escolhas, na ordem da aba", () => {
    expect(DESK_COLORS).toEqual(["wood", "white", "black", "gray"]);
    expect(LAPTOP_COLORS).toEqual(["dark", "light"]);
    expect(DESK_PLANTS).toEqual(["none", "bromeliad", "flowers", "cactus", "sunflower", "bonsai"]);
    expect(DESK_TOYS).toEqual(["none", "duck", "figure", "dinosaur", "robot", "kitten", "fishbowl", "rocket", "cube", "mug", "picture", "lamp", "books"]);
  });
});
