import { describe, expect, it } from "vitest";
import { HOVER_BODY_HEIGHT, hoverTipFor } from "../src/office/hover-tip";
import { FOOTPRINT } from "../src/game/people";

describe("dica do recado ao passar o mouse no personagem (#77)", () => {
  const person = { x: 100, y: 200, note: "almoçando" };
  it("mostra o recado com o mouse na caixa do corpo (pés + 32 px)", () => {
    expect(HOVER_BODY_HEIGHT).toBe(FOOTPRINT.height + 32);
    expect(hoverTipFor(person, { x: 100, y: 199 }, false)).toBe("almoçando");
    expect(hoverTipFor(person, { x: 100 - FOOTPRINT.width / 2, y: 200 - HOVER_BODY_HEIGHT + 1 }, false)).toBe("almoçando");
  });
  it("fora da caixa, sem recado, sem mouse ou com bolha de chat ativa: nada", () => {
    expect(hoverTipFor(person, { x: 100, y: 200 - HOVER_BODY_HEIGHT - 2 }, false)).toBeNull();
    expect(hoverTipFor(person, { x: 100 + FOOTPRINT.width, y: 195 }, false)).toBeNull();
    expect(hoverTipFor({ ...person, note: undefined }, { x: 100, y: 199 }, false)).toBeNull();
    expect(hoverTipFor(person, null, false)).toBeNull();
    expect(hoverTipFor(person, { x: 100, y: 199 }, true)).toBeNull();
  });
});
