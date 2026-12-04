import { describe, expect, it } from "vitest";
import { CATALOGS, isLang, pickLanguage, translate, type MessageKey } from "../src/i18n/index.js";

const vars = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();

describe("o catálogo de mensagens", () => {
  it("troca as variáveis pelo valor, nos dois idiomas", () => {
    expect(translate("en", "common.online", { count: 2 })).toBe("2 people online");
    expect(translate("pt-BR", "common.online", { count: 2 })).toBe("2 pessoas online");
  });

  it("os dois idiomas têm as mesmas chaves e as mesmas variáveis em cada uma", () => {
    const keys = Object.keys(CATALOGS.en) as MessageKey[];
    expect(Object.keys(CATALOGS["pt-BR"]).sort()).toEqual([...keys].sort());
    for (const key of keys) expect(vars(CATALOGS["pt-BR"][key]), key).toEqual(vars(CATALOGS.en[key]));
  });

  it("nenhuma mensagem vazia", () => {
    for (const lang of ["en", "pt-BR"] as const) for (const [key, text] of Object.entries(CATALOGS[lang])) expect(text.trim(), `${lang} ${key}`).not.toBe("");
  });
});

describe("a escolha do idioma", () => {
  it("a escolha salva vale; sem ela, segue o Windows (português só se ele estiver em português)", () => {
    expect(pickLanguage(null, ["pt-BR", "en-US"])).toBe("pt-BR");
    expect(pickLanguage(null, ["pt-PT"])).toBe("pt-BR");
    expect(pickLanguage(null, ["en-US", "pt-BR"])).toBe("en");
    expect(pickLanguage(null, ["de-DE"])).toBe("en");
    expect(pickLanguage(null, [])).toBe("en");
    expect(pickLanguage("en", ["pt-BR"])).toBe("en");
    expect(pickLanguage("pt-BR", ["en-US"])).toBe("pt-BR");
    expect(pickLanguage("fr", ["pt-BR"])).toBe("pt-BR"); // escolha inválida: cai no sistema
  });

  it("isLang só aceita os dois idiomas", () => {
    expect(isLang("en")).toBe(true);
    expect(isLang("pt-BR")).toBe(true);
    expect(isLang("pt")).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });
});
