import { describe, expect, it } from "vitest";
import { cameraCorner, cornerRight, focusBarBesideChat, focusBarCenter, panelInset, screenPanelSpot, topWidth, voiceBarCenter, voiceBarRaised, zoomNoteBesideChat } from "../src/game/camera";

describe("câmera com o painel do terminal", () => {
  it("o painel cobre a direita do canvas; a câmera só desvia se sobrar mapa à vista", () => {
    expect(panelInset(1600, false)).toBe(0);
    expect(panelInset(1600, true)).toBe(772);
    // Mais estreito, o painel encolhe e deixa à esquerda o espaço da pilha de botões: a câmera desvia, e o avatar não fica embaixo dele (#10).
    expect(panelInset(1100, true)).toBe(648);
    expect(panelInset(1000, true)).toBe(548);
    expect(panelInset(800, true)).toBe(492);
    expect(panelInset(744, true)).toBe(492);
    // Abaixo do piso de 480 px do painel, ele cobre o mapa e a câmera não desvia.
    expect(panelInset(600, true)).toBe(0);
  });

  it("o boneco fica sempre no meio do que o painel deixa à vista, também na borda do mapa (#138)", () => {
    const map = { width: 1088, height: 960 };
    const view = { width: 1600, height: 900 };
    expect(cameraCorner(map, view, 0, 2, { x: 500, y: 400 })).toEqual({ x: 100, y: 175 });
    // 828 px à vista com o painel: 207 px do mapa de cada lado do boneco.
    expect(cameraCorner(map, view, 772, 2, { x: 500, y: 400 })).toEqual({ x: 293, y: 175 });
    expect(cameraCorner(map, view, 0, 2, { x: 40, y: 30 })).toEqual({ x: -360, y: -195 });
    expect(cameraCorner(map, view, 772, 2, { x: 1088, y: 960 })).toEqual({ x: 881, y: 735 });
    // Também quando o mapa inteiro caberia na tela.
    expect(cameraCorner(map, view, 0, 0.5, { x: 40, y: 30 })).toEqual({ x: -1560, y: -870 });
  });

  it("arrastando, o meio da tela não sai do mapa (#138)", () => {
    const map = { width: 1088, height: 480 };
    const view = { width: 1000, height: 600 };
    expect(cameraCorner(map, view, 0, 2, { x: -300, y: -1 })).toEqual({ x: -250, y: -150 });
    expect(cameraCorner(map, view, 0, 2, { x: 5000, y: 481 })).toEqual({ x: 838, y: 330 });
  });

  it("a pilha de botões encosta na borda do painel; sem painel, ou numa janela estreita, volta ao canto", () => {
    expect(cornerRight(1600, false)).toBe(12);
    expect(cornerRight(1600, true)).toBe(784);
    expect(cornerRight(500, true)).toBe(12); // o painel cobre tudo: a pilha fica por cima dele, sem sumir da tela
  });

  it("o painel encolhe para a pilha caber à esquerda dele, com o menu aberto: botões ao lado, terminal à direita", () => {
    // 1030: o painel fica com 566 px e sobram 440 px à esquerda dele para o botão e os minis.
    expect(cornerRight(1030, true)).toBe(590);
    expect(cornerRight(1050, true)).toBe(610);
    expect(cornerRight(1230, true)).toBe(784);
    // Abaixo de 944 px o painel já está no mínimo (480): aí a pilha volta ao canto, por cima dele.
    expect(cornerRight(940, true)).toBe(12);
  });

  it("a barrinha da voz fica no meio do mapa à vista e desvia da pilha aberta e do chat (#89)", () => {
    expect(voiceBarCenter(1600, false, false)).toBe(800);
    expect(voiceBarCenter(1600, true, false)).toBeLessThan((1600 - 772) / 2 + 1);
    // Barra de 128 px: a borda direita não entra na fileira do menu (440 px da borda, com os seis botões de quem decora, #127).
    expect(voiceBarCenter(800, false, true) + 64).toBeLessThanOrEqual(800 - 440);
    expect(voiceBarCenter(600, false, true) - 64).toBeGreaterThanOrEqual(80);
    expect(voiceBarCenter(400, true, true) - 64).toBeGreaterThanOrEqual(80);
  });

  it("com o botão da tela (#118), a barrinha mais larga continua longe do chat e dos menus", () => {
    expect(voiceBarCenter(800, false, true, true) + 85).toBeLessThanOrEqual(800 - 440);
    expect(voiceBarCenter(800, true, false, true) - 85).toBeGreaterThanOrEqual(80);
    expect(voiceBarCenter(800, true, false, true) + 85).toBeLessThanOrEqual(800 - 492);
  });

  it("sem espaço ao lado do menu aberto, a barrinha da voz sobe em vez de cobrir o botão do status (#177)", () => {
    // Com o painel do terminal, em 1360 os minis começam em 148, e a barrinha iria de 80 a 262.
    expect(voiceBarRaised(1360, true, true, true)).toBe(true);
    expect(voiceBarRaised(1360, true, false, true)).toBe(false);
    expect(voiceBarRaised(1600, true, true, true)).toBe(false);
    expect(voiceBarRaised(960, false, true, true)).toBe(false);
    // Em cima da fileira, ela volta ao meio do mapa à vista.
    expect(voiceBarCenter(1360, true, true, true)).toBe(voiceBarCenter(1360, true, false, true));
  });

  it("a plaquinha do zoom (#138) só fica ao lado do chat aberto se couber antes do painel do terminal", () => {
    expect(zoomNoteBesideChat(800, false)).toBe(true);
    expect(zoomNoteBesideChat(1600, true)).toBe(true);
    // O painel começa em 392 (960) e em 508 (1280), e a plaquinha vai de 430 a 500.
    expect(zoomNoteBesideChat(960, true)).toBe(false);
    expect(zoomNoteBesideChat(1280, true)).toBe(true);
    expect(zoomNoteBesideChat(480, false)).toBe(false);
  });

  it("a barrinha do foco (#177), mais larga que a da voz, não encosta na pilha de botões", () => {
    expect(focusBarCenter(1600, false, 800)).toBe(800);
    // Com o painel em 1000 e em 1100, a pilha começa em 376; abaixo disso ela passa por cima do painel, que começa em 408 (900).
    for (const width of [1000, 1100]) expect(focusBarCenter(width, true, voiceBarCenter(width, true, false, true)) + 160).toBeLessThanOrEqual(376);
    expect(focusBarCenter(900, true, voiceBarCenter(900, true, false, true)) + 160).toBeLessThanOrEqual(408);
    expect(focusBarCenter(400, true, 171) - 160).toBeGreaterThanOrEqual(0);
  });

  it("com o chat aberto, a barrinha do foco (#177) fica ao lado dele se couber antes da pilha e do painel", () => {
    // Ao lado do chat, ela vai de 440 a 760; a pilha de botões ocupa os 76 px da direita.
    expect(focusBarBesideChat(840, false)).toBe(true);
    expect(focusBarBesideChat(830, false)).toBe(false);
    expect(focusBarBesideChat(1280, true)).toBe(false);
    expect(focusBarBesideChat(1700, true)).toBe(true);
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
    expect(topWidth(1000, true)).toBe(428); // o painel encolhido começa em 452 px: os avisos param antes
    expect(topWidth(900, true)).toBe(384);
    expect(topWidth(600, true)).toBe(160); // piso: abaixo disso os avisos passam por baixo do painel
  });
});
