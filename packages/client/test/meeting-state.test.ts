import type { MeetingInfo, ServerToClient } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import { OfficeState } from "../src/office/office-state";

const ROOM = "reuniao";
const meeting = (over: Partial<MeetingInfo> = {}): MeetingInfo => ({ room: ROOM, hostId: 2, hostName: "bia", closed: true, invited: true, guests: [], ...over });
const updated = (info: MeetingInfo | null): ServerToClient => ({ type: "meetingUpdated", room: ROOM, meeting: info });
const invited: ServerToClient = { type: "meetingInvited", room: ROOM, fromId: 2, name: "bia" };
const welcome = (meetings?: MeetingInfo[]): ServerToClient => ({
  type: "welcome",
  protocol: 2,
  me: { id: 1, name: "ana", isAdmin: false, isOwner: false, deskId: null },
  players: [],
  agents: [],
  desks: [],
  chat: [],
  ...(meetings ? { meetings } : {}),
});

function office() {
  const state = new OfficeState();
  const heard = vi.fn();
  state.onMeetingInvited(heard);
  state.apply(welcome());
  return { state, heard };
}

describe("a reunião no app (#122)", () => {
  it("a sala só está fechada para quem não tem convite", () => {
    const { state } = office();
    expect(state.isShut(ROOM)).toBe(false);
    state.apply(updated(meeting({ invited: false })));
    expect(state.isShut(ROOM)).toBe(true);
    state.apply(updated(meeting()));
    expect(state.isShut(ROOM)).toBe(false);
    state.apply(updated(meeting({ closed: false, invited: false })));
    expect(state.isShut(ROOM)).toBe(false);
  });

  it("o convite some quando a reunião acaba, quando é retirado ou ao entrar na sala", () => {
    const ends: ServerToClient[] = [updated(null), updated(meeting({ invited: false })), { type: "roomHistory", room: ROOM, chat: [] }, welcome([])];
    for (const end of ends) {
      const { state, heard } = office();
      state.apply(updated(meeting()));
      state.apply(invited);
      expect(state.invite).toEqual({ room: ROOM, name: "bia" });
      expect(heard).toHaveBeenCalledWith("bia");
      state.apply(end);
      expect(state.invite).toBeNull();
    }
  });

  it("reconectar mantém o convite que ainda vale; quem já está na sala não recebe aviso", () => {
    const { state, heard } = office();
    state.apply(updated(meeting()));
    state.apply(invited);
    state.apply(welcome([meeting()]));
    expect(state.invite).not.toBeNull();
    state.apply({ type: "roomHistory", room: ROOM, chat: [] });
    state.apply(invited);
    expect(state.invite).toBeNull();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("um servidor sem reuniões não fecha nada", () => {
    expect(office().state.meetings.size).toBe(0);
  });

  it("a batida (#123): espera a resposta; abriram a porta vira convite; a sala que abre desfaz a espera", () => {
    const { state } = office();
    const results: string[] = [];
    state.onKnockResult((result, name) => results.push(`${result} ${name}`));
    const result = (value: "sent" | "letIn" | "notNow" | "tooSoon"): ServerToClient => ({ type: "knockResult", room: ROOM, result: value });
    state.apply(updated(meeting({ invited: false })));
    state.apply(result("sent"));
    expect(state.knocking).toBe(ROOM);
    state.apply(result("notNow"));
    expect(state.knocking).toBeNull();
    state.apply(result("sent"));
    state.apply(updated(meeting()));
    state.apply(result("letIn"));
    expect([state.knocking, state.invite]).toEqual([null, { room: ROOM, name: "bia", letIn: true }]);
    expect(results).toEqual(["sent bia", "notNow bia", "sent bia", "letIn bia"]);

    const other = office().state;
    other.apply(updated(meeting({ invited: false })));
    other.apply(result("sent"));
    other.apply(updated(meeting({ closed: false, invited: false })));
    expect(other.knocking).toBeNull();
  });

  it("quem ouve a batida sabe se é quem responde", () => {
    const { state } = office();
    const heard = vi.fn();
    state.onKnocked(heard);
    const knocked: ServerToClient = { type: "knocked", room: ROOM, fromId: 3, name: "caio" };
    state.apply(updated(meeting()));
    state.apply(knocked);
    state.apply(updated(meeting({ hostId: 1 })));
    state.apply(knocked);
    expect(heard.mock.calls).toEqual([["caio", false], ["caio", true]]);
  });
});
