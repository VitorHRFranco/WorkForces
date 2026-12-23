import type { DeskInfo, PlayerInfo } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { deskNotes } from "../src/game/desk-note";

const person = (id: number, extra: Partial<PlayerInfo>): [number, PlayerInfo] => [id, { id, name: `p${id}`, x: 0, y: 0, dir: "down", moving: false, ...extra }];
const desk = (id: string, ownerId: number | null): [string, DeskInfo] => [id, { id, ownerId, ownerName: ownerId === null ? null : `p${ownerId}`, closed: false }];

describe("o recado na mesa (#105)", () => {
  it("só com o dono presente, em Ausente ou Ocupado, e com recado", () => {
    const players = new Map([
      person(1, { status: "away", statusNote: "almoço" }),
      person(2, { status: "busy", statusNote: "reunião" }),
      person(3, { status: "available", statusNote: "guardado" }),
      person(4, { statusNote: "servidor antigo" }),
      person(5, { status: "away" }),
      person(6, { status: "away", statusNote: "sem mesa" }),
    ]);
    const desks = new Map([desk("a", 1), desk("b", 2), desk("c", 3), desk("d", 4), desk("e", 5), desk("f", 99), desk("g", null)]);
    expect([...deskNotes({ players, desks })]).toEqual([["a", "almoço"], ["b", "reunião"]]);
  });
});
