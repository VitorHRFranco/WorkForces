import { FEATURE_KNOCK, FEATURE_MEETING, HOST_AWAY_MS, KNOCK_GAP_MS, KNOCK_WAIT_MS } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { Meetings } from "../src/realtime/meetings.js";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";

const ROOM = "reuniao";
const nameOf = (id: number) => `p${id}`;

describe("Meetings (#122)", () => {
  function started() {
    const meetings = new Meetings();
    meetings.entered(1, ROOM);
    meetings.entered(2, ROOM);
    meetings.start(1, ROOM);
    return meetings;
  }

  it("só de dentro da sala, e uma por sala", () => {
    const meetings = new Meetings();
    expect(meetings.start(1, ROOM)).toBe(false);
    meetings.entered(1, ROOM);
    meetings.entered(2, ROOM);
    expect(meetings.start(1, ROOM)).toBe(true);
    expect(meetings.start(2, ROOM)).toBe(false);
    expect(meetings.hostOf(ROOM)).toBe(1);
  });

  it("só quem conduz convida e fecha; fechada, barra quem não tem convite", () => {
    const meetings = started();
    expect([meetings.invite(2, ROOM, 3), meetings.setClosed(2, ROOM, true)]).toEqual([false, false]);
    expect([meetings.invite(1, ROOM, 3), meetings.setClosed(1, ROOM, true)]).toEqual([true, true]);
    expect([1, 2, 3, 4].map((id) => meetings.shuts(id, ROOM))).toEqual([false, true, false, true]);
    meetings.decline(3, ROOM);
    expect(meetings.shuts(3, ROOM)).toBe(true);
  });

  it("encerram quem conduz e os admins; mais ninguém", () => {
    expect(started().end(2, ROOM, false)).toBe(false);
    expect(started().end(9, ROOM, true)).toBe(true);
    expect(started().end(1, ROOM, false)).toBe(true);
  });

  it("fora por 30 s, passa para quem está há mais tempo; quem conduzia continua podendo voltar", () => {
    const meetings = started();
    meetings.entered(3, ROOM);
    meetings.setClosed(1, ROOM, true);
    expect(meetings.left(1, ROOM, 1000)).toBe(false);
    expect(meetings.tick(1000 + HOST_AWAY_MS - 1)).toEqual([]);
    expect(meetings.tick(1000 + HOST_AWAY_MS)).toEqual([ROOM]);
    expect(meetings.hostOf(ROOM)).toBe(2);
    expect([meetings.shuts(1, ROOM), meetings.shuts(2, ROOM), meetings.shuts(3, ROOM)]).toEqual([false, false, true]);
  });

  it("voltar antes disso mantém; a sala vazia encerra", () => {
    const meetings = started();
    meetings.left(1, ROOM, 0);
    meetings.entered(1, ROOM);
    expect(meetings.tick(HOST_AWAY_MS * 2)).toEqual([]);
    expect(meetings.left(1, ROOM, 0)).toBe(false);
    expect(meetings.left(2, ROOM, 0)).toBe(true);
    expect(meetings.rooms()).toEqual([]);
  });

  it("a lista de convidados é só de quem conduz", () => {
    const meetings = started();
    meetings.invite(1, ROOM, 3);
    expect(meetings.viewFor(1, ROOM, nameOf)).toEqual({ room: ROOM, hostId: 1, hostName: "p1", closed: false, invited: true, guests: [3], knocks: [] });
    expect(meetings.viewFor(3, ROOM, nameOf)).toMatchObject({ invited: true, guests: [] });
    expect(meetings.viewFor(4, ROOM, nameOf)).toMatchObject({ invited: false, guests: [] });
  });

  it("start já pode começar com os convidados da reunião marcada, sem incluir quem conduz (#124)", () => {
    const meetings = new Meetings();
    meetings.entered(1, ROOM);
    expect(meetings.start(1, ROOM, [1, 2, 3, 2])).toBe(true);
    expect(meetings.viewFor(1, ROOM, nameOf)?.guests).toEqual([2, 3]);
    expect(meetings.hasInvite(2, ROOM)).toBe(true);
    expect(meetings.hasInvite(1, ROOM)).toBe(false);
  });
});

describe("bater na porta (#123)", () => {
  /** 1 conduz, 2 está dentro, a sala está fechada; 3 e 4 estão fora. */
  function closed() {
    const meetings = new Meetings();
    meetings.entered(1, ROOM);
    meetings.entered(2, ROOM);
    meetings.start(1, ROOM);
    meetings.setClosed(1, ROOM, true);
    return meetings;
  }
  const knocks = (meetings: Meetings, id = 1) => meetings.viewFor(id, ROOM, nameOf)?.knocks?.map((knock) => knock.id);

  it("só com a sala fechada, sem convite e de fora", () => {
    const meetings = closed();
    meetings.invite(1, ROOM, 4);
    expect([1, 2, 4].map((id) => meetings.knock(id, ROOM, 0))).toEqual([null, null, null]);
    expect(meetings.knock(3, ROOM, 0)).toBe("sent");
    expect(meetings.knock(3, ROOM, KNOCK_GAP_MS)).toBeNull();
    expect(knocks(meetings)).toEqual([3]);
    expect(knocks(meetings, 2)).toBeUndefined();
    meetings.setClosed(1, ROOM, false);
    expect(knocks(meetings)).toEqual([]);
    expect(meetings.knock(5, ROOM, 0)).toBeNull();
  });

  it("só quem conduz responde; deixar entrar vale como convite; agora não, não", () => {
    const meetings = closed();
    meetings.knock(3, ROOM, 0);
    meetings.knock(4, ROOM, 0);
    expect(meetings.answer(2, ROOM, 3, true)).toBe(false);
    expect([meetings.answer(1, ROOM, 3, true), meetings.answer(1, ROOM, 4, false)]).toEqual([true, true]);
    expect([meetings.shuts(3, ROOM), meetings.shuts(4, ROOM)]).toEqual([false, true]);
    expect(meetings.answer(1, ROOM, 4, true)).toBe(false);
    expect(meetings.knock(4, ROOM, KNOCK_GAP_MS - 1)).toBe("tooSoon");
    expect(meetings.knock(4, ROOM, KNOCK_GAP_MS)).toBe("sent");
  });

  it("vence sem resposta; sair do escritório ou ser convidado tira da lista", () => {
    const meetings = closed();
    for (const id of [3, 4, 5]) meetings.knock(id, ROOM, 0);
    expect(meetings.cancelKnocks(4)).toEqual([ROOM]);
    expect(meetings.cancelKnocks(4)).toEqual([]);
    meetings.invite(1, ROOM, 5);
    expect(meetings.expireKnocks(KNOCK_WAIT_MS - 1)).toEqual([]);
    expect(meetings.expireKnocks(KNOCK_WAIT_MS)).toEqual([{ room: ROOM, userId: 3 }]);
    expect(knocks(meetings)).toEqual([]);
  });

  it("a reunião passa para outra pessoa com as batidas junto", () => {
    const meetings = closed();
    meetings.knock(3, ROOM, 0);
    meetings.left(1, ROOM, 0);
    meetings.tick(HOST_AWAY_MS);
    expect(knocks(meetings, 2)).toEqual([3]);
    expect(meetings.answer(2, ROOM, 3, true)).toBe(true);
  });
});

const INSIDE = { x: 900, y: 260, dir: "down", moving: false } as const;
const FAR = { x: 992, y: 430, dir: "down", moving: false } as const;
const OUTSIDE = { x: 992, y: 400, dir: "down", moving: false } as const;
const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function office() {
  const clock = { now: 1_000_000 };
  const server = await startLiveServer({ now: () => clock.now, typingSweepMs: 20 });
  servers.push(server);
  const person = async (name: string) => {
    const user = await createUser(server.accounts, name);
    const sessionId = server.accounts.sessions.create(user.id);
    const enter = async () => {
      const socket = clientSocket(server, sessionId);
      await socket.waitFor((m) => m.type === "welcome", "welcome");
      return socket;
    };
    return { id: user.id, enter, socket: await enter() };
  };
  const people = { ana: await person("ana"), bia: await person("bia"), caio: await person("caio") };
  return { clock, server, ...people };
}
const of = (socket: TestSocket, type: string) => socket.messages.filter((m) => m.type === type);
async function next(socket: TestSocket, type: string, act: () => void) {
  const before = of(socket, type).length;
  act();
  await socket.waitFor(() => of(socket, type).length > before, type);
  return of(socket, type).at(-1)!;
}
/** A conexão responde a uma mensagem posterior: tudo o que veio antes já foi tratado. */
const settle = (socket: TestSocket) => next(socket, "chat", () => socket.send({ type: "chat", text: "ok" }));

describe("reunião fechada pelo servidor (#122)", () => {
  async function closedMeeting() {
    const all = await office();
    const { ana } = all;
    await next(ana.socket, "roomHistory", () => ana.socket.send({ type: "move", ...INSIDE }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingStart", room: ROOM }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    return all;
  }

  it("quem não tem convite volta para onde estava e não recebe nada da sala; convidado entra", async () => {
    const { ana, bia, caio } = await closedMeeting();
    expect(ana.socket.messages[0]!.features).toContain(FEATURE_MEETING);
    caio.socket.send({ type: "move", ...OUTSIDE });
    const back = await next(caio.socket, "playerMoved", () => caio.socket.send({ type: "move", ...INSIDE }));
    expect(back).toMatchObject({ playerId: caio.id, x: OUTSIDE.x, y: OUTSIDE.y });
    ana.socket.send({ type: "chat", text: "segredo", room: ROOM });
    caio.socket.send({ type: "chat", text: "deixa eu ver", room: ROOM });
    await settle(ana.socket);
    await settle(caio.socket);
    expect([of(caio.socket, "roomHistory"), caio.socket.messages.filter((m) => m.text === "segredo")]).toEqual([[], []]);
    expect(ana.socket.messages.filter((m) => m.text === "deixa eu ver")).toEqual([]);

    const invited = await next(bia.socket, "meetingInvited", () => ana.socket.send({ type: "meetingInvite", room: ROOM, toId: bia.id }));
    expect(invited).toEqual({ type: "meetingInvited", room: ROOM, fromId: ana.id, name: "ana" });
    const history = await next(bia.socket, "roomHistory", () => bia.socket.send({ type: "move", ...INSIDE }));
    expect(history.chat).toMatchObject([{ text: "segredo" }]);
  });

  it("ninguém convida, fecha nem encerra a reunião dos outros; o admin encerra, e o segredo não passa a quem entra depois", async () => {
    const { server, ana, bia, caio } = await closedMeeting();
    bia.socket.send({ type: "meetingInvite", room: ROOM, toId: bia.id });
    bia.socket.send({ type: "meetingInvite", room: ROOM, toId: caio.id });
    bia.socket.send({ type: "meetingClose", room: ROOM, closed: false });
    bia.socket.send({ type: "meetingEnd", room: ROOM });
    await settle(bia.socket);
    expect(of(bia.socket, "meetingUpdated").at(-1)).toMatchObject({ meeting: { hostId: ana.id, closed: true, invited: false, guests: [] } });
    expect(of(caio.socket, "meetingInvited")).toEqual([]);

    await next(ana.socket, "chat", () => ana.socket.send({ type: "chat", text: "segredo", room: ROOM }));
    server.accounts.users.setAdmin(caio.id, true);
    expect(await next(caio.socket, "meetingUpdated", () => caio.socket.send({ type: "meetingEnd", room: ROOM }))).toMatchObject({ meeting: null });
    expect((await next(bia.socket, "roomHistory", () => bia.socket.send({ type: "move", ...INSIDE }))).chat).toEqual([]);
  });

  it("Ocupado: o convite vale e quem convidou sabe; recusar devolve; convidar de novo espera", async () => {
    const { clock, ana, bia } = await closedMeeting();
    const invite = () => next(ana.socket, "meetingInviteResult", () => ana.socket.send({ type: "meetingInvite", room: ROOM, toId: bia.id }));
    await next(ana.socket, "playerStatus", () => bia.socket.send({ type: "setStatus", status: "busy" }));
    expect((await invite()).result).toBe("busy");
    await bia.socket.waitFor((m) => m.type === "meetingInvited", "convite");
    const declined = await next(ana.socket, "meetingInviteResult", () => bia.socket.send({ type: "meetingDecline", room: ROOM }));
    expect(declined).toMatchObject({ toId: bia.id, result: "declined" });
    expect((await invite()).result).toBe("tooSoon");
    expect(of(bia.socket, "meetingUpdated").at(-1)).toMatchObject({ meeting: { invited: false } });
    clock.now += 30_000;
    expect((await invite()).result).toBe("busy");
  });

  it("quem cai de dentro: com convite volta à sala; sem convite, à entrada; quem conduz perde a reunião depois de 30 s", async () => {
    const { clock, ana, bia, caio } = await office();
    for (const { socket } of [ana, bia, caio]) await next(socket, "roomHistory", () => socket.send({ type: "move", ...INSIDE }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingStart", room: ROOM }));
    await next(ana.socket, "meetingInviteResult", () => ana.socket.send({ type: "meetingInvite", room: ROOM, toId: bia.id }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    for (const person of [bia, caio]) {
      await next(ana.socket, "playerLeft", () => person.socket.ws.close());
    }
    const biaBack = await bia.enter();
    await biaBack.waitFor((m) => m.type === "roomHistory", "bia de volta à sala");
    const caioBack = await caio.enter();
    expect(caioBack.messages[0]!.meetings).toMatchObject([{ closed: true, invited: false }]);
    await settle(caioBack);
    expect(of(caioBack, "roomHistory")).toEqual([]);

    await next(biaBack, "playerLeft", () => ana.socket.ws.close());
    clock.now += HOST_AWAY_MS;
    await biaBack.waitFor((m) => m.type === "meetingUpdated" && (m.meeting as { hostId: number } | null)?.hostId === bia.id, "a reunião passa para a bia");
    expect(await next(caioBack, "meetingUpdated", () => biaBack.ws.close())).toMatchObject({ meeting: null });
  });

  it("bater (#123): só de perto; quem está na sala ouve, só quem conduz vê e responde", async () => {
    const { clock, ana, bia, caio } = await office();
    for (const { socket } of [ana, caio]) await next(socket, "roomHistory", () => socket.send({ type: "move", ...INSIDE }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingStart", room: ROOM }));
    await next(ana.socket, "meetingUpdated", () => ana.socket.send({ type: "meetingClose", room: ROOM, closed: true }));
    expect(ana.socket.messages[0]!.features).toContain(FEATURE_KNOCK);
    const knock = () => next(bia.socket, "knockResult", () => bia.socket.send({ type: "knock", room: ROOM }));

    bia.socket.send({ type: "move", ...FAR });
    bia.socket.send({ type: "knock", room: ROOM });
    await settle(bia.socket);
    expect([of(bia.socket, "knockResult"), of(ana.socket, "knocked")]).toEqual([[], []]);

    // Quem conduz está Ocupado: ninguém ouve, e quem bateu sabe.
    bia.socket.send({ type: "move", ...OUTSIDE });
    await next(bia.socket, "playerStatus", () => ana.socket.send({ type: "setStatus", status: "busy" }));
    expect((await knock()).result).toBe("busy");
    await next(bia.socket, "playerStatus", () => ana.socket.send({ type: "setStatus", status: "available" }));

    expect((await knock()).result).toBe("sent");
    for (const { socket } of [ana, caio]) await socket.waitFor((m) => m.type === "knocked", "a batida");
    expect(of(caio.socket, "knocked")).toEqual([{ type: "knocked", room: ROOM, fromId: bia.id, name: "bia" }]);
    expect(of(bia.socket, "knocked")).toEqual([]);
    expect(of(ana.socket, "meetingUpdated").at(-1)).toMatchObject({ meeting: { knocks: [{ id: bia.id, name: "bia" }] } });
    expect((of(caio.socket, "meetingUpdated").at(-1)!.meeting as object)).not.toHaveProperty("knocks");

    // Quem não conduz não abre.
    caio.socket.send({ type: "knockAnswer", room: ROOM, fromId: bia.id, letIn: true });
    await settle(caio.socket);
    expect(of(bia.socket, "knockResult")).toHaveLength(2);

    const answered = (letIn: boolean) => next(bia.socket, "knockResult", () => ana.socket.send({ type: "knockAnswer", room: ROOM, fromId: bia.id, letIn }));
    expect((await answered(false)).result).toBe("notNow");
    expect((await knock()).result).toBe("tooSoon");
    clock.now += KNOCK_GAP_MS;
    expect((await knock()).result).toBe("sent");
    clock.now += KNOCK_WAIT_MS;
    await bia.socket.waitFor((m) => m.type === "knockResult" && m.result === "noAnswer", "ninguém abriu");
    expect((await knock()).result).toBe("sent");
    expect((await answered(true)).result).toBe("letIn");
    await next(bia.socket, "roomHistory", () => bia.socket.send({ type: "move", ...INSIDE }));
  });
});
