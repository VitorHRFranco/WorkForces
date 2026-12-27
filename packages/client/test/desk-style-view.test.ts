import { DESK_PLANTS, parseOfficeMap, propDef, type OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { CHOOSE_TOP_PX, chooseView, decoBase, deskPropOf, deskSprites, desksFrame } from "../src/game/desk-style-view";
import { MAPS } from "./fixtures/maps";

const map = parseOfficeMap(JSON.parse(officeTmj));

describe("mesa com o estilo do dono (#63)", () => {
  it("acha o móvel desk-* dentro da zona de cada mesa do mapa padrão", () => {
    for (const desk of map.desks) expect(deskPropOf(map, desk.id)?.sprite.startsWith("desk-")).toBe(true);
    expect(deskPropOf(map, "mesa-99")).toBeNull();
  });

  it("mesa sem móvel desk-* na zona (mapa feito à mão): null, e nada quebra", () => {
    const bare: OfficeMap = { ...map, props: map.props.filter((prop) => !prop.sprite.startsWith("desk-")) };
    expect(deskPropOf(bare, "mesa-1")).toBeNull();
  });

  it("sem estilo fica o sprite do mapa; com estilo, a mesa e o vasinho escolhidos", () => {
    expect(deskSprites(null, "desk-wood")).toEqual({ desk: "desk-wood", deco: null });
    expect(deskSprites({ v: 1, desk: "gray", laptop: "light", plant: "flowers" }, "desk-wood")).toEqual({ desk: "desk-gray-light", deco: "pot-flowers" });
    expect(deskSprites({ v: 1, desk: "black", laptop: "dark", plant: "none" }, "desk-white")).toEqual({ desk: "desk-black-dark", deco: null });
  });
});

describe("onde fica o vasinho (#156)", () => {
  const plants = DESK_PLANTS.filter((plant) => plant !== "none").map((plant) => propDef(deskSprites({ v: 1, desk: "wood", laptop: "dark", plant }, "desk-wood").deco!)!);
  const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  it.each(MAPS.map((office) => [office.file, office.map] as const))("em toda mesa de %s, ele fica em cima dela, ao lado do notebook e longe dos robôs", (_file, map) => {
    expect(plants).toHaveLength(2);
    for (const desk of map.desks) {
      const prop = deskPropOf(map, desk.id)!;
      const base = decoBase(prop);
      // O tampo, visto de cima, vai de 35 a 21 px acima da base da mesa; a frente dela, com as gavetas, fica abaixo.
      expect(base.y).toBeGreaterThan(prop.y - 35);
      expect(base.y).toBeLessThanOrEqual(prop.y - 21);
      for (const { w, h } of plants) {
        const x0 = base.x - Math.floor(w / 2);
        const pot = { x0, x1: x0 + w, y0: base.y - h, y1: base.y };
        expect(pot.x0).toBeGreaterThanOrEqual(prop.x - 29);
        expect(pot.x1).toBeLessThanOrEqual(prop.x - 10); // onde o notebook começa
        for (const slot of desk.slots) expect(overlaps(pot, { x0: slot.x - 12, x1: slot.x + 12, y0: slot.y - 28, y1: slot.y })).toBe(false);
      }
    }
  });
});

describe("o enquadramento da escolha de mesa (#68)", () => {
  it("cobre todas as mesas do mapa padrão, com a margem, e não sai do mapa", () => {
    const frame = desksFrame(map, 16);
    for (const desk of map.desks) {
      expect(desk.zone.x).toBeGreaterThanOrEqual(frame.x + 16);
      expect(desk.zone.y).toBeGreaterThanOrEqual(frame.y + 16);
      expect(desk.zone.x + desk.zone.width).toBeLessThanOrEqual(frame.x + frame.width - 16);
      expect(desk.zone.y + desk.zone.height).toBeLessThanOrEqual(frame.y + frame.height - 16);
    }
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.y).toBeGreaterThanOrEqual(0);
    expect(frame.x + frame.width).toBeLessThanOrEqual(map.widthPx);
    expect(frame.y + frame.height).toBeLessThanOrEqual(map.heightPx);
    // Menor que o mapa: a sala de reunião e a de estar ficam de fora.
    expect(frame.width).toBeLessThan(map.widthPx * 0.75);
  });

  it.each(MAPS.map((office) => [office.file, office.map] as const))("em %s, toda mesa aparece inteira abaixo do aviso, em qualquer janela (#126)", (_file, map) => {
    for (const screen of [{ width: 1024, height: 640 }, { width: 1240, height: 800 }, { width: 1920, height: 1080 }]) {
      const { zoom, center } = chooseView(map, screen);
      const shown = (x: number, y: number) => ({ x: (x - center.x) * zoom + screen.width / 2, y: (y - center.y) * zoom + screen.height / 2 });
      for (const { id, zone } of map.desks) {
        const from = shown(zone.x, zone.y);
        const to = shown(zone.x + zone.width, zone.y + zone.height);
        const where = `${id} em ${screen.width}×${screen.height}`;
        expect(from.x, where).toBeGreaterThanOrEqual(0);
        expect(from.y, where).toBeGreaterThanOrEqual(CHOOSE_TOP_PX);
        expect(to.x, where).toBeLessThanOrEqual(screen.width);
        expect(to.y, where).toBeLessThanOrEqual(screen.height);
      }
    }
  });

  it("mapa sem mesas: o mapa inteiro", () => {
    expect(desksFrame({ ...map, desks: [] }, 16)).toEqual({ x: 0, y: 0, width: map.widthPx, height: map.heightPx });
  });
});
