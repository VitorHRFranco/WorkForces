import { describe, expect, it } from "vitest";
import { cameraFrame, cornerRight, panelInset, screenPanelSpot, topWidth, voiceBarCenter } from "../src/game/camera";

describe("câmera com o painel do terminal", () => {
  it("o painel cobre a direita do canvas; a câmera só desvia se sobrar mapa à vista", () => {
    expect(panelInset(1600, false)).toBe(0);
    expect(panelInset(1600, true)).toBe(772);
    // Mais estreito, o painel encolhe e deixa à esquerda o espaço da pilha de botões: a câmera desvia, e o avatar não fica embaixo dele (#10).
    expect(panelInset(1100, true)).toBe(708);
    expect(panelInset(1000, true)).toBe(608);
    expect(panelInset(800, true)).toBe(492);
    expect(panelInset(744, true)).toBe(492);
    // Abaixo do piso de 480 px do painel, ele cobre o mapa e a câmera não desvia.
    expect(panelInset(600, true)).toBe(0);
  });

  it("com o painel aberto, o avatar vai para o meio do que sobra e o limite cresce à direita", () => {
    const map = { width: 832, height: 480 };
    expect(cameraFrame(map, { width: 1600, height: 900 }, 0, 2)).toEqual({ x: 0, y: 0, width: 832, height: 480, offsetX: 0 });
    expect(cameraFrame(map, { width: 1600, height: 900 }, 772, 2)).toEqual({ x: 0, y: 0, width: 1218, height: 480, offsetX: -193 });
  });

  it("o mapa que cabe à vista fica no meio, em cada eixo, também com o painel aberto (#138)", () => {
    const map = { width: 1088, height: 480 };
    const view = { width: 1900, height: 1000 };
    // De longe: sobra dos quatro lados.
    expect(cameraFrame(map, view, 0, 1)).toEqual({ x: -406, y: -260, width: 1900, height: 1000, offsetX: 0 });
    // No tamanho normal, a janela alta mostra o mapa inteiro só na altura.
    expect(cameraFrame(map, view, 0, 2)).toEqual({ x: 0, y: -10, width: 1088, height: 500, offsetX: 0 });
    // Com o painel, o meio é o do que sobra à esquerda dele.
    const frame = cameraFrame(map, view, 772, 1);
    expect(frame.x + (view.width - 772) / 2).toBe(map.width / 2);
    expect(frame.width).toBe(view.width);
  });

  it("a pilha de botões encosta na borda do painel; sem painel, ou numa janela estreita, volta ao canto", () => {
    expect(cornerRight(1600, false)).toBe(12);
    expect(cornerRight(1600, true)).toBe(784);
    expect(cornerRight(500, true)).toBe(12); // o painel cobre tudo: a pilha fica por cima dele, sem sumir da tela
  });

  it("o painel encolhe para a pilha caber à esquerda dele, com o menu aberto: botões ao lado, terminal à direita", () => {
    // 1030: o painel fica com 626 px e sobram 380 px à esquerda dele para o botão e os minis.
    expect(cornerRight(1030, true)).toBe(650);
    expect(cornerRight(1050, true)).toBe(670);
    expect(cornerRight(1170, true)).toBe(784);
    // Abaixo de 884 px o painel já está no mínimo (480): aí a pilha volta ao canto, por cima dele.
    expect(cornerRight(880, true)).toBe(12);
  });

  it("a barrinha da voz fica no meio do mapa à vista e desvia da pilha aberta e do chat (#89)", () => {
    expect(voiceBarCenter(1600, false, false)).toBe(800);
    expect(voiceBarCenter(1600, true, false)).toBeLessThan((1600 - 772) / 2 + 1);
    // Barra de 128 px: a borda direita não entra na fileira do menu (380 px da borda).
    expect(voiceBarCenter(800, false, true) + 64).toBeLessThanOrEqual(800 - 380);
    expect(voiceBarCenter(600, false, true) - 64).toBeGreaterThanOrEqual(80);
    expect(voiceBarCenter(400, true, true) - 64).toBeGreaterThanOrEqual(80);
  });

  it("com o botão da tela (#118), a barrinha mais larga continua longe do chat e dos menus", () => {
    expect(voiceBarCenter(800, false, true, true) + 85).toBeLessThanOrEqual(800 - 380);
    expect(voiceBarCenter(800, true, false, true) - 85).toBeGreaterThanOrEqual(80);
    expect(voiceBarCenter(800, true, false, true) + 85).toBeLessThanOrEqual(800 - 492);
  });

  it("o quadro da tela (#118) tem um quarto da largura e fica no alto do mapa à vista; sem espaço ao lado dos avisos, embaixo deles", () => {
    expect(screenPanelSpot(1280, false)).toEqual({ right: 12, width: 320, beside: true });
    expect(screenPanelSpot(800, false)).toEqual({ right: 12, width: 240, beside: true });
    expect(screenPanelSpot(2560, false)).toEqual({ right: 12, width: 420, beside: true });
    expect(screenPanelSpot(1600, true)).toEqual({ right: 784, width: 400, beside: true });
    expect(screenPanelSpot(1040, true)).toMatchObject({ width: 260, beside: false });
    expect(screenPanelSpot(800, true)).toMatchObject({ width: 240, beside: false });
  });

  it("os avisos do alto não passam por cima do painel aberto", () => {
    expect(topWidth(1280, false)).toBe(560);
    expect(topWidth(1280, true)).toBe(484); // 1280 − 772 − 24
    expect(topWidth(1000, true)).toBe(368); // o painel encolhido começa em 392 px: os avisos param antes
    expect(topWidth(900, true)).toBe(368);
    expect(topWidth(600, true)).toBe(160); // piso: abaixo disso os avisos passam por baixo do painel
  });
});
