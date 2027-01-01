import type { DeskInfo, OfficeMap, PlayerInfo } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { focusAtDesks } from "../src/game/focus-tag";

const person = (id: number, extra: Partial<PlayerInfo>): [number, PlayerInfo] => [id, { id, name: `p${id}`, x: 0, y: 0, dir: "down", moving: false, ...extra }];
const desk = (id: string, ownerId: number | null): [string, DeskInfo] => [id, { id, ownerId, ownerName: ownerId === null ? null : `p${ownerId}`, closed: true }];
const zone = (id: string, x: number) => ({ id, zone: { x, y: 0, width: 100, height: 100 } });
const map = { desks: [zone("a", 0), zone("b", 100), zone("c", 200)] } as unknown as Pick<OfficeMap, "desks">;

describe("a plaquinha de quem está em foco (#177)", () => {
  it("fica na mesa só com o dono em foco e nela; em outra mesa, fora dela ou só Ocupado, não", () => {
    const focus = { until: null };
    const players = new Map([
      person(1, { status: "busy", focus, x: 50, y: 50 }),
      person(2, { status: "busy", focus, x: 50, y: 50 }),
      person(3, { status: "busy", x: 250, y: 50 }),
    ]);
    const desks = new Map([desk("a", 1), desk("b", 2), desk("c", 3)]);
    expect([...focusAtDesks({ players, desks }, map, (player) => player)]).toEqual([["a", focus]]);
    // O seu lugar vem da cena: o estado só guarda a posição dos outros.
    expect([...focusAtDesks({ players, desks }, map, (player) => (player.id === 2 ? { x: 150, y: 50 } : null))]).toEqual([["b", focus]]);
  });
});
