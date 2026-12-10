import { DESK_COLORS, DESK_PLANTS, LAPTOP_COLORS, parseDeskStyle } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { DEFAULT_DESK_STYLE, deskChoiceLabel, randomDeskStyle } from "../src/customize/desk-options";
import { deskSprites } from "../src/game/desk-style-view";
import { propDef } from "../src/game/props";
import { setLang, t } from "../src/i18n";

setLang("pt-BR");

describe("opções da aba Mesa (#63)", () => {
  it("rótulos das escolhas", () => {
    expect(deskChoiceLabel("plant", "none")).toBe("cz.desk.none");
    expect(t(deskChoiceLabel("desk", "wood"))).toBe("Madeira");
    expect(t(deskChoiceLabel("laptop", "light"))).toBe("Claro");
    expect(t(deskChoiceLabel("plant", "bromeliad"))).toBe("Bromélia");
  });

  it("toda combinação tem rótulo e os sprites dela existem no atlas", () => {
    for (const desk of DESK_COLORS)
      for (const laptop of LAPTOP_COLORS)
        for (const plant of DESK_PLANTS) {
          const sprites = deskSprites({ v: 1, desk, laptop, plant }, "desk-wood");
          expect(propDef(sprites.desk)).not.toBeNull();
          if (sprites.deco) expect(propDef(sprites.deco)).not.toBeNull();
          for (const [kind, value] of [["desk", desk], ["laptop", laptop], ["plant", plant]] as const) expect(t(deskChoiceLabel(kind, value))).not.toMatch(/^cz\./);
        }
  });

  it("o padrão é a mesa de madeira com notebook escuro e sem enfeite", () => {
    expect(DEFAULT_DESK_STYLE).toEqual({ v: 1, desk: "wood", laptop: "dark", plant: "none" });
  });
});

describe("Aleatório na aba Mesa (#63)", () => {
  it("sorteia um estilo válido de cada fileira", () => {
    expect(randomDeskStyle(() => 0)).toEqual({ v: 1, desk: DESK_COLORS[0], laptop: LAPTOP_COLORS[0], plant: DESK_PLANTS[0] });
    expect(randomDeskStyle(() => 0.999)).toEqual({ v: 1, desk: DESK_COLORS.at(-1), laptop: LAPTOP_COLORS.at(-1), plant: DESK_PLANTS.at(-1) });
    for (let i = 0; i < 20; i++) expect(parseDeskStyle(randomDeskStyle())).not.toBeNull();
  });
});
