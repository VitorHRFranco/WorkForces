import { describe, expect, it } from "vitest";
import { Appearance, CATALOG_VERSION, EYE_COLORS, HATS, LEGACY, SKIRTS, appearanceKey, parseAppearance } from "../src/index.js";

const base = LEGACY[0];
const valid = (value: unknown) => Appearance.safeParse(value).success;

describe("Appearance", () => {
  it("as 12 aparências de hoje valem", () => {
    expect(LEGACY).toHaveLength(12);
    for (const appearance of LEGACY) expect(valid(appearance)).toBe(true);
  });

  it("barba e bigode só no corpo masculino", () => {
    expect(base.body).toBe("masculine");
    expect(valid({ ...base, beard: "facial-06" })).toBe(true);
    expect(valid({ ...base, body: "feminine", beard: "facial-06" })).toBe(false);
    expect(valid({ ...base, body: "feminine", beard: null })).toBe(true);
  });

  it("a barba do Papai Noel também só no masculino", () => {
    expect(valid({ ...base, beard: "santa-beard" })).toBe(true);
    expect(valid({ ...base, body: "feminine", beard: "santa-beard" })).toBe(false);
  });

  it("saia só no corpo feminino", () => {
    expect(SKIRTS).toHaveLength(4);
    for (const style of SKIRTS) {
      expect(valid({ ...base, body: "feminine", beard: null, legs: { style, color: "Red" } })).toBe(true);
      expect(valid({ ...base, body: "masculine", legs: { style, color: "Red" } })).toBe(false);
    }
  });

  it("sem olhos nem chapéu (personagem salvo antes deles): olhos azuis e nada na cabeça", () => {
    const { eyes: _eyes, hat: _hat, ...old } = base;
    expect(parseAppearance(old)).toEqual({ ...old, eyes: "Blue", hat: null });
  });

  it("olhos e chapéu do catálogo, com cor pronta ou livre", () => {
    for (const eyes of EYE_COLORS) expect(valid({ ...base, eyes })).toBe(true);
    expect(valid({ ...base, eyes: "#12ab9f" })).toBe(true);
    expect(valid({ ...base, eyes: "Raven" })).toBe(false);
    for (const style of HATS) expect(valid({ ...base, hat: { style, color: "Red" } })).toBe(true);
    expect(valid({ ...base, hat: { style: "cap", color: "#82171c" } })).toBe(true);
    expect(valid({ ...base, hat: { style: "crown", color: "Red" } })).toBe(false);
    expect(valid({ ...base, hat: { style: "cap" } })).toBe(false);
  });

  it("recusa peça, pele e cor fora do catálogo", () => {
    expect(valid({ ...base, hair: { ...base.hair, style: "short-99" } })).toBe(false);
    expect(valid({ ...base, skin: "Blue" })).toBe(false);
    expect(valid({ ...base, top: { ...base.top, color: "#ABCDEF" } })).toBe(false);
    // Cor com nome de outra família: Raven é cor de cabelo, não de roupa.
    expect(valid({ ...base, top: { ...base.top, color: "Raven" } })).toBe(false);
  });

  it("aceita a cor com nome da família e a cor livre em #rrggbb", () => {
    expect(valid({ ...base, top: { ...base.top, color: "#abcdef" } })).toBe(true);
    expect(valid({ ...base, hair: { ...base.hair, color: "Raven" } })).toBe(true);
    expect(valid({ ...base, glasses: { style: "glasses-01", color: "Gold" } })).toBe(true);
    expect(valid({ ...base, glasses: { style: "glasses-01", color: "Coral" } })).toBe(false);
  });

  it("appearanceKey: a mesma aparência dá o mesmo texto em qualquer ordem de chaves; outra aparência, outro texto", () => {
    const reordered = { ...Object.fromEntries(Object.entries(base).reverse()), hair: { color: base.hair.color, style: base.hair.style } } as Appearance;
    expect(appearanceKey(reordered)).toBe(appearanceKey(base));
    expect(appearanceKey(LEGACY[1])).not.toBe(appearanceKey(base));
    expect(appearanceKey({ ...base, bowtie: "Coral" })).not.toBe(appearanceKey(base));
    expect(appearanceKey({ ...base, eyes: "Green" })).not.toBe(appearanceKey(base));
    const capped = appearanceKey({ ...base, hat: { style: "cap", color: "Red" } });
    expect(capped).not.toBe(appearanceKey(base));
    expect(appearanceKey({ ...base, hat: { style: "beanie", color: "Red" } })).not.toBe(capped);
    expect(appearanceKey({ ...base, hat: { color: "Red", style: "cap" } })).toBe(capped);
  });
});

describe("parseAppearance", () => {
  it("devolve a aparência válida e null para o resto, sem lançar", () => {
    expect(parseAppearance(LEGACY[0])).toEqual(LEGACY[0]);
    expect(parseAppearance(undefined)).toBeNull();
    expect(parseAppearance(null)).toBeNull();
    expect(parseAppearance("x")).toBeNull();
    expect(parseAppearance({ ...LEGACY[0], v: 2 })).toBeNull();
  });

  it("o v da aparência é a versão do catálogo", () => {
    expect(Appearance.safeParse({ ...LEGACY[0], v: CATALOG_VERSION }).success).toBe(true);
  });
});
