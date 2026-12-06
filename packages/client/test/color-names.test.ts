import { afterEach, describe, expect, it } from "vitest";
import { colorName } from "../src/customize/color-names";
import { setLang } from "../src/i18n";

afterEach(() => setLang("en"));

describe("nomes das cores prontas (#41)", () => {
  it("em português para quem usa português; em inglês, o nome do catálogo", () => {
    setLang("pt-BR");
    expect(colorName("Ash Brown")).toBe("Castanho-acinzentado");
    expect(colorName("Charcoal")).toBe("Carvão");
    setLang("en");
    expect(colorName("Charcoal")).toBe("Charcoal");
  });

  it("nome fora do catálogo vai como veio", () => {
    setLang("pt-BR");
    expect(colorName("Cor Nova")).toBe("Cor Nova");
  });
});
