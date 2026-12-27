import { describe, expect, it } from "vitest";
import { CATALOGS, isLang, pickLanguage, translate, type MessageKey } from "../src/i18n/index.js";
import { NEWS } from "../src/news.js";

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

describe("as regras de escrita (#93)", () => {
  const each = (check: (text: string, where: string) => void) => {
    for (const lang of ["en", "pt-BR"] as const) {
      for (const [key, text] of Object.entries(CATALOGS[lang])) check(text, `${lang} ${key}`);
      // As novidades de cada versão (#137) seguem as mesmas regras.
      for (const { version, items, fixes } of NEWS) for (const { title, text } of [...items, ...fixes]) for (const value of [title[lang], text[lang]]) check(value, `${lang} news@${version}`);
    }
  };

  it("aspas curvas, sempre aos pares", () => {
    each((text, where) => {
      expect(text, where).not.toContain('"');
      expect(text.split("“").length, where).toBe(text.split("”").length);
    });
  });

  it("erro é uma frase completa: maiúscula no começo, ponto no fim e nada de ponto e vírgula entre frases", () => {
    const error = /^(server\.|spawn\.|launcher\.err\.|host\.err\.|app\.(host|links|state|join|store|forward|folders|page)\.|common\.(unreachable|officesUnreadable)$)/;
    each((text, where) => {
      if (!error.test(where.split(" ")[1]!)) return;
      expect(text, where).toMatch(/^(\p{Lu}|\{)/u);
      // Um endereço de exemplo no fim fica sem ponto, para não ser copiado junto.
      expect(text, where).toMatch(/(\.|https:\/\/\S+)$/);
      expect(text, where).not.toContain("; ");
    });
  });

  it("os nomes que saíram do glossário não voltam", () => {
    const retired = {
      "pt-BR": /excluir|silenciar|voltar a ouvir|administrador|administra|quem cuida|dono fora|\btoken/i,
      en: /\bdelete\b|\bsilence\b|\bhear\b.*again|whoever runs|\bpick\b|\benter (an|the) office|didn't answer|\btoken/i,
    };
    // "Token" saiu como nome da nossa chave de acesso; o aviso da tela compartilhada (#118) fala dos tokens de outros programas.
    each((text, where) => expect(where.endsWith(" screen.warning") ? text.replace(/tokens/, "") : text, where).not.toMatch(retired[where.startsWith("en") ? "en" : "pt-BR"]));
  });

  it("cada parte da roupa tem o mesmo nome na aba e na cor", () => {
    for (const lang of ["en", "pt-BR"] as const) {
      const c = CATALOGS[lang];
      expect([c["cz.color.top"], c["cz.color.bottom"], c["cz.color.feet"]]).toEqual([c["cz.outfit.cima"], c["cz.outfit.baixo"], c["cz.outfit.pes"]]);
    }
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
