import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { CATALOG_VERSION, HATS, LEGACY, PARTS, RAMPS, type Appearance } from "@workforces/protocol";
import { composeFrame, composeSheet, freeRamp, layersOf, rampFor, recolor, sheetDigest, sheetTop, type Family, type Rgba } from "../src/game/compose";
import { nameAboveFeet } from "../src/game/people";

function readPng(url: URL): Rgba {
  const png = PNG.sync.read(readFileSync(fileURLToPath(url)));
  return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

const partsDir = new URL("../public/sprites/parts/", import.meta.url);
const loaded = new Map<string, Rgba>();
const part = (file: string): Rgba => {
  let image = loaded.get(file);
  if (!image) loaded.set(file, (image = readPng(new URL(file, partsDir))));
  return image;
};

const rgba = (hex: string, alpha = 255): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(alpha);

describe("rampFor", () => {
  it("a cor com nome dá a rampa dela", () => {
    expect(rampFor("clothing", "Coral")).toEqual(RAMPS.clothing.named.Coral);
    expect(rampFor("skin", "Peach")).toEqual(RAMPS.skin.named.Peach);
    expect(rampFor("metal", "Gold")).toEqual(RAMPS.metal.named.Gold);
  });

  it("a cor livre usa a rampa calculada", () => {
    expect(rampFor("clothing", "#3a7d44")).toEqual(freeRamp("clothing", "#3a7d44"));
  });
});

/** Luminosidade aproximada (a ordem é o que importa): L do OKLab feito pelo teste, independente da implementação. */
function lightness(hex: string): number {
  const lin = rgba(hex)
    .slice(0, 3)
    .map((c) => {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
  const [r, g, b] = lin as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}

describe("freeRamp", () => {
  it("o tom do meio de uma cor pronta devolve a rampa dela", () => {
    const coral = RAMPS.clothing.named.Coral;
    expect(freeRamp("clothing", coral[Math.floor(coral.length / 2)]!)).toEqual(coral);
  });

  const cases: [Family, string][] = [
    ...["#3a7d44", "#c0392b", "#2e86c1", "#f1c40f", "#8e44ad", "#7f8c8d", "#e67e22", "#16a085"].map((hex): [Family, string] => ["clothing", hex]),
    ["hair", "#a0522d"],
  ];
  it.each(cases)("%s %s: tons válidos, distintos, do escuro ao claro, com a cor no meio", (family, hex) => {
    const ramp = freeRamp(family, hex);
    expect(ramp).toHaveLength(RAMPS[family].reference.length);
    for (const tone of ramp) expect(tone).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(ramp).size).toBe(ramp.length);
    for (let i = 1; i < ramp.length; i++) expect(lightness(ramp[i]!)).toBeGreaterThanOrEqual(lightness(ramp[i - 1]!) - 1e-9);
    const middle = rgba(ramp[Math.floor(ramp.length / 2)]!);
    const wanted = rgba(hex);
    for (let c = 0; c < 3; c++) expect(Math.abs(middle[c]! - wanted[c]!)).toBeLessThanOrEqual(2);
  });

  const extremes: [Family, string][] = [
    ["clothing", "#000000"],
    ["clothing", "#ffffff"],
    ["clothing", "#ffff00"],
    ["clothing", "#f0f0f0"],
    ["metal", "#ffffff"],
    ["metal", "#00ff00"],
  ];
  it.each(extremes)("%s %s: nos extremos, os tons continuam distintos e do escuro ao claro (sem virar borrão)", (family, hex) => {
    const ramp = freeRamp(family, hex);
    for (const tone of ramp) expect(tone).toMatch(/^#[0-9a-f]{6}$/);
    expect(new Set(ramp).size).toBe(ramp.length);
    for (let i = 1; i < ramp.length; i++) expect(lightness(ramp[i]!)).toBeGreaterThanOrEqual(lightness(ramp[i - 1]!) - 1e-9);
  });

  it("o nome só vale se for uma cor da própria família", () => {
    expect(() => rampFor("clothing", "constructor")).toThrow("cor desconhecida");
    expect(() => rampFor("clothing", "Raven")).toThrow("cor desconhecida");
    expect(rampFor("hair", "Raven")).toEqual(RAMPS.hair.named.Raven);
  });
});

describe("recolor", () => {
  it("troca só os tons da rampa: o tom fixo e o pixel transparente ficam", () => {
    const from = RAMPS.clothing.reference;
    const to = RAMPS.clothing.named.Coral;
    const image: Rgba = { width: 3, height: 1, data: new Uint8ClampedArray([...rgba(from[0]), ...rgba("#271920"), ...rgba(from[0], 0)]) };
    const out = recolor(image, from, to);
    expect([...out.data]).toEqual([...rgba(to[0]), ...rgba("#271920"), ...rgba(from[0], 0)]);
    expect([...image.data.slice(0, 4)]).toEqual(rgba(from[0]));
  });
});

describe("composeSheet", () => {
  it("monta as 12 pessoas de hoje com os mesmos pixels da people.png antiga", () => {
    const legacy = readPng(new URL("./fixtures/people-legacy.png", import.meta.url));
    const band = 768 * 256 * 4;
    expect(legacy.width).toBe(768);
    expect(legacy.height).toBe(256 * LEGACY.length);
    LEGACY.forEach((appearance, i) => {
      const sheet = composeSheet(appearance, part);
      expect(sheet.width).toBe(768);
      expect(sheet.height).toBe(256);
      const expected = legacy.data.subarray(i * band, (i + 1) * band);
      const differing = sheet.data.findIndex((value, j) => value !== expected[j]);
      expect(differing, `pessoa ${i + 1}: primeiro byte diferente`).toBe(-1);
    });
  });

  it("os resumos que o E2E confere na página são os das 12 pessoas da referência (#21)", () => {
    const legacy = readPng(new URL("./fixtures/people-legacy.png", import.meta.url));
    const band = 768 * 256 * 4;
    const digests = LEGACY.map((_, i) => sheetDigest({ width: 768, height: 256, data: legacy.data.subarray(i * band, (i + 1) * band) }));
    const file = fileURLToPath(new URL("./fixtures/people-legacy-digests.json", import.meta.url));
    if (process.env.WF_WRITE_DIGESTS === "1") writeFileSync(file, `${JSON.stringify(digests, null, 2)}\n`);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(digests);
  });
});

/** A célula (col, row) de 64×64 de uma folha. */
function cell(sheet: Rgba, col: number, row: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(64 * 64 * 4);
  for (let y = 0; y < 64; y++) out.set(sheet.data.subarray(((row * 64 + y) * sheet.width + col * 64) * 4, ((row * 64 + y) * sheet.width + col * 64 + 64) * 4), y * 64 * 4);
  return out;
}

const feminina: Appearance = {
  v: CATALOG_VERSION,
  body: "feminine",
  skin: "Peach",
  eyes: "Blue",
  hair: { style: "medium-02", color: "Raven" },
  brows: "brows-01",
  beard: null,
  top: { style: "shirt-04", color: "Coral" },
  cardigan: "Charcoal",
  suspenders: null,
  legs: { style: "pants-03", color: "Navy" },
  feet: { style: "shoes", color: "Black" },
  glasses: { style: "glasses-01", color: "Steel" },
  bowtie: null,
  hat: null,
};
const masculino: Appearance = { ...feminina, body: "masculine", beard: "facial-06", cardigan: null, glasses: null, top: { style: "shirt-09", color: "#3a7d44" } };

describe("composeFrame", () => {
  it("composeFrame é o recorte de composeSheet (o quadro de frente)", () => {
    const hatted: Appearance = { ...feminina, eyes: "Green", hair: { style: "short-09", color: "Raven" }, hat: { style: "witch-hat", color: "Purple" } };
    const banded: Appearance = { ...hatted, hat: { style: "reindeer", color: "Red" } };
    for (const look of [feminina, masculino, hatted, banded]) {
      const frame = composeFrame(look, part);
      expect([frame.image.width, frame.image.height]).toEqual([64, 64]);
      const expected = cell(composeSheet(look, part), 0, 2);
      expect(frame.image.data.findIndex((value, j) => value !== expected[j])).toBe(-1);
    }
  });

  it("as camadas vêm com o slot", () => {
    const slots = composeFrame(feminina, part).layers.map((layer) => layer.slot);
    expect(slots).toEqual(expect.arrayContaining(["head", "hair", "top"]));
  });
});

/** Os pixels (índices) em que duas folhas são diferentes. */
function differing(a: Rgba, b: Rgba): number[] {
  const at: number[] = [];
  for (let p = 0; p < a.data.length; p += 4) {
    if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2] || a.data[p + 3] !== b.data[p + 3]) at.push(p / 4);
  }
  return at;
}
const cellOf = (at: number): string => `${Math.floor((at % 768) / 64)},${Math.floor(at / 768 / 64)}`;

describe("olhos (#128)", () => {
  it("outra cor muda só a íris, nos dois corpos e em todas as poses em que o rosto aparece", () => {
    for (const look of [{ ...feminina, glasses: null, hair: { style: "short-01", color: "Raven" } } as Appearance, { ...masculino, hair: { style: "short-01", color: "Raven" } } as Appearance]) {
      const blue = composeSheet(look, part);
      const green = composeSheet({ ...look, eyes: "Green" }, part);
      const changed = differing(blue, green);
      const greens = RAMPS.eyes.named.Green.map((tone) => rgba(tone).join());
      for (const at of changed) expect(greens).toContain([...green.data.subarray(at * 4, at * 4 + 4)].join());
      // De lado, de frente e do outro lado, nas 12 colunas; de costas, nada.
      const cells = new Set(changed.map(cellOf));
      expect(cells.size).toBe(36);
      for (let col = 0; col < 12; col++) expect(cells.has(`${col},0`)).toBe(false);
      for (const cell of cells) expect(changed.filter((at) => cellOf(at) === cell).length).toBeLessThanOrEqual(14);
    }
  });

  it("azul, a cor que já vem na cabeça, não monta camada nenhuma; as outras entram logo depois da cabeça", () => {
    expect(layersOf(feminina).map((layer) => layer.slot)).not.toContain("eyes");
    const slots = layersOf({ ...feminina, eyes: "#12ab9f" }).map((layer) => layer.slot);
    expect(slots[slots.indexOf("head") + 1]).toBe("eyes");
  });
});

describe("a barba do Papai Noel (#129)", () => {
  it("é branca com qualquer cor de cabelo", () => {
    const beard = (color: Appearance["hair"]["color"]) => composeFrame({ ...masculino, brows: null, hair: { style: "short-06", color }, beard: "santa-beard" }, part).layers.find((layer) => layer.slot === "beard")!.image;
    expect(differing(beard("Raven"), beard("Orange"))).toEqual([]);
    const whites = RAMPS.hair.named.White.map((tone) => rgba(tone).join());
    const image = beard("Raven");
    const tones = new Set<string>();
    for (let p = 0; p < image.data.length; p += 4) if (image.data[p + 3]) tones.add([...image.data.subarray(p, p + 4)].join());
    expect(tones.size).toBeGreaterThan(3);
    for (const tone of tones) expect(whites).toContain(tone);
  });
});

describe("chapéus (#129)", () => {
  const plain: Appearance = { ...feminina, brows: null, glasses: null };
  const hairs = ["short-06", "short-09", "medium-12", "medium-10", "long-07", "tied-05"] as const;
  const covers = (style: string): boolean => (PARTS as Record<string, { covers?: boolean }>)[style]!.covers === true;
  /** Onde o cabelo aparece: os pixels que mudam quando só a cor dele muda. */
  const visibleHair = (look: Appearance): Set<number> =>
    new Set(differing(composeSheet({ ...look, hair: { ...look.hair, color: "Raven" } }, part), composeSheet({ ...look, hair: { ...look.hair, color: "White" } }, part)));

  it("o que cobre a cabeça esconde o cabelo acima da aba, e o de baixo continua", () => {
    const bare = new Map(hairs.map((hair) => [hair, visibleHair({ ...plain, hair: { style: hair, color: "Raven" }, hat: null })]));
    for (const style of HATS.filter(covers)) {
      const hat = part(`${style}.png`);
      for (const hair of hairs) {
        const look: Appearance = { ...plain, hair: { style: hair, color: "Raven" }, hat: { style, color: "Red" } };
        const visible = visibleHair(look);
        const before = bare.get(hair)!;
        for (const [col, row] of [[8, 2], [3, 3], [11, 1], [11, 2], [0, 0]] as const) {
          const solid = (x: number, y: number) => hat.data[((row * 64 + y) * 768 + col * 64 + x) * 4 + 3] !== 0;
          const has = (set: Set<number>, x: number, y: number) => set.has((row * 64 + y) * 768 + col * 64 + x);
          const widths = Array.from({ length: 64 }, (_, y) => Array.from({ length: 64 }, (_, x) => solid(x, y)).filter(Boolean).length);
          const brim = widths.lastIndexOf(Math.max(...widths));
          const wrong: string[] = [];
          for (let y = 0; y < 64; y++) {
            for (let x = 0; x < 64; x++) {
              if (y < brim ? has(visible, x, y) : y > brim + 6 && has(visible, x, y) !== has(before, x, y)) wrong.push(`${x},${y}`);
            }
          }
          expect(wrong, `${style} com ${hair}, quadro ${col},${row}`).toEqual([]);
        }
      }
    }
  });

  it("a tiara deixa o cabelo inteiro e sobe com o cabelo alto", () => {
    const top = (hair: Appearance["hair"]["style"], style: "reindeer" | "cat-ears") => {
      const { image } = composeFrame({ ...plain, hair: { style: hair, color: "Raven" }, hat: { style, color: "Red" } }, part).layers.find((layer) => layer.slot === "hat")!;
      return Math.floor(image.data.findIndex((value, i) => i % 4 === 3 && value > 0) / 4 / 64);
    };
    for (const style of ["reindeer", "cat-ears"] as const) {
      expect(top("short-06", style) - top("short-09", style)).toBe(7);
      expect(top("short-06", style)).toBe(top("short-01", style));
      expect(top("short-09", style)).toBeGreaterThan(0);
    }
    const look: Appearance = { ...plain, hair: { style: "medium-12", color: "Raven" } };
    const layer = (appearance: Appearance) => composeFrame(appearance, part).layers.find(({ slot }) => slot === "hair")!.image;
    expect(differing(layer(look), layer({ ...look, hat: { style: "cat-ears", color: "Red" } }))).toEqual([]);
  });

  it("nenhum chapéu com nenhum cabelo encosta no alto do quadro, que cortaria o desenho", () => {
    for (const style of HATS) {
      for (const hair of hairs) {
        const sheet = composeSheet({ ...plain, hair: { style: hair, color: "Raven" }, hat: { style, color: "Red" } }, part);
        for (let row = 0; row < 4; row++) for (let x = 0; x < 768; x++) expect(sheet.data[(row * 64 * 768 + x) * 4 + 3]).toBe(0);
      }
    }
  });
});

describe("a altura do nome (#129)", () => {
  it("50 px acima dos pés como sempre, e mais quando o cabelo ou o chapéu passa disso", () => {
    expect(nameAboveFeet(16)).toBe(50);
    expect(nameAboveFeet(12)).toBe(50);
    expect(nameAboveFeet(11)).toBe(53);
    expect(nameAboveFeet(5)).toBe(59);
  });

  it("um cabelo comum deixa o nome onde estava; o chapéu de bruxa o leva para cima", () => {
    for (const hair of ["short-01", "medium-02", "long-03", "tied-01"] as const) {
      expect(nameAboveFeet(sheetTop(composeSheet({ ...feminina, hair: { style: hair, color: "Raven" } }, part)))).toBe(50);
    }
    expect(nameAboveFeet(sheetTop(composeSheet({ ...feminina, hat: { style: "witch-hat", color: "Purple" } }, part)))).toBeGreaterThan(55);
  });
});
