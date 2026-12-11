import { describe, expect, it } from "vitest";
import { whoCanType } from "../src/office/share-state";

describe("whoCanType (#73)", () => {
  it("a ponte manda: se ela aceita alguém, o dono vê e pode tirar, mesmo que o servidor diga ninguém", () => {
    expect(whoCanType(null, 7)).toBe(7);
    expect(whoCanType(undefined, 7)).toBe(7);
  });

  it("ponte sem ninguém (ou antiga): vale o que o servidor diz", () => {
    expect(whoCanType(7, null)).toBe(7);
    expect(whoCanType(7, undefined)).toBe(7);
    expect(whoCanType(null, null)).toBeNull();
    expect(whoCanType(undefined, undefined)).toBeNull();
  });
});
