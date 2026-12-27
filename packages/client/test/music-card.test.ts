import { describe, expect, it } from "vitest";
import { cardNote } from "../src/office/music-card";

describe("a linha de baixo do cartão da música (#125)", () => {
  it("diz por que a pessoa não a ouve: primeiro a música desligada, depois todos mutados", () => {
    expect(cardNote({ on: true, hearing: true })).toBeNull();
    expect(cardNote({ on: false, hearing: true })).toBe("off");
    expect(cardNote({ on: true, hearing: false })).toBe("deaf");
    expect(cardNote({ on: false, hearing: false })).toBe("off");
  });
});
