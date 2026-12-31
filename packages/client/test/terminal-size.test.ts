import { describe, expect, it } from "vitest";
import { fitScale, fontSizeFor, gpuLetterSpacing, MAX_FONT_SIZE, terminalArea } from "../src/terminal/terminal-size";

describe("o tamanho da letra do terminal", () => {
  it("com a altura de linha da JetBrains Mono (1,32), todas as linhas cabem", () => {
    // Um agente 120×50 no painel da janela padrão (uns 553 px de altura útil): nenhuma linha some embaixo.
    const size = fontSizeFor(728, 553, 120, 50, 1.32);
    expect(size * 1.32 * 50).toBeLessThanOrEqual(553);
  });

  it("fica entre 8 e o máximo", () => {
    expect(fontSizeFor(5000, 5000, 80, 24, 1.32)).toBe(MAX_FONT_SIZE);
    expect(fontSizeFor(100, 100, 200, 100, 1.32)).toBe(8);
  });

  it("um terminal estreito (64 colunas) enche a largura do painel, em vez de parar em 16 px", () => {
    const size = fontSizeFor(724, 2000, 64, 20, 1.32);
    expect(size).toBeGreaterThan(16);
    expect(size * 0.6 * 64).toBeLessThanOrEqual(724);
    expect(size * 0.6 * 64).toBeGreaterThan(724 - 0.6 * 64);
  });
});

describe("o espaço que o terminal pode ocupar", () => {
  it("a largura é a do painel menos as margens e a moldura da caixa", () => {
    expect(terminalArea({ panelWidth: 760, stageHeight: 900, hostTop: 200 }).width).toBe(760 - 16 - 14);
  });

  it("a altura vai de onde a caixa começa até o fim do palco: não depende da altura atual do painel, que pode estar no limite", () => {
    // Palco menos as margens do painel (12 + 12), o que vem antes da caixa, a margem de baixo (8), a borda (1) e a moldura.
    expect(terminalArea({ panelWidth: 760, stageHeight: 560, hostTop: 263 }).height).toBe(560 - 24 - 263 - 8 - 1 - 14);
  });

  it("os terminais mais comuns enchem o painel: 120 colunas no painel largo e 90 na janela média, com 6 px por letra", () => {
    // O painel tem 1 px de borda de cada lado.
    expect(terminalArea({ panelWidth: 760 - 2, stageHeight: 900, hostTop: 120 }).width).toBeGreaterThanOrEqual(120 * 6);
    expect(terminalArea({ panelWidth: 576 - 2, stageHeight: 780, hostTop: 120 }).width).toBeGreaterThanOrEqual(90 * 6);
  });
});

describe("a grade que não cabe nem com a letra mínima", () => {
  it("encolhe para caber no espaço, nas duas direções", () => {
    expect(fitScale({ width: 1000, height: 400 }, { width: 500, height: 400 })).toBe(0.5);
    expect(fitScale({ width: 400, height: 800 }, { width: 500, height: 400 })).toBe(0.5);
  });

  it("nunca aumenta além do tamanho desenhado", () => {
    expect(fitScale({ width: 300, height: 200 }, { width: 500, height: 400 })).toBe(1);
  });

  it("sem espaço medido ainda, não some", () => {
    expect(fitScale({ width: 300, height: 200 }, { width: 0, height: 0 })).toBe(1);
  });
});

describe("gpuLetterSpacing (#94)", () => {
  it("devolve o pixel que a GPU tira quando ele aproxima da largura da fonte", () => {
    expect(gpuLetterSpacing(8, 100, 510, 1)).toBe(1); // 4,8 px: 5 em vez de 4
    expect(gpuLetterSpacing(14, 80, 700, 1)).toBe(0); // 8,4 px: 8 já é o mais perto
    expect(gpuLetterSpacing(10, 80, 700, 1)).toBe(0); // 6 px exatos
    expect(gpuLetterSpacing(8, 100, 510, 1.5)).toBe(0); // 7,2 px da tela: 7
  });

  it("não passa da largura do painel", () => {
    expect(gpuLetterSpacing(8, 100, 490, 1)).toBe(0);
  });
});
