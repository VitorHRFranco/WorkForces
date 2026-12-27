import { CATALOG_VERSION, type Appearance } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import type { Rgba } from "../src/game/compose";
import { ThumbCache, alphaBox, cropRgba, regionBox, squareCrop, thumbVariant } from "../src/customize/thumbs";

const look: Appearance = {
  v: CATALOG_VERSION,
  body: "feminine",
  skin: "Peach",
  eyes: "Blue",
  hair: { style: "medium-07", color: "Chestnut" },
  brows: "brows-01",
  beard: null,
  top: { style: "shirt-07", color: "Navy" },
  cardigan: null,
  suspenders: null,
  legs: { style: "pants-03", color: "Charcoal" },
  feet: { style: "shoes", color: "Leather" },
  glasses: null,
  bowtie: null,
  hat: null,
};

const blank = (width: number, height: number): Rgba => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

describe("miniaturas das peças", () => {
  it("alphaBox acha a caixa dos pixels opacos; toda transparente dá null", () => {
    const image = blank(4, 4);
    image.data[(2 * 4 + 1) * 4 + 3] = 255;
    expect(alphaBox(image)).toEqual({ x0: 1, y0: 2, x1: 2, y1: 3 });
    expect(alphaBox(blank(4, 4))).toBeNull();
  });

  it("squareCrop centra um quadrado com margem e lado mínimo", () => {
    expect(squareCrop({ x0: 20, y0: 10, x1: 30, y1: 16 }, 26)).toEqual({ x0: 12, y0: 0, x1: 38, y1: 26 });
    const wide = squareCrop({ x0: 0, y0: 0, x1: 40, y1: 10 }, 18);
    expect(wide.x1 - wide.x0).toBe(44);
    expect(wide.y1 - wide.y0).toBe(44);
  });

  it("peça sem nenhum pixel no quadro: sem região (a opção mostra só o nome)", () => {
    expect(regionBox("hair", [])).toBeNull();
    expect(regionBox("top", [{ slot: "top", image: blank(64, 64) }])).toBeNull();
  });

  it("cropRgba preenche com transparente o que sai do quadro", () => {
    const image = blank(4, 4);
    image.data.fill(255);
    const out = cropRgba(image, { x0: -1, y0: -1, x1: 2, y1: 2 });
    expect([out.width, out.height]).toEqual([3, 3]);
    expect(out.data[3]).toBe(0); // (−1, −1) fora
    expect(out.data[(1 * 3 + 1) * 4 + 3]).toBe(255); // (0, 0) dentro
  });

  it("thumbVariant: sobrancelha e barba com o cabelo raspado; os opcionais com a cor atual ou Charcoal", () => {
    const brows = thumbVariant(look, "brows", "brows-02");
    expect(brows.hair.style).toBe("short-01");
    expect(brows.brows).toBe("brows-02");
    expect(thumbVariant(look, "cardigan", "com").cardigan).toBe("Charcoal");
    expect(thumbVariant({ ...look, cardigan: "Coral" }, "cardigan", "com").cardigan).toBe("Coral");
    expect(thumbVariant(look, "cardigan", null).cardigan).toBeNull();
    expect(thumbVariant(look, "glasses", "glasses-02").glasses).toEqual({ style: "glasses-02", color: "Steel" });
  });

  it("o chapéu e as peças festivas aparecem na miniatura como vão ficar (#129)", () => {
    expect(thumbVariant(look, "hat", "witch-hat").hat).toEqual({ style: "witch-hat", color: "Purple" });
    expect(thumbVariant({ ...look, hat: { style: "cap", color: "Red" } }, "hat", null).hat).toBeNull();
    expect(thumbVariant(look, "top", "santa-coat").top).toEqual({ style: "santa-coat", color: "#980a16" });
    expect(thumbVariant(look, "top", "shirt-16").top).toEqual({ style: "shirt-16", color: "Navy" });
  });

  it("a miniatura da sobrancelha e da barba tira o chapéu, que cobriria o rosto", () => {
    const hatted: Appearance = { ...look, body: "masculine", hat: { style: "cap", color: "Red" } };
    expect(thumbVariant(hatted, "brows", "brows-02").hat).toBeNull();
    expect(thumbVariant(hatted, "beard", "facial-06").hat).toBeNull();
    expect(thumbVariant(hatted, "hair", "long-01").hat).toBeNull();
    expect(thumbVariant(hatted, "top", "shirt-04").hat).toEqual(hatted.hat);
  });

  it("ThumbCache esquece a mais antiga ao passar do limite", () => {
    const cache = new ThumbCache<string>(2);
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBe("3");
  });
});
