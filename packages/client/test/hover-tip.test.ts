import { describe, expect, it } from "vitest";
import { HOVER_BODY, hoverTarget } from "../src/office/hover-tip";

describe("quem está sob o mouse no mapa (#77)", () => {
  const person = { x: 100, y: 200 };
  it("a caixa cobre o desenho do corpo, dos pés até perto do nome", () => {
    expect(HOVER_BODY).toEqual({ width: 24, height: 46 });
    for (const pointer of [{ x: 100, y: 199 }, { x: 100, y: 200 - 45 }, { x: 100 + 11, y: 180 }]) expect(hoverTarget([person], pointer)).toBe(person);
    expect(hoverTarget([person], { x: 100, y: 200 - HOVER_BODY.height - 2 })).toBeNull();
    expect(hoverTarget([person], { x: 100 + HOVER_BODY.width, y: 195 })).toBeNull();
  });
  it("quem está mais à frente sob o mouse tampa quem está atrás", () => {
    const back = { id: 1, x: 100, y: 190 };
    const front = { id: 2, x: 100, y: 200 };
    expect(hoverTarget([back, front], { x: 100, y: 185 })?.id).toBe(2);
    expect(hoverTarget([back, front], { x: 100, y: 120 })).toBeNull();
    expect(hoverTarget([back, front], null)).toBeNull();
  });
});
