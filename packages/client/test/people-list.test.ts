import type { AgentInfo, DeskInfo, PlayerInfo, WelcomeMe } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { canNudge, meetingNames, peopleRows, type PersonRow } from "../src/office/people-list";

function player(id: number, name: string, extra: Partial<PlayerInfo> = {}): PlayerInfo {
  return { id, name, x: 0, y: 0, dir: "down", moving: false, ...extra };
}

function agent(id: string, ownerId: number): AgentInfo {
  return { id, ownerId, ownerName: "", label: "agente", status: "idle", connected: true, ownerAway: false };
}

function scenario() {
  const me: WelcomeMe = { id: 2, name: "bia", isAdmin: false, isOwner: false, deskId: null };
  const players = new Map<number, PlayerInfo>([
    [1, player(1, "Carlos")],
    [2, player(2, "bia")],
    [3, player(3, "ana", { status: "busy" })],
  ]);
  const desks = new Map<string, DeskInfo>([
    ["mesa-1", { id: "mesa-1", ownerId: 3, ownerName: "ana", closed: false }],
    ["mesa-2", { id: "mesa-2", ownerId: null, ownerName: null, closed: false }],
  ]);
  const agents = new Map<string, AgentInfo>([
    ["6f1c1f7e-0c58-4b39-9a0c-3d6a3c1a0001", agent("6f1c1f7e-0c58-4b39-9a0c-3d6a3c1a0001", 3)],
    ["6f1c1f7e-0c58-4b39-9a0c-3d6a3c1a0002", agent("6f1c1f7e-0c58-4b39-9a0c-3d6a3c1a0002", 3)],
  ]);
  return { me, players, desks, agents };
}

describe("peopleRows (#62)", () => {
  it("você primeiro, os outros em ordem alfabética sem ligar para maiúsculas", () => {
    expect(peopleRows(scenario()).map((row) => row.id)).toEqual([2, 3, 1]);
  });

  it("conta os agentes e acha a mesa de cada um", () => {
    const rows = peopleRows(scenario());
    expect(rows.find((row) => row.id === 3)).toMatchObject({ name: "ana", me: false, agents: 2, deskId: "mesa-1" });
    expect(rows.find((row) => row.id === 1)).toMatchObject({ name: "Carlos", me: false, agents: 0, deskId: null });
  });

  it("marca a sua linha", () => {
    const rows = peopleRows(scenario());
    expect(rows.find((row) => row.id === 2)?.me).toBe(true);
    expect(rows.filter((row) => row.me)).toHaveLength(1);
  });

  it("leva o status como veio (ausente = sem status)", () => {
    const rows = peopleRows(scenario());
    expect(rows.find((row) => row.id === 3)?.status).toBe("busy");
    expect(rows.find((row) => row.id === 1)?.status).toBeUndefined();
  });

  it("antes do welcome (sem `me`), só a ordem alfabética", () => {
    const rows = peopleRows({ ...scenario(), me: null });
    expect(rows.map((row) => row.id)).toEqual([3, 2, 1]);
    expect(rows.some((row) => row.me)).toBe(false);
  });
});

describe("peopleRows: papéis (#71)", () => {
  it("leva o papel de cada um (ausente = pessoa comum)", () => {
    const base = scenario();
    base.players.set(1, player(1, "Carlos", { role: "owner" }));
    const rows = peopleRows(base);
    expect(rows.find((row) => row.id === 1)?.role).toBe("owner");
    expect(rows.find((row) => row.id === 3)?.role).toBeNull();
  });
});

describe("canNudge (#107)", () => {
  it("dá para cutucar os outros, menos quem está Ocupado e num servidor antigo", () => {
    const row = (extra: Partial<PersonRow>): PersonRow => ({ id: 2, name: "bia", me: false, agents: 0, deskId: null, status: undefined, role: null, ...extra });
    expect(canNudge(row({}), ["nudge"])).toBe(true);
    expect(canNudge(row({ status: "away" }), ["nudge"])).toBe(true);
    expect(canNudge(row({ status: "busy" }), ["nudge"])).toBe(false);
    expect(canNudge(row({ me: true }), ["nudge"])).toBe(false);
    expect(canNudge(row({}), [])).toBe(false);
  });
});

describe("meetingNames (#78)", () => {
  const rooms = [{ id: "reuniao", name: "Sala de reunião", zone: { x: 576, y: 320, width: 224, height: 256 } }];

  it("quem está dentro da sala, em ordem alfabética; você conta pela sua sala, não pela posição guardada", () => {
    const { me, players } = scenario();
    players.set(1, player(1, "Carlos", { x: 680, y: 480 }));
    players.set(3, player(3, "ana", { x: 600, y: 400 }));
    expect(meetingNames({ me, players }, { rooms }, null)).toEqual(["ana", "Carlos"]);
    expect(meetingNames({ me, players }, { rooms }, "reuniao")).toEqual(["ana", "bia", "Carlos"]);
  });

  it("ninguém na sala, ou mapa sem salas: lista vazia", () => {
    const { me, players } = scenario();
    expect(meetingNames({ me, players }, { rooms }, null)).toEqual([]);
    expect(meetingNames({ me, players }, { rooms: [] }, "reuniao")).toEqual([]);
  });
});
