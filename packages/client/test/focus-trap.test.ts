import { describe, expect, it } from "vitest";
import { nextFocusIndex, ownsArrows } from "../src/office/focus-trap";

describe("o Tab gira dentro do modal", () => {
  it("do último volta ao primeiro, e do primeiro (com Shift) ao último", () => {
    expect(nextFocusIndex(3, 2, false)).toBe(0);
    expect(nextFocusIndex(3, 0, true)).toBe(2);
  });

  it("no meio, anda um", () => {
    expect(nextFocusIndex(3, 1, false)).toBe(2);
    expect(nextFocusIndex(3, 1, true)).toBe(0);
  });

  it("com o foco fora do modal, entra pelo primeiro (ou pelo último, de trás)", () => {
    expect(nextFocusIndex(3, -1, false)).toBe(0);
    expect(nextFocusIndex(3, -1, true)).toBe(2);
  });
});

describe("quem usa as setas para cima e para baixo (#117)", () => {
  it.each(["text", "number", "range", "radio", "color", "password"])("o campo %s fica com elas", (type) => {
    expect(ownsArrows({ tagName: "INPUT", type })).toBe(true);
  });

  it("lista, área de texto e texto editável também", () => {
    expect(ownsArrows({ tagName: "SELECT" })).toBe(true);
    expect(ownsArrows({ tagName: "TEXTAREA" })).toBe(true);
    expect(ownsArrows({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("botão, link, caixa de marcar e nada em foco deixam as setas andarem", () => {
    expect(ownsArrows({ tagName: "BUTTON", type: "button" })).toBe(false);
    expect(ownsArrows({ tagName: "A" })).toBe(false);
    expect(ownsArrows({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(ownsArrows(null)).toBe(false);
  });
});
