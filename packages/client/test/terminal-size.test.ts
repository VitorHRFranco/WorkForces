import { describe, expect, it } from "vitest";
import { fontSizeFor } from "../src/terminal/terminal-size";

describe("o tamanho da letra do terminal", () => {
  it("com a altura de linha da JetBrains Mono (1,32), todas as linhas cabem", () => {
    // Um agente 120×50 no painel da janela padrão (uns 553 px de altura útil): nenhuma linha some embaixo.
    const size = fontSizeFor(728, 553, 120, 50, 1.32);
    expect(size * 1.32 * 50).toBeLessThanOrEqual(553);
  });

  it("fica entre 8 e 16", () => {
    expect(fontSizeFor(5000, 5000, 80, 24, 1.32)).toBe(16);
    expect(fontSizeFor(100, 100, 200, 100, 1.32)).toBe(8);
  });
});
