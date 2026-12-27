import { describe, expect, it } from "vitest";
import { Appearance, BEARDS, BROWS, EYE_COLORS, FEET, FESTIVE, GLASSES, HAIR_STYLES, HATS, LEGACY, LEGS, RAMPS, SKIRTS, TOPS, isSkirt } from "@workforces/protocol";
import { FESTIVE_COLORS, HAIR_GROUPS, eyeLabel, festive, hairGroupOf, isFestive, legsFor, pieceLabel, plain, randomAppearance, swatches, withBody, withHat, withPiece, sortedSwatches } from "../src/customize/options";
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

  it("olhos variados, às vezes boné ou gorro de lã, saia só no Feminino e nunca uma peça festiva (#128, #129)", () => {
    const random = seeded(7);
    const drawn = Array.from({ length: 500 }, () => randomAppearance(random));
    expect(new Set(drawn.map((a) => a.eyes)).size).toBe(EYE_COLORS.length);
    const hats = drawn.filter((a) => a.hat !== null);
    expect(new Set(hats.map((a) => a.hat!.style))).toEqual(new Set(["cap", "beanie"]));
    expect(hats.length).toBeLessThan(200);
    expect(drawn.some((a) => isSkirt(a.legs.style))).toBe(true);
    for (const a of drawn) {
      if (isSkirt(a.legs.style)) expect(a.body).toBe("feminine");
      for (const id of [a.top.style, a.legs.style, a.feet.style, a.hat?.style, a.beard]) if (id) expect(isFestive(id), id).toBe(false);
    }
  });
});

describe("withBody", () => {
  it("no Feminino a barba sai e o resto fica; voltar ao Masculino não inventa barba", () => {
    const bearded = { ...LEGACY[0], beard: "facial-06" as const };
    const feminine = withBody(bearded, "feminine");
    expect(feminine).toEqual({ ...bearded, body: "feminine", beard: null });
    expect(withBody(feminine, "masculine").beard).toBeNull();
  });

  it("no Masculino, a saia vira calça na mesma cor", () => {
    for (const style of SKIRTS) {
      const skirted = { ...withBody(LEGACY[0], "feminine"), legs: { style, color: "Coral" as const } };
      expect(withBody(skirted, "feminine").legs).toEqual({ style, color: "Coral" });
      expect(withBody(skirted, "masculine").legs).toEqual({ style: "pants-03", color: "Coral" });
    }
  });
});

describe("nomes das peças e swatches", () => {
  it("toda peça do catálogo tem nome (e não cai no id cru)", () => {
    for (const id of [...HAIR_STYLES, ...BEARDS, ...BROWS, ...TOPS, ...LEGS, ...FEET, ...GLASSES, ...HATS]) expect(pieceLabel(id), id).not.toBe(id);
  });

  it("peças e olhos têm nome também em inglês, e nenhum se repete na mesma lista", () => {
    for (const lang of ["pt-BR", "en"] as const) {
      setLang(lang);
      for (const list of [HAIR_STYLES, BEARDS, TOPS, LEGS, FEET, HATS]) {
        const names = list.map(pieceLabel);
        for (const [i, name] of names.entries()) expect(name).not.toBe(list[i]);
        expect(new Set(names).size, `${lang}: ${names.join(", ")}`).toBe(list.length);
      }
      expect(new Set(EYE_COLORS.map(eyeLabel)).size).toBe(EYE_COLORS.length);
    }
    expect(eyeLabel("Dark Brown")).toBe("Dark brown");
    setLang("pt-BR");
    expect(eyeLabel("Dark Brown")).toBe("Castanho-escuro");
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

describe("as partes de cada categoria (#128, #129)", () => {
  it("cada cabelo está em um grupo só: curtos, médios, longos ou presos", () => {
    expect(Object.fromEntries(Object.entries(HAIR_GROUPS).map(([group, styles]) => [group, styles.length]))).toEqual({ short: 14, medium: 8, long: 7, tied: 7 });
    const all = Object.values(HAIR_GROUPS).flat();
    expect([...all].sort()).toEqual([...HAIR_STYLES].sort());
    expect(hairGroupOf("medium-09")).toBe("short"); // Twists
    expect(hairGroupOf("medium-04")).toBe("tied"); // Franja e coque
    expect(hairGroupOf("long-05")).toBe("long");
  });

  it("Modelo e Festivos dividem a lista, na ordem do catálogo", () => {
    for (const list of [TOPS, LEGS, FEET, HATS, BEARDS]) expect([...plain(list), ...festive(list)].sort()).toEqual([...list].sort());
    expect(festive(TOPS)).toEqual(["santa-coat", "christmas-sweater", "skeleton-top", "pumpkin-sweater"]);
    expect(plain(HATS)).toEqual(["cap", "beanie"]);
    expect(festive(FEET)).toEqual([]);
    expect(festive(HAIR_STYLES)).toEqual([]);
  });

  it("saia na lista só do Feminino", () => {
    expect(legsFor("feminine")).toEqual(LEGS);
    expect(legsFor("masculine").some(isSkirt)).toBe(false);
    expect(legsFor("masculine")).toHaveLength(LEGS.length - SKIRTS.length);
  });

  it("peça festiva entra na cor dela, a comum segue a cor de agora, e escolher de novo a mesma não troca a cor", () => {
    const look = { ...LEGACY[0], top: { style: "shirt-04" as const, color: "Teal" as const } };
    expect(withPiece(look, "top", "shirt-16").top).toEqual({ style: "shirt-16", color: "Teal" });
    const pumpkin = withPiece(look, "top", "pumpkin-sweater");
    expect(pumpkin.top).toEqual({ style: "pumpkin-sweater", color: "Orange" });
    const purple = { ...pumpkin, top: { ...pumpkin.top, color: "Purple" as const } };
    expect(withPiece(purple, "top", "pumpkin-sweater").top.color).toBe("Purple");
    expect(withHat(look, "witch-hat").hat).toEqual({ style: "witch-hat", color: "Purple" });
    expect(withHat(look, "cap").hat).toEqual({ style: "cap", color: "Navy" });
    expect(withHat({ ...look, hat: { style: "beanie", color: "Red" } }, "cap").hat).toEqual({ style: "cap", color: "Red" });
    expect(withHat(withHat(look, "cap"), null).hat).toBeNull();
    // Toda peça festiva que tem cor tem a dela.
    expect(Object.keys(FESTIVE_COLORS).sort()).toEqual(FESTIVE.filter((id) => id !== "santa-beard").sort());
  });
});

describe("a ordem das cores fica travada", () => {
  // A ordem de hoje bate com a função `chave` do personalizar.py (conferido no colorsys do Python em 04/12/2026).
  it("roupa e cabelo começam como na prancha", () => {
    expect(sortedSwatches("clothing").slice(0, 10).map((s) => s.name)).toEqual(["Charcoal", "Shadow", "Smoke", "Gray", "Silver", "Pearl", "Ice", "Coffee", "Wine", "Brown"]);
    expect(sortedSwatches("hair").slice(0, 10).map((s) => s.name)).toEqual(["Black", "Charcoal", "Gray", "Silver", "Ruby", "Brown", "Red", "Pink", "Ash Brown", "Chestnut"]);
  });
});
