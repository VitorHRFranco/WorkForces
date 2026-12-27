import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DECOR_CATEGORIES, DECOR_ITEMS, categoryKey, itemKey, itemOf, recolored, turned } from "../src/decor-catalog.js";
import { CATALOGS } from "../src/i18n/index.js";
import { parseOfficeMap } from "../src/map.js";
import { PROPS_ATLAS } from "../src/props-atlas.js";
import { propDef, solidRect } from "../src/props.js";
import { SIT_RADIUS, feetBlocked, feetBox, seatDistance } from "../src/walk.js";

const MAPS = new URL("../../../assets/map/", import.meta.url);
const maps = readdirSync(MAPS).filter((file) => file.endsWith(".tmj")).map((file) => parseOfficeMap(JSON.parse(readFileSync(new URL(file, MAPS), "utf8"))));
const sprites = DECOR_ITEMS.flatMap((item) => item.turns.flat().map(({ sprite }) => sprite));
/** As mesas, o que vai em cima e as cadeiras delas, a mesa e a TV da reunião (com as imagens dela) e a soleira do lounge ficam com a planta; os outros são quadros da animação do aparelho de som. */
const FIXED = /^(desk-|pot-|toy-|chair-|board-table-|meeting-table$|tv(-[1-7])?$|threshold$|music-.*-[123]$)/;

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

  it("as Flores vêm num vaso inteiro, que bloqueia a passagem como os outros (#156)", () => {
    for (const { sprite } of DECOR_ITEMS.find((item) => item.id === "flowers")!.turns.flat()) {
      expect(propDef(sprite)!.h, sprite).toBeGreaterThan(40);
      expect(propDef(sprite)!.solid, sprite).toEqual(propDef("plant-fern")!.solid);
    }
  });

  it("as viradas e as cores de uma peça vão todas para o mesmo lugar", () => {
    for (const item of DECOR_ITEMS) expect(new Set(item.turns.flat().map(({ sprite }) => propDef(sprite)!.place)).size, item.id).toBe(1);
  });

  it("girar dá a volta e mantém a cor; a peça de um lado só não gira", () => {
    expect(turned("sofa-navy")).toBe("sofa-navy-right");
    expect(["sofa-navy-right", "sofa-navy-back", "sofa-navy-left"].map(turned)).toEqual(["sofa-navy-back", "sofa-navy-left", "sofa-navy"]);
    expect(turned("armchair-black-right")).toBe("armchair-navy"); // a poltrona preta de costas, com o nome de sempre
    expect(turned("cubicle-half")).toBe("cubicle-side"); // sem a mesma opção na outra virada: a primeira dela
    expect(turned("box")).toBeNull();
    expect(turned("desk-wood")).toBeNull();
  });

  it("só não gira o que é igual por todos os lados e o que fica na parede", () => {
    const still = DECOR_ITEMS.filter((item) => item.turns.length === 1 && item.category !== "wall").map(({ id }) => id);
    expect(still).toEqual(["tree", "fern", "flowers", "ottoman", "beanbag", "stool", "round-table", "high-table", "music", "lamp", "box", "bin"]);
    expect(DECOR_ITEMS.filter((item) => item.category === "wall" && item.turns.length > 1)).toEqual([]);
  });

  it("quem gira a peça continua na opção que escolheu, e quatro vezes trazem de volta a mesma", () => {
    for (const item of DECOR_ITEMS.filter(({ id }) => id !== "cubicle")) {
      for (const { sprite, color } of item.turns[0]!) {
        const around = [sprite];
        for (let i = 0; i < 4; i++) around.push(turned(around.at(-1)!) ?? sprite);
        expect(around[4], sprite).toBe(sprite);
        expect(new Set(around.map((name) => itemOf(name)!.color)), sprite).toEqual(new Set([color]));
      }
    }
    // A geladeira e o bebedouro das plantas prontas estão de lado: o nome deles, já gravado, é o do lado direito.
    expect(["fridge-front", "fridge", "fridge-back", "fridge-left"].map(turned)).toEqual(["fridge", "fridge-back", "fridge-left", "fridge-front"]);
    expect(turned("water-cooler")).toBe("water-cooler-back");
    expect(turned("locker-color-back")).toBe("locker-color-left");
  });

  it("de lado, a peça comprida ocupa o chão ao comprido", () => {
    const foot = (sprite: string) => propDef(sprite)!.solid!.slice(2);
    for (const [front, side] of [["bookcase", "bookcase-right"], ["reception-white", "reception-white-left"], ["kitchen-dark", "kitchen-dark-right"], ["pingpong", "pingpong-side"], ["coffee-table", "coffee-table-side"]]) {
      const [width, depth] = foot(front!);
      const [sideWidth, sideDepth] = foot(side!);
      expect(width!, front).toBeGreaterThan(depth!);
      expect(sideDepth!, side).toBeGreaterThan(sideWidth!);
    }
    for (const rug of ["rug-vine-blue", "rug-diamond-blue"]) {
      const [flat, turnedRug] = [propDef(rug)!, propDef(turned(rug)!)!];
      expect([turnedRug.w, turnedRug.h]).toEqual([flat.h, flat.w]);
    }
  });

  it("trocar a cor mantém a virada", () => {
    expect(recolored("sofa-navy-left", "leather")).toBe("sofa-leather-left");
    expect(recolored("armchair-red-back", "green")).toBe("armchair-back");
    expect(recolored("sofa", "roxo")).toBeNull();
    expect(itemOf("sofa-leather-left")).toMatchObject({ item: { id: "sofa" }, turn: 3, color: "leather" });
    expect(itemOf("constructor")).toBeNull();
  });

  it("sofá e poltrona de lado param a pessoa na borda, e dali ela senta, em qualquer altura entre os dois lugares", () => {
    const sides = Object.entries(PROPS_ATLAS).filter(([sprite]) => /^(sofa|armchair)-.*-(left|right)$/.test(sprite));
    expect(sides.length).toBeGreaterThan(0);
    const half = feetBox({ x: 0, y: 0 }).width / 2;
    for (const [sprite, { w, seats }] of sides) {
      const solid = solidRect({ sprite, x: 0, y: 0 })!;
      expect(solid.width, sprite).toBeGreaterThanOrEqual(w - 1);
      const edge = sprite.endsWith("-left") ? solid.x - half : solid.x + solid.width + half;
      const [first, last] = [seats[0]![1], seats.at(-1)![1]];
      for (let y = first; y <= last; y++) {
        const at = { x: edge, y };
        expect(feetBlocked(at, [solid])).toBe(false);
        expect(Math.min(...seats.map(([sx, sy, dir]) => seatDistance({ x: sx, y: sy, dir }, at))), `${sprite} ${y}`).toBeLessThanOrEqual(SIT_RADIUS);
      }
    }
  });
});
