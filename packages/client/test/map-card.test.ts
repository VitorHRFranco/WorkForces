import { describe, expect, it } from "vitest";
import { cardSpot } from "../src/office/map-card";

describe("onde o cartão de algo do mapa fica (#125, #150)", () => {
  const stage = { width: 1000, height: 700 };
  const card = { width: 260, height: 80 };
  const device = (x: number, y: number) => ({ x0: x, y0: y, x1: x + 96, y1: y + 68 });

  it("em cima do aparelho, com a ponta no meio dele", () => {
    expect(cardSpot(device(400, 300), card, stage)).toEqual({ left: 318, top: 208, tip: 130, below: false });
  });

  it("sem espaço em cima, embaixo", () => {
    expect(cardSpot(device(400, 60), card, stage)).toEqual({ left: 318, top: 140, tip: 130, below: true });
  });

  it("perto da borda, não sai da tela, e a ponta continua no aparelho", () => {
    expect(cardSpot(device(0, 300), card, stage)).toEqual({ left: 8, top: 208, tip: 40, below: false });
    expect(cardSpot(device(900, 300), card, stage)).toEqual({ left: 732, top: 208, tip: 216, below: false });
    // Com o aparelho fora da tela, a ponta para no canto arredondado.
    expect(cardSpot(device(-300, 300), card, stage)).toMatchObject({ left: 8, tip: 20 });
  });

  it("alto demais para os dois lados, fica inteiro na tela e sem ponta (#176)", () => {
    expect(cardSpot(device(400, 300), { width: 318, height: 420 }, stage)).toMatchObject({ top: 272, tip: null, below: true });
    expect(cardSpot(device(400, 300), { width: 318, height: 690 }, stage)).toMatchObject({ top: 8, tip: null });
    expect(cardSpot(device(400, 100), { width: 318, height: 420 }, stage)).toMatchObject({ top: 180, tip: 159, below: true });
  });
});
