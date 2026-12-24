import { describe, expect, it } from "vitest";
import {
  ClientToServer,
  FEATURE_SCHEDULE,
  SCHEDULE_AHEAD_MS,
  SCHEDULE_DURATIONS,
  SCHEDULE_GUESTS_MAX,
  SCHEDULE_MINE_MAX,
  SCHEDULE_REMIND_MS,
  SCHEDULE_TITLE_MAX,
  ServerToClient,
  overlaps,
  type BusySlot,
  type ScheduledMeeting,
} from "../src/index.js";

const MIN = 60_000;
const BASE = 1_800_000_000_000;

describe("overlaps (#124)", () => {
  const slot = (room: string, offsetMin: number, minutes: number): BusySlot => ({
    room,
    startsAt: BASE + offsetMin * MIN,
    minutes,
  });

  it("mesma sala com um minuto em comum vale", () => {
    const a = slot("reuniao", 0, 30);
    const b = slot("reuniao", 29, 30);
    expect(overlaps(a, b)).toBe(true);
    expect(overlaps(b, a)).toBe(true);
    expect(overlaps(a, slot("reuniao", 10, 15))).toBe(true);
    expect(overlaps(a, a)).toBe(true);
  });

  it("uma que acaba quando a outra começa não conflita", () => {
    const a = slot("reuniao", 0, 30);
    const b = slot("reuniao", 30, 30);
    expect(overlaps(a, b)).toBe(false);
    expect(overlaps(b, a)).toBe(false);
  });

  it("salas diferentes não conflitam", () => {
    expect(overlaps(slot("reuniao", 0, 30), slot("sala-2", 0, 30))).toBe(false);
  });
});

describe("protocolo da reunião marcada (#124)", () => {
  it("constantes e recurso anunciado", () => {
    expect(FEATURE_SCHEDULE).toBe("schedule");
    expect(SCHEDULE_REMIND_MS).toBe(5 * MIN);
    expect(SCHEDULE_DURATIONS).toEqual([15, 30, 45, 60, 90]);
    expect(SCHEDULE_TITLE_MAX).toBe(60);
    expect(SCHEDULE_GUESTS_MAX).toBe(50);
    expect(SCHEDULE_MINE_MAX).toBe(20);
    expect(SCHEDULE_AHEAD_MS).toBe(60 * 86_400_000);
  });

  it("mensagens do app: aceita válidas e recusa assunto, duração, horário, sala e convidados inválidos", () => {
    expect(ClientToServer.safeParse({ type: "scheduleOpen" }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "scheduleCancel", id: 1 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "scheduleCancel", id: 0 }).success).toBe(false);
    expect(ClientToServer.safeParse({ type: "scheduleDecline", id: 2 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "scheduleDecline", id: -1 }).success).toBe(false);

    const create = (overrides: Record<string, unknown> = {}) =>
      ClientToServer.safeParse({
        type: "scheduleCreate",
        room: "reuniao",
        title: "Alinhamento",
        startsAt: BASE,
        minutes: 30,
        guests: [2, 3],
        ...overrides,
      }).success;

    for (const minutes of SCHEDULE_DURATIONS) expect(create({ minutes })).toBe(true);
    expect(create({ title: "é".repeat(60) })).toBe(true);
    expect(create({ title: "😀".repeat(60) })).toBe(true);
    expect(create({ guests: [] })).toBe(true);
    expect(create({ guests: Array.from({ length: 50 }, (_, i) => i + 1) })).toBe(true);

    // Assunto inválido: vazio, espaços nas pontas, controle, bidi, invisível, surrogate isolado, > 60 letras.
    for (const bad of ["", "   ", " oi", "oi ", "a\nb", "a\tb", "a\x00b", "a\x7fb", "abc\u202e", "\u200b", "\ud800", "a".repeat(61), "😀".repeat(61), 42]) {
      expect(create({ title: bad }), JSON.stringify(bad)).toBe(false);
    }

    // Duração, horário, sala e convidados inválidos.
    for (const minutes of [0, 10, 20, 120, -15, 30.5]) expect(create({ minutes }), String(minutes)).toBe(false);
    for (const startsAt of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1000"]) expect(create({ startsAt }), String(startsAt)).toBe(false);
    for (const room of ["", "x".repeat(41)]) expect(create({ room }), room).toBe(false);
    expect(create({ guests: [0] })).toBe(false);
    expect(create({ guests: [-2] })).toBe(false);
    expect(create({ guests: [1.5] })).toBe(false);
    expect(create({ guests: Array.from({ length: 51 }, (_, i) => i + 1) })).toBe(false);
  });

  it("mensagens do servidor: scheduleList, scheduleResult e scheduleAlert", () => {
    const meeting: ScheduledMeeting = {
      id: 1,
      room: "reuniao",
      title: "Revisão",
      startsAt: BASE,
      minutes: 30,
      host: { id: 1, name: "ana" },
      guests: [{ id: 2, name: "bia", declined: false }],
    };
    const slot: BusySlot = { room: "reuniao", startsAt: BASE + 30 * MIN, minutes: 15 };
    const adminSlot: BusySlot = { id: 9, room: "reuniao", startsAt: BASE + 60 * MIN, minutes: 30 };

    expect(ServerToClient.safeParse({ type: "scheduleList", mine: [meeting], busy: [slot, adminSlot] }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "scheduleList", mine: [], busy: [], people: [{ id: 1, name: "ana" }] }).success).toBe(true);

    for (const result of ["created", "clash", "past", "tooFar", "tooMany"]) {
      expect(ServerToClient.safeParse({ type: "scheduleResult", result }).success).toBe(true);
    }
    expect(ServerToClient.safeParse({ type: "scheduleResult", result: "clash", clash: slot }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "scheduleResult", result: "unknown" }).success).toBe(false);

    for (const kind of ["soon", "now", "cancelled"]) {
      expect(ServerToClient.safeParse({ type: "scheduleAlert", kind, meeting }).success).toBe(true);
    }
    expect(ServerToClient.safeParse({ type: "scheduleAlert", kind: "later", meeting }).success).toBe(false);
  });
});
