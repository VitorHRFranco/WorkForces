import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DECOR_CATEGORIES, DECOR_ITEMS, categoryKey, itemKey, itemOf, recolored, turned } from "../src/decor-catalog.js";
import { CATALOGS } from "../src/i18n/index.js";
import { parseOfficeMap } from "../src/map.js";
import { PROPS_ATLAS } from "../src/props-atlas.js";
import { propDef } from "../src/props.js";

const MAPS = new URL("../../../assets/map/", import.meta.url);
const maps = readdirSync(MAPS).filter((file) => file.endsWith(".tmj")).map((file) => parseOfficeMap(JSON.parse(readFileSync(new URL(file, MAPS), "utf8"))));
const sprites = DECOR_ITEMS.flatMap((item) => item.turns.flat().map(({ sprite }) => sprite));
/** As mesas, as cadeiras delas, a mesa e a TV da reunião: ficam com a planta. */
const FIXED = /^(desk-|chair-|board-table-|meeting-table$|tv$)/;

describe("o catálogo de decorar (#127)", () => {
  it("cada desenho existe no atlas, aparece uma vez só, e toda peça tem nome e aba", () => {
    expect(sprites.filter((sprite) => propDef(sprite) === null)).toEqual([]);
    expect(new Set(sprites).size).toBe(sprites.length);
    expect(new Set(DECOR_ITEMS.map(({ id }) => id)).size).toBe(DECOR_ITEMS.length);
    for (const item of DECOR_ITEMS) {
      expect(DECOR_CATEGORIES).toContain(item.category);
      expect(CATALOGS.en[itemKey(item.id)], item.id).toBeTruthy();
    }
    for (const category of DECOR_CATEGORIES) {
      expect(CATALOGS.en[categoryKey(category)]).toBeTruthy();
      expect(DECOR_ITEMS.some((item) => item.category === category)).toBe(true);
    }
  });

  it("todo desenho do atlas que não é da planta está nele, e com isso tudo o que vem nas plantas prontas", () => {
    const missing = Object.keys(PROPS_ATLAS).filter((sprite) => !FIXED.test(sprite) && itemOf(sprite) === null);
    expect(missing).toEqual([]);
    expect(maps.flatMap((map) => map.props).filter(({ sprite }) => !FIXED.test(sprite) && itemOf(sprite) === null)).toEqual([]);
    expect(sprites.filter((sprite) => FIXED.test(sprite))).toEqual([]);
  });

  it("as viradas e as cores de uma peça vão todas para o mesmo lugar", () => {
    for (const item of DECOR_ITEMS) expect(new Set(item.turns.flat().map(({ sprite }) => propDef(sprite)!.place)).size, item.id).toBe(1);
  });

  it("girar dá a volta e mantém a cor; a peça de um lado só não gira", () => {
    expect(turned("sofa-navy")).toBe("sofa-navy-right");
    expect(["sofa-navy-right", "sofa-navy-back", "sofa-navy-left"].map(turned)).toEqual(["sofa-navy-back", "sofa-navy-left", "sofa-navy"]);
    expect(turned("armchair-black-right")).toBe("armchair-navy"); // a poltrona preta de costas, com o nome de sempre
    expect(turned("cubicle-half")).toBe("cubicle-side"); // sem a mesma opção na outra virada: a primeira dela
    expect(turned("fridge")).toBeNull();
    expect(turned("desk-wood")).toBeNull();
  });

  it("trocar a cor mantém a virada", () => {
    expect(recolored("sofa-navy-left", "leather")).toBe("sofa-leather-left");
    expect(recolored("armchair-red-back", "green")).toBe("armchair-back");
    expect(recolored("sofa", "roxo")).toBeNull();
    expect(itemOf("sofa-leather-left")).toMatchObject({ item: { id: "sofa" }, turn: 3, color: "leather" });
    expect(itemOf("constructor")).toBeNull();
  });
});
