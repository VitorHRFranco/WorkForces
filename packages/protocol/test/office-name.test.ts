import { describe, expect, it } from "vitest";
import { OfficeName } from "../src/index.js";

describe("nome do escritório", () => {
  it("aceita uma linha comum, com acentos e emoji, sem os espaços das pontas", () => {
    expect(OfficeName.parse("  Estúdio da Ana 🎨 ")).toBe("Estúdio da Ana 🎨");
  });

  it.each([
    ["quebra de linha", "Loja\nFalsa"],
    ["tabulação", "Loja\tFalsa"],
    ["caractere de controle", "Loja\u0007"],
    ["direção do texto invertida (U+202E)", "Loja‮etnac"],
    ["isolamento de direção (U+2066)", "Loja⁦x"],
    ["marca de direção (U+200F)", "Loja‏"],
  ])("recusa %s", (_label, name) => {
    expect(OfficeName.safeParse(name).success).toBe(false);
  });
});
