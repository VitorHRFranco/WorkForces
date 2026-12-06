import { describe, expect, it } from "vitest";
import { cameraFrame, cornerRight, panelInset, topWidth } from "../src/game/camera";

describe("câmera com o painel do terminal", () => {
  it("o painel cobre a direita do canvas; a câmera só desvia se sobrar mapa à vista", () => {
    expect(panelInset(1600, false)).toBe(0);
    expect(panelInset(1600, true)).toBe(772);
    expect(panelInset(1100, true)).toBe(772);
    // Mais estreito, o painel encolhe e deixa 240 px de mapa: a câmera ainda desvia, e o avatar não fica embaixo dele (#10).
    expect(panelInset(1000, true)).toBe(748);
    expect(panelInset(800, true)).toBe(548);
    expect(panelInset(744, true)).toBe(492);
    // Abaixo do piso de 480 px do painel, ele cobre o mapa e a câmera não desvia.
    expect(panelInset(600, true)).toBe(0);
  });

  it("com o painel aberto, o avatar vai para o meio do que sobra e o limite cresce à direita", () => {
    expect(cameraFrame(832, 0, 2)).toEqual({ boundsWidth: 832, offsetX: 0 });
    expect(cameraFrame(832, 772, 2)).toEqual({ boundsWidth: 1218, offsetX: -193 });
  });

  it("a pilha de botões encosta na borda do painel; sem painel, ou numa janela estreita, volta ao canto", () => {
    expect(cornerRight(1600, false)).toBe(12);
    expect(cornerRight(1600, true)).toBe(784);
    expect(cornerRight(500, true)).toBe(12); // o painel cobre tudo: a pilha fica por cima dele, sem sumir da tela
  });

  it("sem espaço para os minis à esquerda do painel, a pilha volta ao canto, por cima dele", () => {
    // 1050 − 772 = 278 px de mapa à vista: a câmera desvia, mas o menu Escritório aberto (5 minis) não caberia ali.
    expect(cornerRight(1050, true)).toBe(12);
    expect(cornerRight(1170, true)).toBe(784); // 398 px: cabem os 5 minis e o botão
  });

  it("os avisos do alto não passam por cima do painel aberto", () => {
    expect(topWidth(1280, false)).toBe(560);
    expect(topWidth(1280, true)).toBe(484); // 1280 − 772 − 24
    expect(topWidth(1000, true)).toBe(228); // o painel encolhido começa em 252 px: os avisos param antes
    expect(topWidth(900, true)).toBe(228);
    expect(topWidth(600, true)).toBe(160); // piso: abaixo disso os avisos passam por baixo do painel
  });
});
