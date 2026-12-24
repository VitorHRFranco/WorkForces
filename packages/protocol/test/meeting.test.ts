import { describe, expect, it } from "vitest";
import { ClientToServer, MeetingInfo, ServerToClient, roomRefuses } from "../src/index.js";

const map = { rooms: [{ id: "reuniao", name: "Sala", zone: { x: 100, y: 100, width: 100, height: 100 } }] };
const inside = { x: 150, y: 150 };
const outside = { x: 50, y: 150 };

describe("roomRefuses (#122)", () => {
  it("aberta deixa entrar; fechada barra quem vem de fora ou acabou de chegar", () => {
    expect(roomRefuses(map, () => false, outside, inside)).toBe(false);
    expect(roomRefuses(map, () => true, outside, inside)).toBe(true);
    expect(roomRefuses(map, () => true, null, inside)).toBe(true);
  });
  it("quem está dentro anda e sai; fora da sala nada muda", () => {
    expect(roomRefuses(map, () => true, inside, { x: 160, y: 150 })).toBe(false);
    expect(roomRefuses(map, () => true, inside, outside)).toBe(false);
    expect(roomRefuses(map, () => true, outside, { x: 40, y: 150 })).toBe(false);
  });
});

describe("mensagens da reunião (#122)", () => {
  it("passam pelo protocolo; um id de pessoa inválido não", () => {
    expect(ClientToServer.safeParse({ type: "meetingInvite", room: "reuniao", toId: 2 }).success).toBe(true);
    expect(ClientToServer.safeParse({ type: "meetingInvite", room: "reuniao", toId: 0 }).success).toBe(false);
    const meeting: MeetingInfo = { room: "reuniao", hostId: 1, hostName: "ana", closed: true, invited: false, guests: [] };
    expect(ServerToClient.safeParse({ type: "meetingUpdated", room: "reuniao", meeting }).success).toBe(true);
    expect(ServerToClient.safeParse({ type: "meetingUpdated", room: "reuniao", meeting: null }).success).toBe(true);
  });
});
