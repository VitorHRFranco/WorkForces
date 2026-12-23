import { FEATURE_NUDGE, type PlayerStatus } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { nudgeTarget } from "../src/game/person-click";

const person = (id: number, y: number, extra: { me?: boolean; status?: PlayerStatus } = {}) => ({ id, x: 100, y, me: false, status: "available" as PlayerStatus, ...extra });
const mouse = { x: 100, y: 180 };
const on = [FEATURE_NUDGE];

describe("nudgeTarget (#110)", () => {
  it("quem está sob o mouse, Disponível ou Ausente", () => {
    expect(nudgeTarget([person(2, 200)], mouse, null, on)).toBe(2);
    expect(nudgeTarget([person(2, 200, { status: "away" })], mouse, null, on)).toBe(2);
    expect(nudgeTarget([person(2, 200)], { x: 300, y: 180 }, null, on)).toBeNull();
    expect(nudgeTarget([person(2, 200)], null, null, on)).toBeNull();
  });
  it("nunca você, quem está Ocupado, nem num servidor antigo", () => {
    expect(nudgeTarget([person(1, 200, { me: true })], mouse, null, on)).toBeNull();
    expect(nudgeTarget([person(2, 200, { status: "busy" })], mouse, null, on)).toBeNull();
    expect(nudgeTarget([person(2, 200)], mouse, null, [])).toBeNull();
  });
  it("vale quem está na frente: você ou um robô tampam os de trás", () => {
    expect(nudgeTarget([person(2, 200), person(1, 205, { me: true })], mouse, null, on)).toBeNull();
    expect(nudgeTarget([person(2, 200), person(3, 205)], mouse, null, on)).toBe(3);
    expect(nudgeTarget([person(2, 200)], mouse, 201, on)).toBeNull();
    expect(nudgeTarget([person(2, 200)], mouse, 199, on)).toBe(2);
  });
});
