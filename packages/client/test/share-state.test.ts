import { describe, expect, it } from "vitest";
import { allowRow, nextAllowed, whoCanType } from "../src/office/share-state";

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

describe("a fileira de \"Permitir uso de IA\"", () => {
  it("mostra quem está na mesa agora, menos o dono, e todos começam sem permissão", () => {
    expect(allowRow([1, 2, 3], null, 1)).toEqual([
      { id: 2, allowed: false },
      { id: 3, allowed: false },
    ]);
  });

  it("quem pode usar aparece verde, e também quando já saiu da lista de quem assiste (o dono ainda pode tirar)", () => {
    expect(allowRow([2, 3], 3, 1)).toEqual([
      { id: 2, allowed: false },
      { id: 3, allowed: true },
    ]);
    expect(allowRow([2], 4, 1)).toEqual([
      { id: 2, allowed: false },
      { id: 4, allowed: true },
    ]);
  });

  it("clicar em quem está vermelho libera só essa pessoa; clicar em quem está verde tira", () => {
    expect(nextAllowed(2, null)).toBe(2);
    expect(nextAllowed(3, 2)).toBe(3);
    expect(nextAllowed(2, 2)).toBeNull();
  });
});
