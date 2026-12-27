import { DESK_PLANTS, DESK_TOYS, parseOfficeMap, propDef, type DeskStyle, type OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { layoutDesks } from "../src/game/desk-layout";
import { CHOOSE_TOP_PX, chooseView, deskPropOf, deskSprites, desksFrame } from "../src/game/desk-style-view";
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

  it("sem estilo fica o sprite do mapa; com estilo, a mesa, a planta e o enfeite escolhidos", () => {
    expect(deskSprites(null, "desk-wood")).toEqual({ desk: "desk-wood", things: [] });
    const both = deskSprites({ v: 1, desk: "gray", laptop: "light", plant: "flowers", toy: "duck" }, "desk-wood");
    expect(both.desk).toBe("desk-gray-light");
    expect(both.things.map((thing) => thing.sprite)).toEqual(["pot-flowers", "toy-duck"]);
    expect(deskSprites({ v: 1, desk: "black", laptop: "dark", plant: "none", toy: "lamp" }, "desk-white").things.map((thing) => thing.sprite)).toEqual(["toy-lamp"]);
    expect(deskSprites({ v: 1, desk: "black", laptop: "dark", plant: "none", toy: "none" }, "desk-white")).toEqual({ desk: "desk-black-dark", things: [] });
  });
});

describe("em cima da mesa (#156)", () => {
  const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const choices = [
    ...DESK_PLANTS.filter((plant) => plant !== "none").map((plant) => ({ plant, toy: "none" as const })),
    ...DESK_TOYS.filter((toy) => toy !== "none").map((toy) => ({ plant: "none" as const, toy })),
  ];

  it.each(MAPS.map((office) => [office.file, office.map] as const))("em toda mesa de %s, a planta fica à esquerda do notebook e o enfeite à direita, longe dos robôs e do nome", (_file, map) => {
    expect(choices).toHaveLength(17);
    for (const desk of map.desks) {
      const prop = deskPropOf(map, desk.id)!;
      for (const choice of choices) {
        const style = { v: 1 as const, desk: "wood" as const, laptop: "dark" as const, ...choice };
        const [thing] = deskSprites(style, "desk-wood").things;
        const { plate } = layoutDesks(map, new Map([[desk.id, { id: desk.id, ownerId: 1, ownerName: "ana", closed: false, style }]]), []).find((view) => view.deskId === desk.id)!;
        const { sprite, offset } = thing!;
        const { w, h } = propDef(sprite)!;
        // O tampo, visto de cima, vai de 35 a 21 px acima da base da mesa; a frente dela, com as gavetas, fica abaixo.
        expect(offset.y, sprite).toBeGreaterThan(-35);
        expect(offset.y, sprite).toBeLessThanOrEqual(-21);
        const x0 = prop.x + offset.x - Math.floor(w / 2);
        const box = { x0, x1: x0 + w, y0: prop.y + offset.y - h, y1: prop.y + offset.y };
        // O notebook vai de -10 a 9; a mesa, de -29 a 29.
        const [from, to] = choice.toy === "none" ? [-29, -10] : [9, 29];
        expect(box.x0, sprite).toBeGreaterThanOrEqual(prop.x + from!);
        expect(box.x1, sprite).toBeLessThanOrEqual(prop.x + to!);
        if (choice.toy !== "none") expect(box.y0, sprite).toBeGreaterThanOrEqual(plate.y); // a plaquinha é a base do nome
        for (const slot of desk.slots) expect(overlaps(box, { x0: slot.x - 12, x1: slot.x + 12, y0: slot.y - 28, y1: slot.y }), sprite).toBe(false);
      }
    }
  });
});

describe("o nome acima do enfeite (#156)", () => {
  const plateWith = (toy: DeskStyle["toy"], plant: DeskStyle["plant"] = "none") =>
    layoutDesks(map, new Map([["mesa-1", { id: "mesa-1", ownerId: 1, ownerName: "ana", closed: false, style: { v: 1, desk: "wood", laptop: "dark", plant, toy } }]]), [])[0]!.plate;

  it("sobe só na mesa com um enfeite alto, até o alto dele", () => {
    const usual = layoutDesks(map, new Map(), [])[0]!.plate;
    expect(plateWith("none", "bromeliad")).toEqual(usual); // a planta fica do outro lado do notebook
    expect(plateWith("duck")).toEqual(usual);
    expect(plateWith("lamp")).toEqual(usual);
    expect(plateWith("figure")).toEqual({ x: usual.x, y: deskPropOf(map, "mesa-1")!.y - 22 - propDef("toy-figure")!.h });
    expect(plateWith("figure").y).toBeLessThan(usual.y);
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
