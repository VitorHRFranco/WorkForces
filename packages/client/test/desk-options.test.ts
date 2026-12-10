import { DESK_COLORS, DESK_PLANTS, LAPTOP_COLORS } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { DEFAULT_DESK_STYLE, deskChoiceLabel } from "../src/customize/desk-options";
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
