import { describe, expect, it } from "vitest";
import { simplifyPoints } from "../src/board/strokes";

describe("strokes (#119)", () => {
  it("simplificação mantém sempre as pontas e remove pontos quase colineares, garantindo inteiros no quadro", () => {
    // Linha reta horizontal com vários pontos intermediários vira só início e fim.
    const straight = simplifyPoints([10.2, 20.4, 50, 20.8, 90, 20.1, 150.7, 20.3], 2);
    expect(straight).toEqual([10, 20, 151, 20]);

    // Curva com quina grande mantém a quina e as duas pontas.
    const corner = simplifyPoints([0, 0, 50, 1, 100, 0, 100, 50, 100, 100], 2);
    expect(corner.slice(0, 2)).toEqual([0, 0]);
    expect(corner.slice(-2)).toEqual([100, 100]);
    expect(corner).toEqual([0, 0, 100, 0, 100, 100]);

    // Limita coordenadas fora do quadro (0..1600, 0..900).
    expect(simplifyPoints([-50, 9999, 1700, -10], 2)).toEqual([0, 900, 1600, 0]);

    // Ponto único continua com 1 ponto (2 coordenadas).
    expect(simplifyPoints([42.6, 84.2])).toEqual([43, 84]);
    expect(simplifyPoints([])).toEqual([]);
  });
});
