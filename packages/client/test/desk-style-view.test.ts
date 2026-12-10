import { parseOfficeMap, type OfficeMap } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import officeTmj from "../../../assets/map/office.tmj?raw";
import { decoBase, deskPropOf, deskSprites, desksFrame } from "../src/game/desk-style-view";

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

  it("sem estilo fica o sprite do mapa; com estilo, a mesa e o enfeite escolhidos", () => {
    expect(deskSprites(null, "desk-wood")).toEqual({ desk: "desk-wood", deco: null });
    expect(deskSprites({ v: 1, desk: "gray", laptop: "light", plant: "flowers" }, "desk-wood")).toEqual({ desk: "desk-gray-light", deco: "deco-flowers" });
    expect(deskSprites({ v: 1, desk: "black", laptop: "dark", plant: "none" }, "desk-white")).toEqual({ desk: "desk-black-dark", deco: null });
  });
});

describe("onde fica o enfeite (#63)", () => {
  const overlaps = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  it("em toda mesa do mapa padrão, o enfeite fica na zona e não fica embaixo de nenhum robô", () => {
    for (const desk of map.desks) {
      const prop = deskPropOf(map, desk.id)!;
      const base = decoBase(prop);
      for (const [w, h] of [[30, 32], [28, 24]]) {
        const deco = { x0: base.x - w / 2, x1: base.x + w / 2, y0: base.y - h, y1: base.y };
        expect(deco.x0).toBeGreaterThanOrEqual(desk.zone.x);
        expect(deco.x1).toBeLessThanOrEqual(desk.zone.x + desk.zone.width);
        for (const slot of desk.slots) expect(overlaps(deco, { x0: slot.x - 12, x1: slot.x + 12, y0: slot.y - 28, y1: slot.y })).toBe(false);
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

  it("a folga de cima pode ser maior (o aviso da página fica ali), sem passar do topo do mapa", () => {
    const frame = desksFrame(map, 16, 56);
    const top = Math.min(...map.desks.map((desk) => desk.zone.y));
    expect(frame.y).toBe(Math.max(0, top - 56));
    expect(frame.height + frame.y).toBe(desksFrame(map, 16).y + desksFrame(map, 16).height);
  });

  it("mapa sem mesas: o mapa inteiro", () => {
    expect(desksFrame({ ...map, desks: [] }, 16)).toEqual({ x: 0, y: 0, width: map.widthPx, height: map.heightPx });
  });
});
