import { describe, expect, it } from "vitest";
import { AI_LOGOS } from "../src/theme/ai-logos";

describe("logos das IAs (#29)", () => {
  it("as três IAs, com as cores do desenho e a origem", () => {
    expect(Object.keys(AI_LOGOS)).toEqual(["claude", "codex", "gemini"]);
    expect(AI_LOGOS.claude.color).toBe("#d97757");
    expect(AI_LOGOS.codex.color).toBe("#111111");
    expect(AI_LOGOS.gemini.color).toBe("#ffffff");
    expect(AI_LOGOS.claude.source).toBe("Simple Icons (CC0)");
    expect(AI_LOGOS.gemini.source).toBe("Simple Icons (CC0)");
    expect(AI_LOGOS.codex.source).toBe("Lobe Icons (MIT)");
  });

  it("cada caminho é só um path SVG", () => {
    for (const [ai, { path }] of Object.entries(AI_LOGOS)) {
      expect(path, ai).toMatch(/^[Mm]/);
      expect(path, ai).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9.,\-\s]+$/);
    }
  });
});
