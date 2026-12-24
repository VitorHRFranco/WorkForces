import { describe, expect, it } from "vitest";
import { findStrokeAt, findStrokesCrossing, simplifyPoints } from "../src/board/strokes";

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

  it("borracha acha o traço certo entre dois próximos e prefere o mais próximo", () => {
    const s1 = { id: 1, color: "preto" as const, points: [100, 100, 200, 100] };
    const s2 = { id: 2, color: "azul" as const, points: [100, 118, 200, 118] };

    expect(findStrokeAt([s1, s2], 150, 103, 16)?.id).toBe(1);
    expect(findStrokeAt([s1, s2], 150, 116, 16)?.id).toBe(2);
    expect(findStrokeAt([s1, s2], 150, 200, 16)).toBeNull();

    // Ponto único (clique da caneta).
    const dot = { id: 3, color: "verde" as const, points: [300, 300] };
    expect(findStrokeAt([dot], 305, 305, 10)?.id).toBe(3);
    expect(findStrokeAt([dot], 320, 320, 10)).toBeNull();
  });

  it("borracha rápida cruza todos os 50 traços no caminho de um segmento longo", () => {
    const strokes = Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      color: "preto" as const,
      points: [100 + i * 20, 50, 100 + i * 20, 250],
    }));
    const hits = findStrokesCrossing(strokes, 90, 150, 1100, 150, 10);
    expect(hits).toHaveLength(50);
  });
});
