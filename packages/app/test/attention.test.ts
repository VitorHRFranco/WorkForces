import { describe, expect, it } from "vitest";
import { AttentionGate } from "../src/agents/attention.js";

describe("AttentionGate: uma notificação por mudança, sem rajada (#72)", () => {
  it("o primeiro done avisa; outro done em 10 s não; em 31 s sim; waiting logo depois avisa; null apaga", () => {
    const gate = new AttentionGate();
    expect(gate.decide("a", "done", 0)).toBe("notify");
    expect(gate.decide("a", null, 1_000)).toBe("clear");
    expect(gate.decide("a", "done", 10_000)).toBe("silent");
    expect(gate.decide("a", "done", 41_000)).toBe("notify");
    expect(gate.decide("a", "waiting", 42_000)).toBe("notify");
    expect(gate.decide("b", "done", 42_000)).toBe("notify");
  });
});
