import { Appearance, LEGACY, RAMPS, appearanceKey, isSkirt } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { withBody } from "../src/customize/options";
import { OUTFITS, isWearing, outfitLabel, outfitsFor, undress, wearOutfit, type Outfit } from "../src/customize/outfits";
import { setLang } from "../src/i18n";

const ana: Appearance = { ...withBody(LEGACY[0], "feminine"), eyes: "Green", hair: { style: "long-05", color: "Chestnut" }, glasses: { style: "glasses-01", color: "Gold" }, bowtie: "Coral" };
const beto: Appearance = { ...LEGACY[0], body: "masculine", beard: "facial-06", hat: { style: "cap", color: "Red" } };
const outfit = (id: string): Outfit => OUTFITS.find((one) => one.id === id)!;

describe("outfits (#128, #129)", () => {
  it("23 conjuntos, cada um com nome nas duas línguas", () => {
    expect(OUTFITS).toHaveLength(23);
    expect(new Set(OUTFITS.map((one) => one.id)).size).toBe(23);
    for (const lang of ["en", "pt-BR"] as const) {
      setLang(lang);
      const names = OUTFITS.map((one) => outfitLabel(one.id));
      for (const [i, name] of names.entries()) expect(name).not.toBe(OUTFITS[i]!.id);
      expect(new Set(names).size).toBe(23);
    }
    const count = (group: Outfit["group"]) => OUTFITS.filter((one) => one.group === group).length;
    expect([count("work"), count("casual"), count("christmas"), count("halloween"), count("junina")]).toEqual([6, 8, 3, 3, 3]);
  });

  it("a calça de nenhum outfit se confunde com a pele", () => {
    const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    const apart = (one: string, other: string) => Math.hypot(...rgb(one).map((value, i) => value - rgb(other)[i]!));
    const tones = (family: "skin" | "clothing", color: string) => (RAMPS[family].named as unknown as Record<string, readonly string[]>)[color]!.slice(3, 5);
    for (const { id, wear } of OUTFITS) {
      if (isSkirt(wear.legs.style) || wear.legs.color.startsWith("#")) continue;
      const legs = tones("clothing", wear.legs.color);
      for (const skin of Object.keys(RAMPS.skin.named)) {
        const far = Math.max(...tones("skin", skin).map((tone, i) => apart(tone, legs[i]!)));
        expect(far, `${id} na pele ${skin}`).toBeGreaterThanOrEqual(35);
      }
    }
  });

  it("os três de saia só aparecem no Feminino", () => {
    expect(outfitsFor("feminine")).toHaveLength(23);
    const missing = OUTFITS.filter((one) => !outfitsFor("masculine").includes(one)).map((one) => one.id);
    expect(missing).toEqual(["office-skirt", "full-skirt", "junina"]);
  });

  it("todo outfit dá uma aparência válida nos corpos em que aparece, sem mexer em corpo, pele, cabelo, olhos e óculos", () => {
    for (const before of [ana, beto]) {
      for (const one of outfitsFor(before.body)) {
        const worn = wearOutfit(before, one, before);
        expect(Appearance.safeParse(worn).success, one.id).toBe(true);
        for (const field of ["body", "skin", "eyes", "hair", "brows", "glasses"] as const) expect(worn[field]).toEqual(before[field]);
        expect(isSkirt(worn.legs.style) && worn.body === "masculine").toBe(false);
        expect(isWearing(worn, one, before)).toBe(true);
      }
    }
  });

  it("no Masculino, a saia de um outfit vira calça na mesma cor", () => {
    expect(wearOutfit(beto, outfit("witch"), beto).legs).toEqual({ style: "pants-03", color: "Purple" });
    expect(wearOutfit(ana, outfit("witch"), ana).legs).toEqual({ style: "skirt-02", color: "Purple" });
  });

  it("troca tudo o que se veste: sem chapéu nem acessório sobrando do anterior", () => {
    const formal = wearOutfit(wearOutfit(ana, outfit("witch"), ana), outfit("formal"), ana);
    expect(formal).toMatchObject({ hat: null, cardigan: null, suspenders: null, bowtie: null });
    expect(wearOutfit(ana, outfit("suspenders"), ana)).toMatchObject({ suspenders: "Black", bowtie: "Red" });
  });

  it("a barba do Papai Noel vem com o outfit, só no Masculino, e sai com ele", () => {
    expect(wearOutfit(ana, outfit("santa"), ana).beard).toBeNull();
    const santa = wearOutfit(beto, outfit("santa"), beto);
    expect(santa.beard).toBe("santa-beard");
    expect(wearOutfit(santa, outfit("elf"), beto).beard).toBe("facial-06");
    // Quem abriu a tela já com ela não a leva para um outfit que não é o do Papai Noel.
    expect(wearOutfit(santa, outfit("elf"), santa).beard).toBeNull();
    // A barba escolhida à mão continua.
    expect(wearOutfit({ ...beto, beard: "facial-01" }, outfit("elf"), beto).beard).toBe("facial-01");
  });

  it("\"Como eu estava\" devolve a roupa, o chapéu e a barba de antes, e guarda o que não é roupa", () => {
    for (const before of [ana, beto]) {
      for (const one of outfitsFor(before.body)) expect(appearanceKey(undress(wearOutfit(before, one, before), before))).toBe(appearanceKey(before));
    }
    const changed = { ...wearOutfit(ana, outfit("elf"), ana), eyes: "Violet" as const, hair: { style: "tied-01" as const, color: "Black" as const } };
    expect(undress(changed, ana)).toEqual({ ...ana, eyes: "Violet", hair: { style: "tied-01", color: "Black" } });
  });

  it("depois de trocar de corpo, a roupa de antes entra como o corpo novo deixa", () => {
    const skirted: Appearance = { ...ana, legs: { style: "skirt-03", color: "Teal" } };
    const now = withBody(wearOutfit(skirted, outfit("reindeer"), skirted), "masculine");
    const back = undress(now, skirted);
    expect(back.legs).toEqual({ style: "pants-03", color: "Teal" });
    expect(Appearance.safeParse(back).success).toBe(true);
    const shaved = undress(withBody(wearOutfit(beto, outfit("santa"), beto), "feminine"), beto);
    expect(shaved.beard).toBeNull();
    expect(Appearance.safeParse(shaved).success).toBe(true);
  });
});
