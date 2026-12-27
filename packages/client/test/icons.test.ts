import { describe, expect, it } from "vitest";
import { ICONS } from "../src/theme/icons";

const entries = Object.entries(ICONS) as [string, string][];

describe("símbolos cheios (#29)", () => {
  it("os nomes são exatamente os do desenho", () => {
    expect(Object.keys(ICONS)).toEqual([
      "robo", "camisa", "escritorio", "chat", "convite", "computadores", "mesa", "idioma", "creditos", "sair",
      "play", "predio", "conta", "mais", "terminal", "olho", "teclado", "fechar", "dado", "check",
      "expulsar", "banir", "promover", "rebaixar", "recado", "ajustes", "voltar", "menu",
      "microfone", "microfoneMudo", "headset", "headsetMudo", "som", "somMudo", "monitor", "monitorBarrado",
      "cutucar", "olhoBarrado", "expandir", "calendario", "novidades",
      "decorar", "desfazer", "refazer", "girar", "anterior", "proxima", "lixeira",
    ]);
  });

  it("só formas simples", () => {
    for (const [name, markup] of entries) {
      const tags = new Set([...markup.matchAll(/<\/?([a-z]+)/gi)].map((match) => match[1]!.toLowerCase()));
      for (const tag of tags) expect(["rect", "path", "circle"], `${name}: <${tag}>`).toContain(tag);
      expect(markup, name).not.toMatch(/script|\son[a-z]+=|href|<svg/i);
    }
  });

  it("nenhuma cor fixa", () => {
    for (const [name, markup] of entries) {
      expect(markup, name).not.toMatch(/#[0-9a-f]{3,6}\b|white|fill="#/i);
    }
  });

  it("o vazado é sempre o papel", () => {
    for (const [name, markup] of entries) {
      const uses = markup.split("var(--paper)").length - 1;
      const proper = (markup.match(/style="(fill|stroke): var\(--paper\)"/g) ?? []).length;
      expect(proper, name).toBe(uses);
    }
  });
});
