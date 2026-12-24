import { describe, expect, it } from "vitest";
import { erasesAny, redundantStrokes, strokePath, strokeWidth, type BoardStroke } from "../src/index.js";

const pen = (id: number, points: number[], size: BoardStroke["size"] = 2): BoardStroke => ({ id, color: "preto", size, points });
const eraser = (id: number, points: number[], size: BoardStroke["size"] = 2): BoardStroke => ({ id, color: "borracha", size, points });
const none = new Set<number>();

describe("tamanhos e borracha do quadro (#119)", () => {
  it("quatro tamanhos crescentes, e a borracha sempre maior que a caneta do mesmo tamanho", () => {
    for (const size of [1, 2, 3, 4] as const) {
      expect(strokeWidth("borracha", size)).toBeGreaterThan(strokeWidth("azul", size));
      if (size > 1) expect(strokeWidth("azul", size)).toBeGreaterThan(strokeWidth("azul", (size - 1) as 1));
    }
  });

  it("a curva começa e termina nas pontas do traço, sem buracos", () => {
    const path = strokePath([0, 0, 100, 0, 100, 100]);
    expect(path.slice(0, 2)).toEqual([0, 0]);
    expect(path.slice(-2)).toEqual([100, 100]);
    for (let i = 2; i < path.length; i += 2) expect(Math.hypot(path[i]! - path[i - 2]!, path[i + 1]! - path[i - 1]!)).toBeLessThan(9);
  });

  it("a borracha apaga só onde encosta", () => {
    expect(erasesAny(eraser(2, [50, 0, 50, 100]), [pen(1, [0, 50, 100, 50])])).toBe(true);
    expect(erasesAny(eraser(2, [500, 0, 500, 100]), [pen(1, [0, 50, 100, 50])])).toBe(false);
  });

  it("sai só o que não muda o desenho: traço todo coberto e a borracha que não apaga mais nada", () => {
    const line = pen(1, [100, 100, 200, 100]);
    expect(redundantStrokes([line, eraser(2, [90, 100, 210, 100])], none)).toEqual([1, 2]);
    // Cortado ao meio: os dois ficam.
    expect(redundantStrokes([line, eraser(2, [150, 50, 150, 150])], none)).toEqual([]);
    // Coberto por duas borrachas, cada uma numa metade.
    expect(redundantStrokes([line, eraser(2, [80, 100, 155, 100]), eraser(3, [145, 100, 220, 100])], none)).toEqual([1, 2, 3]);
    // Desenhado depois da borracha: aparece, e fica; a borracha não apagava nada.
    expect(redundantStrokes([eraser(2, [90, 100, 210, 100]), pen(3, [100, 100, 200, 100])], none)).toEqual([2]);
    // Ainda sendo desenhado: ninguém mexe.
    expect(redundantStrokes([line, eraser(2, [90, 100, 210, 100])], new Set([1]))).toEqual([]);
    // Caneta mais larga que a borracha nunca some por inteiro.
    expect(redundantStrokes([pen(1, [100, 100, 200, 100], 4), eraser(2, [90, 100, 210, 100], 1)], none)).toEqual([]);
  });
});
