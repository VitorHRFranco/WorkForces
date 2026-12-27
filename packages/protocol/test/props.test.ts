import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseOfficeMap } from "../src/map.js";
import { PROPS_ATLAS } from "../src/props-atlas.js";
import { propDef } from "../src/props.js";

const MAPS = new URL("../../../assets/map/", import.meta.url);
const maps = readdirSync(MAPS).filter((file) => file.endsWith(".tmj")).map((file) => [file, parseOfficeMap(JSON.parse(readFileSync(new URL(file, MAPS), "utf8")))] as const);

describe("os móveis do atlas (#127)", () => {
  it("cada um diz onde vai: no chão, na parede ou por baixo de tudo", () => {
    expect(propDef("sofa")).toMatchObject({ place: "floor" });
    expect(propDef("kanban")).toMatchObject({ place: "wall", solid: null });
    expect(propDef("rug-plain-navy")).toMatchObject({ place: "rug", solid: null });
    // O que vai na parede ou por baixo dos móveis não barra ninguém.
    expect(Object.entries(PROPS_ATLAS).filter(([, def]) => def.place !== "floor" && def.solid).map(([name]) => name)).toEqual([]);
  });

  it.each(maps)("em %s, os sofás e as poltronas dizem os mesmos assentos que o mapa já tem", (_file, map) => {
    const seats = map.props.flatMap((prop) => (propDef(prop.sprite)?.seats ?? []).map(([x, y, dir]) => ({ x: prop.x + x, y: prop.y + y, dir })));
    for (const seat of seats) expect(map.seats).toContainEqual(seat);
  });
});
