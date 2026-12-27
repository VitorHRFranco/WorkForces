import { DESK_COLORS, DESK_PLANTS, DESK_TOYS, LAPTOP_COLORS, parseDeskStyle, propDef } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { DEFAULT_DESK_STYLE, deskChoiceLabel, randomDeskStyle } from "../src/customize/desk-options";
import { deskSprites } from "../src/game/desk-style-view";
import { setLang, t } from "../src/i18n";

setLang("pt-BR");

describe("opções da aba Mesa (#63)", () => {
  it("rótulos das escolhas", () => {
    expect(t(deskChoiceLabel("plant", "none"))).toBe("Nenhuma");
    expect(t(deskChoiceLabel("toy", "none"))).toBe("Nenhum");
    expect(t(deskChoiceLabel("desk", "wood"))).toBe("Madeira");
    expect(t(deskChoiceLabel("laptop", "light"))).toBe("Claro");
    expect(t(deskChoiceLabel("plant", "bromeliad"))).toBe("Bromélia");
    expect(t(deskChoiceLabel("toy", "duck"))).toBe("Patinho de borracha");
  });

  it("toda combinação tem rótulo e os sprites dela existem no atlas", () => {
    for (const desk of DESK_COLORS)
      for (const laptop of LAPTOP_COLORS)
        for (const plant of DESK_PLANTS)
          for (const toy of DESK_TOYS) {
            const sprites = deskSprites({ v: 1, desk, laptop, plant, toy }, "desk-wood");
            expect(sprites.things).toHaveLength(Number(plant !== "none") + Number(toy !== "none"));
            for (const sprite of [sprites.desk, ...sprites.things.map((thing) => thing.sprite)]) expect(propDef(sprite), sprite).not.toBeNull();
            for (const [kind, value] of [["desk", desk], ["laptop", laptop], ["plant", plant], ["toy", toy]] as const) expect(t(deskChoiceLabel(kind, value))).not.toMatch(/^cz\./);
          }
  });

  it("o padrão é a mesa de madeira com notebook escuro, sem planta nem enfeite", () => {
    expect(DEFAULT_DESK_STYLE).toEqual({ v: 1, desk: "wood", laptop: "dark", plant: "none", toy: "none" });
  });
});

describe("Aleatório na aba Mesa (#63)", () => {
  it("sorteia um estilo válido de cada fileira", () => {
    expect(randomDeskStyle(() => 0)).toEqual({ v: 1, desk: DESK_COLORS[0], laptop: LAPTOP_COLORS[0], plant: DESK_PLANTS[0], toy: DESK_TOYS[0] });
    expect(randomDeskStyle(() => 0.999)).toEqual({ v: 1, desk: DESK_COLORS.at(-1), laptop: LAPTOP_COLORS.at(-1), plant: DESK_PLANTS.at(-1), toy: DESK_TOYS.at(-1) });
    for (let i = 0; i < 20; i++) expect(parseDeskStyle(randomDeskStyle())).not.toBeNull();
  });
});
