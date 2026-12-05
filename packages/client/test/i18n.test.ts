import { describe, expect, it } from "vitest";
import { lang, onLangChange, setLang } from "../src/i18n";

describe("i18n do cliente (#39)", () => {
  it("avisa quem ouve quando o idioma muda, e para de avisar depois de sair", () => {
    setLang("en");
    const heard: string[] = [];
    const off = onLangChange(() => heard.push(lang()));
    setLang("pt-BR");
    setLang("pt-BR");
    off();
    setLang("en");
    expect(heard).toEqual(["pt-BR"]);
  });

  it("o atributo lang da página segue o idioma", () => {
    const root = { lang: "" };
    (globalThis as { document?: unknown }).document = { documentElement: root };
    try {
      setLang("pt-BR");
      expect(root.lang).toBe("pt-BR");
      setLang("en");
      expect(root.lang).toBe("en");
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });
});
