import { describe, expect, it } from "vitest";
import { aiOf, dotState, stateText, tabLabel } from "../src/office/panel-state";
import { setLang } from "../src/i18n";

// Os textos esperados aqui estão em português.
setLang("pt-BR");

describe("a bolinha de estado dos agentes", () => {
  it("trabalhando, parado ou reconectando, nos dois formatos (escritório e canal local)", () => {
    expect(dotState({ connected: true, status: "working" })).toBe("working");
    expect(dotState({ connected: false, status: "working" })).toBe("offline");
    expect(dotState({ state: "idle" })).toBe("idle");
    expect(dotState({ state: "working" })).toBe("working");
  });

  it("o texto por extenso", () => {
    expect(stateText("working")).toBe("trabalhando");
    expect(stateText("idle")).toBe("parado");
    expect(stateText("offline")).toBe("reconectando…");
  });

  it("a IA do agente; de uma ponte antiga, que não diz, é Claude (#9)", () => {
    expect(aiOf({ ai: "codex" })).toBe("codex");
    expect(aiOf({})).toBe("claude");
  });

  it("o nome da aba diz o estado (o leitor de tela não lê a bolinha)", () => {
    expect(tabLabel("loja", "working")).toBe("loja, trabalhando");
    expect(tabLabel("site", "offline")).toBe("site, reconectando…");
  });
});
