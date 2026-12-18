import { describe, expect, it } from "vitest";
import { fontSizeFor, MAX_FONT_SIZE, terminalArea } from "../src/terminal/terminal-size";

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
    expect(terminalArea({ panelWidth: 760, stageHeight: 900, panelHeight: 400, hostHeight: 200 }).width).toBe(760 - 32 - 18);
  });

  it("a altura não depende da altura atual do painel: o painel encolhe sem a letra encolher junto", () => {
    const tall = terminalArea({ panelWidth: 760, stageHeight: 900, panelHeight: 876, hostHeight: 700 });
    const short = terminalArea({ panelWidth: 760, stageHeight: 900, panelHeight: 476, hostHeight: 300 });
    expect(short.height).toBe(tall.height);
    // Palco menos as margens do painel (12 + 12), o resto do painel (cabeçalho, abas, margem de baixo) e a moldura da caixa.
    expect(tall.height).toBe(900 - 24 - (876 - 700) - 18);
  });
});
