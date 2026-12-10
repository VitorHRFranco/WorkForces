import { describe, expect, it } from "vitest";
import { completeMention, mentions, splitMentions, suggestNames } from "../src/office/mention";

describe("menções (#61)", () => {
  const names = ["ana", "anabela", "Bruno.S"];

  it("acha o nome inteiro, sem diferenciar maiúsculas", () => {
    expect(splitMentions("oi @ANA tudo bem", names)).toEqual([
      { kind: "text", text: "oi " },
      { kind: "mention", text: "@ANA", name: "ana" },
      { kind: "text", text: " tudo bem" },
    ]);
    expect(mentions("@anabela vem", "ana")).toBe(false);
  });

  it("não conta e-mail nem nome desconhecido", () => {
    expect(splitMentions("ana@empresa.com", names)).toEqual([{ kind: "text", text: "ana@empresa.com" }]);
    expect(splitMentions("@ninguem", names)).toEqual([{ kind: "text", text: "@ninguem" }]);
  });

  it("pontuação depois do nome", () => {
    expect(mentions("@ana, olha", "ana")).toBe(true);
    expect(mentions("fala com @ana.", "ana")).toBe(true);
    expect(mentions("fala com @bruno.s.", "Bruno.S")).toBe(true);
    expect(splitMentions("fala com @ana.", names)).toEqual([
      { kind: "text", text: "fala com " },
      { kind: "mention", text: "@ana", name: "ana" },
      { kind: "text", text: "." },
    ]);
  });

  it("sugere pelo prefixo antes do cursor, sem o próprio nome e até 5 em ordem alfabética", () => {
    expect(suggestNames("oi @an", 6, names, "Bruno.S")).toEqual({ start: 3, names: ["ana", "anabela"] });
    expect(suggestNames("oi @an", 6, names, "ana")).toEqual({ start: 3, names: ["anabela"] });
    expect(suggestNames("oi an", 5, names, "x")).toBeNull();
    expect(suggestNames("a@an", 4, names, "x")).toBeNull();
    expect(suggestNames("oi @zzz", 7, names, "x")).toBeNull();
    expect(suggestNames("@", 1, ["zoe", "carlos", "bia", "ana", "davi", "eva", "fabi"], "carlos")).toEqual({
      start: 0,
      names: ["ana", "bia", "davi", "eva", "fabi"],
    });
  });

  it("com o cursor no meio de um nome, troca o nome inteiro (sem sobrar o resto dele)", () => {
    expect(completeMention("oi @ana tudo", 3, 6, "ana")).toEqual({ text: "oi @ana  tudo", caret: 8 });
    expect(completeMention("@anabela", 0, 3, "ana")).toEqual({ text: "@ana ", caret: 5 });
  });

  it("completa com espaço e põe o cursor depois", () => {
    expect(completeMention("oi @an tudo", 3, 6, "anabela")).toEqual({ text: "oi @anabela  tudo", caret: 12 });
  });
});
