import { describe, expect, it } from "vitest";
import { Appearance, BEARDS, BROWS, FEET, GLASSES, HAIR_STYLES, LEGACY, LEGS, RAMPS, TOPS } from "@workforces/protocol";
import { pieceLabel, randomAppearance, swatches, withBody, sortedSwatches } from "../src/customize/options";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

/** Gerador com semente (LCG), para o sorteio ser repetível no teste. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("randomAppearance", () => {
  it("500 sorteios: todos válidos, Feminino nunca com barba, os dois corpos e algum opcional", () => {
    const random = seeded(42);
    const drawn = Array.from({ length: 500 }, () => randomAppearance(random));
    for (const appearance of drawn) {
      expect(Appearance.safeParse(appearance).success).toBe(true);
      if (appearance.body === "feminine") expect(appearance.beard).toBeNull();
    }
    expect(new Set(drawn.map((a) => a.body))).toEqual(new Set(["feminine", "masculine"]));
    expect(drawn.some((a) => a.cardigan !== null || a.suspenders !== null || a.glasses !== null || a.bowtie !== null)).toBe(true);
    expect(drawn.some((a) => a.beard !== null)).toBe(true);
  });
});

describe("withBody", () => {
  it("no Feminino a barba sai e o resto fica; voltar ao Masculino não inventa barba", () => {
    const bearded = { ...LEGACY[0], beard: "facial-06" as const };
    const feminine = withBody(bearded, "feminine");
    expect(feminine).toEqual({ ...bearded, body: "feminine", beard: null });
    expect(withBody(feminine, "masculine").beard).toBeNull();
  });
});

describe("nomes das peças e swatches", () => {
  it("toda peça do catálogo tem nome (e não cai no id cru)", () => {
    for (const id of [...HAIR_STYLES, ...BEARDS, ...BROWS, ...TOPS, ...LEGS, ...FEET, ...GLASSES]) expect(pieceLabel(id), id).not.toBe(id);
  });

  it("as amostras são as cores prontas da família, com o tom do meio", () => {
    expect(swatches("clothing")).toHaveLength(75);
    expect(swatches("skin")).toHaveLength(9);
    for (const { name, hex } of swatches("clothing")) {
      const ramp = (RAMPS.clothing.named as Record<string, readonly string[]>)[name]!;
      expect(hex).toBe(ramp[Math.floor(ramp.length / 2)]);
    }
  });
});

/** Saturação HLS (como o colorsys do Python), para conferir as neutras primeiro. */
function hlsSaturation(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return 0;
  return l <= 0.5 ? (max - min) / (max + min) : (max - min) / (2 - max - min);
}

describe("cores ordenadas por tom", () => {
  it("roupa: as mesmas cores, as neutras primeiro", () => {
    const sorted = sortedSwatches("clothing");
    expect(sorted).toHaveLength(swatches("clothing").length);
    expect(new Set(sorted.map((s) => s.name))).toEqual(new Set(swatches("clothing").map((s) => s.name)));
    expect(hlsSaturation(sorted[0]!.hex)).toBeLessThan(0.18);
  });

  it("pele: da mais clara para a mais escura", () => {
    const sums = sortedSwatches("skin").map((s) => [1, 3, 5].reduce((sum, i) => sum + parseInt(s.hex.slice(i, i + 2), 16), 0));
    for (let i = 1; i < sums.length; i++) expect(sums[i]!).toBeLessThanOrEqual(sums[i - 1]!);
  });

  it("metal: a ordem do catálogo", () => {
    expect(sortedSwatches("metal")).toEqual(swatches("metal"));
  });
});

describe("a ordem das cores fica travada", () => {
  // A ordem de hoje bate com a função `chave` do personalizar.py (conferido no colorsys do Python em 04/12/2026).
  it("roupa e cabelo começam como na prancha", () => {
    expect(sortedSwatches("clothing").slice(0, 10).map((s) => s.name)).toEqual(["Charcoal", "Shadow", "Smoke", "Gray", "Silver", "Pearl", "Ice", "Coffee", "Wine", "Brown"]);
    expect(sortedSwatches("hair").slice(0, 10).map((s) => s.name)).toEqual(["Black", "Charcoal", "Gray", "Silver", "Ruby", "Brown", "Red", "Pink", "Ash Brown", "Chestnut"]);
  });
});
