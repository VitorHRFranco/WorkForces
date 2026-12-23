import type { ServerToClient } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import { OfficeState } from "../src/office/office-state";
import { gainBetween, voiceMark } from "../src/voice";

describe("o volume entre duas pessoas (#89)", () => {
  const map = { rooms: [{ id: "reuniao", name: "Sala", zone: { x: 500, y: 400, width: 200, height: 100 } }], desks: [{ id: "mesa-1", zone: { x: 0, y: 0, width: 100, height: 100 }, slots: [] }] };
  it("cai com a distância, some longe, e a parede da sala isola os dois lados", () => {
    expect(gainBetween(map, null, { x: 0, y: 0 }, { x: 50, y: 0 })).toBe(1);
    const middle = gainBetween(map, null, { x: 0, y: 0 }, { x: 160, y: 0 });
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(1);
    expect(gainBetween(map, null, { x: 0, y: 0 }, { x: 300, y: 0 })).toBe(0);
    expect(gainBetween(map, null, { x: 490, y: 450 }, { x: 510, y: 450 })).toBe(0);
    expect(gainBetween(map, null, { x: 510, y: 450 }, { x: 490, y: 450 })).toBe(0);
    expect(gainBetween(map, null, { x: 505, y: 405 }, { x: 695, y: 495 })).toBe(1);
  });
});

describe("o volume com a bolha da mesa (#109)", () => {
  it("vale a regra do servidor quando ele a anuncia; sem ela, só a distância", () => {
    const map = { rooms: [], desks: [{ id: "mesa-1", zone: { x: 0, y: 0, width: 100, height: 100 }, slots: [] }] };
    const desks = new Map([["mesa-1", { ownerId: 1, closed: true }]]);
    expect(gainBetween(map, desks, { x: 50, y: 50 }, { x: 50, y: 110 })).toBe(0);
    expect(gainBetween(map, null, { x: 50, y: 50 }, { x: 50, y: 110 })).toBe(1);
  });
});

describe("a marca ao lado do nome (#89)", () => {
  it("sem ouvir vale mais que mutado, e mutado mais que falando; sem voz, nada", () => {
    expect(voiceMark(undefined, true)).toBeNull();
    expect(voiceMark({ hearing: false, mic: false }, true)).toBe("deaf");
    expect(voiceMark({ hearing: true, mic: false }, true)).toBe("muted");
    expect(voiceMark({ hearing: true, mic: true }, true)).toBe("speaking");
    expect(voiceMark({ hearing: true, mic: true }, false)).toBeNull();
  });

  it("o estado guarda o dos outros, pela mensagem, e o seu, na hora", () => {
    const state = new OfficeState();
    const person = (id: number, name: string) => ({ id, name, x: 0, y: 0, dir: "down" as const, moving: false });
    const welcome: ServerToClient = {
      type: "welcome", protocol: 2, me: { id: 1, name: "ana", isAdmin: true, isOwner: false, deskId: null },
      players: [person(1, "ana"), person(2, "bia")], agents: [], desks: [], chat: [],
    };
    state.apply(welcome);
    state.apply({ type: "playerVoice", playerId: 2, state: { hearing: true, mic: false } });
    expect(state.players.get(2)?.voice).toEqual({ hearing: true, mic: false });
    const changed = vi.fn();
    state.subscribe(changed);
    state.setMyVoice({ hearing: false, mic: false });
    state.setMyVoice({ hearing: false, mic: false });
    expect(state.players.get(1)?.voice).toEqual({ hearing: false, mic: false });
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
