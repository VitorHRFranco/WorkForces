import { describe, expect, it } from "vitest";
import { HOVER_BODY, hoverTarget, hoverTipFor } from "../src/office/hover-tip";

describe("dica do recado ao passar o mouse no personagem (#77)", () => {
  const person = { x: 100, y: 200, note: "almoçando" };
  it("a caixa cobre o desenho do corpo, dos pés até perto do nome", () => {
    expect(HOVER_BODY).toEqual({ width: 24, height: 46 });
    expect(hoverTipFor(person, { x: 100, y: 199 }, false)).toBe("almoçando");
    // Na cabeça e na borda do corpo.
    expect(hoverTipFor(person, { x: 100, y: 200 - 45 }, false)).toBe("almoçando");
    expect(hoverTipFor(person, { x: 100 + 11, y: 180 }, false)).toBe("almoçando");
  });
  it("fora da caixa, sem recado, sem mouse ou com bolha de chat ativa: nada", () => {
    expect(hoverTipFor(person, { x: 100, y: 200 - HOVER_BODY.height - 2 }, false)).toBeNull();
    expect(hoverTipFor(person, { x: 100 + HOVER_BODY.width, y: 195 }, false)).toBeNull();
    expect(hoverTipFor({ ...person, note: undefined }, { x: 100, y: 199 }, false)).toBeNull();
    expect(hoverTipFor(person, null, false)).toBeNull();
    expect(hoverTipFor(person, { x: 100, y: 199 }, true)).toBeNull();
  });
  it("quem está mais à frente sob o mouse tampa quem está atrás, mesmo sem recado", () => {
    const back = { id: 1, x: 100, y: 190, note: "atrás" };
    const front = { id: 2, x: 100, y: 200, note: undefined };
    expect(hoverTarget([back, front], { x: 100, y: 185 })?.id).toBe(2);
    expect(hoverTarget([back, front], { x: 100, y: 120 })).toBeNull();
    expect(hoverTarget([back, front], null)).toBeNull();
  });
});
