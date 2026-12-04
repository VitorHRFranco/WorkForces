import { describe, expect, it } from "vitest";
import { aiOf, dotState, stateText } from "../src/office/panel-state";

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

  it("todo agente é Claude até a #9", () => {
    expect(aiOf({})).toBe("claude");
  });
});
