import { describe, expect, it } from "vitest";
import { cardNote, cardSpot } from "../src/office/music-card";

describe("a linha de baixo do cartão da música (#125)", () => {
  it("diz por que a pessoa não a ouve: primeiro a música desligada, depois todos mutados", () => {
    expect(cardNote({ on: true, hearing: true })).toBeNull();
    expect(cardNote({ on: false, hearing: true })).toBe("off");
    expect(cardNote({ on: true, hearing: false })).toBe("deaf");
    expect(cardNote({ on: false, hearing: false })).toBe("off");
  });
});

describe("onde o cartão da música fica (#125)", () => {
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
});
