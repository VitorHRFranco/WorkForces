import { DECOR_ITEMS, SIT_RADIUS, WalkGrid, feetBlocked, propDef, propOrigin, solidRect } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { standSpot } from "../src/game/seating";
import { MAPS } from "./fixtures/maps";

describe.each(MAPS.map((office) => [office.file, office] as const))("móveis de %s", (_file, { map, solids, furniture }) => {
  it("todo móvel tem imagem no atlas", () => {
    expect(map.props.length).toBeGreaterThan(0);
    expect(map.props.filter((prop) => propDef(prop.sprite) === null).map((prop) => prop.sprite)).toEqual([]);
  });

  it("ninguém entra no mapa preso num móvel nem numa parede", () => {
    expect(feetBlocked(map.spawn, solids)).toBe(false);
  });

  it("de todo assento dá para levantar sem ficar preso, perto o bastante para sentar de novo", () => {
    const rects = furniture.map(({ rect }) => rect);
    for (const seat of map.seats) {
      const spot = standSpot(seat, rects);
      expect(feetBlocked(spot, solids), `assento ${seat.x},${seat.y}`).toBe(false);
      expect(Math.hypot(spot.x - seat.x, spot.y - seat.y)).toBeLessThanOrEqual(SIT_RADIUS);
    }
  });
});

describe("os assentos das peças de decorar (#127)", () => {
  const seated = DECOR_ITEMS.flatMap((item) => item.turns.flat()).filter(({ sprite }) => propDef(sprite)!.seats.length > 0);

  it.each(seated.map(({ sprite }) => sprite))("%s: dá para andar até sentar e levantar sem ficar preso", (sprite) => {
    const prop = { sprite, x: 200, y: 200 };
    const solid = solidRect(prop);
    const solids = solid ? [solid] : [];
    const grid = new WalkGrid(400, 400, solids);
    for (const [x, y] of propDef(sprite)!.seats) {
      const seat = { x: prop.x + x, y: prop.y + y };
      const spot = grid.nearestFree(seat)!;
      expect(Math.hypot(spot.x - seat.x, spot.y - seat.y)).toBeLessThanOrEqual(SIT_RADIUS);
      expect(feetBlocked(standSpot(seat, solids), solids)).toBe(false);
    }
  });
});

describe("móveis", () => {
  it("encostar na borda de um móvel não prende; entrar nele, sim", () => {
    const desk = { x: 0, y: 0, width: 40, height: 20 };
    expect(feetBlocked({ x: 20, y: 28 }, [desk])).toBe(false); // pés de 20 a 28: encostam na base
    expect(feetBlocked({ x: 20, y: 27 }, [desk])).toBe(true);
    expect(feetBlocked({ x: 48, y: 10 }, [desk])).toBe(false); // à direita, encostando
  });

  it("o bloqueio fica na base do móvel; cadeiras e quadros não bloqueiam; nome desconhecido não desenha nada", () => {
    expect(solidRect({ sprite: "desk-wood", x: 72, y: 179 })).toEqual({ x: 43, y: 158, width: 58, height: 21 });
    expect(solidRect({ sprite: "chair-back", x: 72, y: 200 })).toBeNull();
    expect(solidRect({ sprite: "painting-a", x: 133, y: 77 })).toBeNull();
    expect(propDef("nao-existe")).toBeNull();
    expect(propDef("constructor")).toBeNull();
    expect(solidRect({ sprite: "nao-existe", x: 0, y: 0 })).toBeNull();
    expect(propOrigin(propDef("painting-a")!)).toEqual({ x: 29, y: 43 });
  });
});
