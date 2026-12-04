import { describe, expect, it } from "vitest";
import { nextFocusIndex } from "../src/office/focus-trap";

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
