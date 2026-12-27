import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareVersions, NEWS, NEWS_LIMIT, latestNews, type NewsRelease } from "../src/index.js";

const APP_VERSION = (JSON.parse(readFileSync(new URL("../../app/package.json", import.meta.url), "utf8")) as { version: string }).version;

const release = (version: string): NewsRelease => ({ version, items: [], fixes: [] });
const LIST = ["0.10.0", "0.9.0", "0.8.1", "0.8.0", "0.6.0", "0.5.0"].map(release);
const latest = (current: string) => latestNews(LIST, current).map((entry) => entry.version);

describe("compareVersions", () => {
  it("compara número a número, e não como texto", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(compareVersions("0.4.1", "0.4.10")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "0.99.99")).toBeGreaterThan(0);
    expect(compareVersions("0.4.1", "0.4.1")).toBe(0);
  });

  it("o que vem depois dos três números não conta", () => {
    expect(compareVersions("0.5.0-ci", "0.5.0")).toBe(0);
    expect(compareVersions("0.5.1-ci", "0.5.0")).toBeGreaterThan(0);
  });
});

describe("latestNews", () => {
  it("a atual e as anteriores, da mais nova para a mais antiga, no máximo cinco", () => {
    expect(NEWS_LIMIT).toBe(5);
    expect(latest("0.10.0")).toEqual(["0.10.0", "0.9.0", "0.8.1", "0.8.0", "0.6.0"]);
    expect(latest("0.8.0")).toEqual(["0.8.0", "0.6.0", "0.5.0"]);
  });

  it("nunca uma mais nova que a atual, e uma versão sem texto não conta", () => {
    expect(latest("0.7.0")).toEqual(["0.6.0", "0.5.0"]);
    expect(latest("0.4.0")).toEqual([]);
  });
});

describe("as novidades escritas", () => {
  it("a versão do app tem as suas: nenhuma sai sem elas", () => {
    expect(NEWS.map((entry) => entry.version)).toContain(APP_VERSION);
  });

  it("da mais nova para a mais antiga, sem repetir, com até 6 coisas novas e até 6 melhorias e correções, e ao menos uma no total", () => {
    for (const [index, entry] of NEWS.entries()) {
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      if (index > 0) expect(compareVersions(NEWS[index - 1]!.version, entry.version), entry.version).toBeGreaterThan(0);
      expect(entry.items.length + entry.fixes.length, entry.version).toBeGreaterThanOrEqual(1);
      for (const list of [entry.items, entry.fixes]) expect(list.length, entry.version).toBeLessThanOrEqual(6);
    }
    expect(NEWS.length).toBeGreaterThanOrEqual(NEWS_LIMIT);
  });

  it("o que foi arrumado fica separado do que é novo, e nada aparece nos dois (#154)", () => {
    const titles = (version: string, kind: "items" | "fixes") => NEWS.find((entry) => entry.version === version)![kind].map((item) => item.title["pt-BR"]);
    expect(titles("0.5.0", "fixes")).toEqual(["Portas", "Tab mostra quem está online", "Cantos da parede", "Enter que abre o chat"]);
    expect(titles("0.4.0", "items")).toEqual(["Modo Ocupado", "Mesa como bolha de privacidade", "Recado na mesa", "Cutucar"]);
    for (const { version, items, fixes } of NEWS) {
      const all = [...items, ...fixes].map((item) => item.title.en);
      expect(new Set(all).size, version).toBe(all.length);
    }
  });

  it("cada item nas duas línguas, dentro do tamanho e sem travessão", () => {
    for (const { version, items, fixes } of NEWS) {
      for (const { title, text } of [...items, ...fixes]) {
        for (const lang of ["en", "pt-BR"] as const) {
          const where = `${version} ${lang} ${title[lang]}`;
          for (const [value, max] of [[title[lang], 40], [text[lang], 140]] as const) {
            expect(value.trim(), where).not.toBe("");
            expect(value.length, where).toBeLessThanOrEqual(max);
            expect(value, where).not.toContain("—");
          }
        }
      }
    }
  });
});
