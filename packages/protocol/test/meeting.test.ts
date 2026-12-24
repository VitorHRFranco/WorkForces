import { describe, expect, it } from "vitest";
import { ClientToServer, KNOCK_NEAR_PX, MeetingInfo, ServerToClient, atDoorOf, roomRefuses } from "../src/index.js";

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

describe("atDoorOf (#123)", () => {
  const withDoor = { rooms: map.rooms, doors: [{ id: "porta", zone: { x: 120, y: 104, width: 40, height: 32 }, room: "reuniao" }] };
  it("na frente da porta, do lado de fora; longe, ao lado ou dentro, não", () => {
    expect(atDoorOf(withDoor, "reuniao", { x: 140, y: 200 + KNOCK_NEAR_PX })).toBe(true);
    expect(atDoorOf(withDoor, "reuniao", { x: 140, y: 201 + KNOCK_NEAR_PX })).toBe(false);
    expect(atDoorOf(withDoor, "reuniao", { x: 90, y: 150 })).toBe(false);
    expect(atDoorOf(withDoor, "reuniao", { x: 140, y: 190 })).toBe(false);
    expect(atDoorOf(withDoor, "nada", { x: 140, y: 210 })).toBe(false);
  });
  it("sala sem porta no mapa: perto da borda dela", () => {
    expect(atDoorOf({ ...withDoor, doors: [] }, "reuniao", { x: 90, y: 150 })).toBe(true);
    expect(atDoorOf({ ...withDoor, doors: [] }, "reuniao", { x: 50, y: 150 })).toBe(false);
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
