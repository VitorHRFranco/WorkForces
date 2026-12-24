import { FEATURE_SCHEDULE, type BusySlot, type ScheduledMeeting, type ServerToClient } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import { OfficeState } from "../src/office/office-state";

const ROOM = "reuniao";
const START = 1_700_000_000_000;

const meeting = (over: Partial<ScheduledMeeting> = {}): ScheduledMeeting => ({
  id: 1,
  room: ROOM,
  title: "Alinhamento",
  startsAt: START,
  minutes: 30,
  host: { id: 1, name: "ana" },
  guests: [{ id: 2, name: "bia", declined: false }],
  ...over,
});

const welcome = (features: string[] = [FEATURE_SCHEDULE]): ServerToClient => ({
  type: "welcome",
  protocol: 2,
  me: { id: 2, name: "bia", isAdmin: false, isOwner: false, deskId: null },
  players: [],
  agents: [],
  desks: [],
  chat: [],
  features,
});

describe("reuniões marcadas no OfficeState (#124)", () => {
  it("mantém a lista ordenada por horário e preserva people quando o broadcast não traz", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const m2 = meeting({ id: 2, title: "Depois", startsAt: START + 3_600_000 });
    const m1 = meeting({ id: 1, title: "Antes", startsAt: START });
    const b2: BusySlot = { room: ROOM, startsAt: START + 7_200_000, minutes: 15 };
    const b1: BusySlot = { room: ROOM, startsAt: START + 1_800_000, minutes: 30 };

    state.apply({
      type: "scheduleList",
      mine: [m2, m1],
      busy: [b2, b1],
      people: [
        { id: 1, name: "ana" },
        { id: 2, name: "bia" },
      ],
    });
    expect(state.scheduledMine.map((m) => m.id)).toEqual([1, 2]);
    expect(state.scheduledBusy.map((b) => b.startsAt)).toEqual([b1.startsAt, b2.startsAt]);
    expect(state.schedulePeople).toEqual([
      { id: 1, name: "ana" },
      { id: 2, name: "bia" },
    ]);

    // Broadcast sem people não apaga a lista de contas já carregada.
    state.apply({ type: "scheduleList", mine: [m1], busy: [] });
    expect(state.scheduledMine.map((m) => m.id)).toEqual([1]);
    expect(state.schedulePeople).toHaveLength(2);
  });

  it("soon vira now sem repetir, some ao entrar na sala, ao fechar, ao cancelar ou ao recusar", () => {
    const state = new OfficeState();
    const alerts = vi.fn();
    state.onScheduleAlert(alerts);
    state.apply(welcome());

    const m = meeting();
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: m });
    expect(state.scheduleAlerts.size).toBe(1);
    expect(state.scheduleAlerts.get(1)?.kind).toBe("soon");

    // Vira now no mesmo id, sem duplicar.
    state.apply({ type: "scheduleAlert", kind: "now", meeting: m });
    expect(state.scheduleAlerts.size).toBe(1);
    expect(state.scheduleAlerts.get(1)?.kind).toBe("now");

    // Um soon atrasado não rebaixa o now.
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: m });
    expect(state.scheduleAlerts.get(1)?.kind).toBe("now");

    // Entrar na sala limpa o aviso daquela sala.
    state.apply({ type: "roomHistory", room: ROOM, chat: [] });
    expect(state.scheduleAlerts.size).toBe(0);

    // Já estando na sala, now não aparece nem dispara som/notificação.
    alerts.mockClear();
    state.apply({ type: "scheduleAlert", kind: "now", meeting: m });
    expect(state.scheduleAlerts.size).toBe(0);
    expect(alerts).not.toHaveBeenCalled();

    // Fora da sala, cancelar remove o aviso e notifica.
    state.apply({ type: "roomLeft", room: ROOM });
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: m });
    expect(state.scheduleAlerts.size).toBe(1);
    state.apply({ type: "scheduleAlert", kind: "cancelled", meeting: m });
    expect(state.scheduleAlerts.size).toBe(0);
    expect(alerts).toHaveBeenLastCalledWith("cancelled", m, undefined);

    // Fechar sem recusar remove só o aviso.
    state.apply({ type: "scheduleList", mine: [m], busy: [] });
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: m });
    state.dismissScheduleAlert(1);
    expect(state.scheduleAlerts.size).toBe(0);
    expect(state.scheduledMine).toHaveLength(1);

    // Recusar (chegando na lista atualizada) remove o aviso ativo.
    state.apply({ type: "scheduleAlert", kind: "now", meeting: m });
    expect(state.scheduleAlerts.size).toBe(1);
    state.apply({
      type: "scheduleList",
      mine: [meeting({ guests: [{ id: 2, name: "bia", declined: true }] })],
      busy: [],
    });
    expect(state.scheduleAlerts.size).toBe(0);
  });

  it("pruneExpiredSchedules remove reuniões e avisos que já acabaram", () => {
    const state = new OfficeState();
    state.apply(welcome());
    const ended = meeting({ id: 1, startsAt: START, minutes: 15 });
    const ongoing = meeting({ id: 2, startsAt: START + 10 * 60_000, minutes: 30 });
    const endedBusy: BusySlot = { room: ROOM, startsAt: START, minutes: 15 };
    const futureBusy: BusySlot = { room: ROOM, startsAt: START + 60 * 60_000, minutes: 30 };

    state.apply({ type: "scheduleList", mine: [ended, ongoing], busy: [endedBusy, futureBusy] });
    state.apply({ type: "scheduleAlert", kind: "now", meeting: ended });
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: ongoing });

    const before = state.version;
    state.pruneExpiredSchedules(START + 15 * 60_000);
    expect(state.version).toBe(before + 1);
    expect(state.scheduledMine.map((m) => m.id)).toEqual([2]);
    expect(state.scheduledBusy).toEqual([futureBusy]);
    expect([...state.scheduleAlerts.keys()]).toEqual([2]);

    // Sem nada para expirar, não muda version.
    state.pruneExpiredSchedules(START + 15 * 60_000 + 1000);
    expect(state.version).toBe(before + 1);
  });

  it("um aviso de começo fechado não volta quando a conexão cai e volta; o lembrete fechado não cala o começo", () => {
    const state = new OfficeState();
    const alerts = vi.fn();
    state.onScheduleAlert(alerts);
    state.apply(welcome());
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: meeting() });
    state.dismissScheduleAlert(1);
    state.apply({ type: "scheduleAlert", kind: "now", meeting: meeting() });
    expect(state.scheduleAlerts.get(1)?.kind).toBe("now");
    state.dismissScheduleAlert(1);
    state.apply(welcome());
    state.apply({ type: "scheduleAlert", kind: "now", meeting: meeting() });
    expect(state.scheduleAlerts.size).toBe(0);
    expect(alerts).toHaveBeenCalledTimes(2);
  });

  it("diz quem cancelou quando não foi quem marcou", () => {
    const state = new OfficeState();
    const alerts = vi.fn();
    state.onScheduleAlert(alerts);
    state.apply(welcome());
    state.apply({ type: "scheduleAlert", kind: "cancelled", meeting: meeting(), by: "dono" });
    expect(alerts).toHaveBeenCalledWith("cancelled", meeting(), "dono");
  });

  it("repassa scheduleResult e limpa tudo se o servidor não anuncia FEATURE_SCHEDULE", () => {
    const state = new OfficeState();
    const results = vi.fn();
    state.onScheduleResult(results);
    state.apply(welcome());
    const clash: BusySlot = { room: ROOM, startsAt: START, minutes: 30 };
    state.apply({ type: "scheduleResult", result: "clash", clash });
    expect(results).toHaveBeenCalledWith("clash", clash);

    state.apply({ type: "scheduleList", mine: [meeting()], busy: [clash], people: [{ id: 1, name: "ana" }] });
    state.apply({ type: "scheduleAlert", kind: "soon", meeting: meeting() });
    state.apply(welcome([]));
    expect(state.scheduledMine).toEqual([]);
    expect(state.scheduledBusy).toEqual([]);
    expect(state.schedulePeople).toBeNull();
    expect(state.scheduleAlerts.size).toBe(0);
  });
});
