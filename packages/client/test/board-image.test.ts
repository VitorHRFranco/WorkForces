import { describe, expect, it } from "vitest";
import { EXPORT_HEIGHT, EXPORT_WIDTH, fitNoteText, wrapNoteLines } from "../src/board/board-image";

describe("board-image (#119)", () => {
  const monoMeasure = (fontSize: number, text: string) => Array.from(text).length * (fontSize * 0.52);

  it("dimensões do PNG exportado são 3200×1800", () => {
    expect(EXPORT_WIDTH).toBe(3200);
    expect(EXPORT_HEIGHT).toBe(1800);
  });

  it("quebra linhas respeitando \\n e palavras muito longas sem estourar a largura", () => {
    const lines = wrapNoteLines("oi mundo\n" + "a".repeat(30), 100, (s) => monoMeasure(20, s));
    expect(lines[0]).toBe("oi mundo");
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const line of lines) expect(monoMeasure(20, line)).toBeLessThanOrEqual(100);
  });

  it("diminui o tamanho da fonte quando o texto tem 200 letras para caber dentro do post-it", () => {
    const longText = "Palavra longa de teste para conferir que o texto cabe no papel sem vazar. ".repeat(3).slice(0, 200);
    const shortFit = fitNoteText("Oi", 336, 320, monoMeasure);
    const longFit = fitNoteText(longText, 336, 320, monoMeasure);
    expect(longFit.fontSize).toBeLessThan(shortFit.fontSize);
    expect(longFit.lines.length * longFit.lineHeight).toBeLessThanOrEqual(320);
  });
});
