import { encodeScreen, parseScreen } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser, ORIGIN } from "./helpers/setup.js";
import { waitUntil } from "./helpers/wait.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

const ROOM = { kind: "room", id: "reuniao" };
const IN_ROOM = { x: 860, y: 270 };
const HALL = { x: 860, y: 420 };
type Spot = { x: number; y: number };

class ScreenSocket {
  readonly seen: number[] = [];
  readonly ws: WebSocket;
  readonly closed: Promise<number>;

  constructor(server: LiveServer, sessionId: string) {
    this.ws = new WebSocket(`${server.wsBase}/ws/screen`, { headers: { cookie: `wf_session=${sessionId}` }, origin: ORIGIN });
    this.ws.on("error", () => {});
    this.ws.on("message", (data) => this.seen.push(parseScreen(data as Buffer)!.data[0]!));
    this.closed = new Promise((resolve) => this.ws.on("close", resolve));
  }

  opened(): Promise<void> {
    return new Promise((resolve) => this.ws.once("open", () => resolve()));
  }

  show(id: number, mark: number, key = true): void {
    this.ws.send(encodeScreen({ id, key, timeMs: 0, data: new Uint8Array([mark]) }));
  }

  /** Tudo o que esta conexão mandou antes já foi tratado: o servidor responde aos pings na ordem. */
  settle(): Promise<void> {
    return new Promise((resolve) => {
      this.ws.once("pong", () => resolve());
      this.ws.ping();
    });
  }
}

let barrier = 0;
async function settle(tab: TestSocket): Promise<void> {
  const text = `barreira ${++barrier}`;
  tab.send({ type: "chat", text });
  await tab.waitFor((m) => m.type === "chat" && m.text === text, text);
}
const last = (tab: TestSocket, type: string) => tab.messages.filter((m) => m.type === type).at(-1);
const shareOf = (tab: TestSocket) => (last(tab, "screenState")?.share ?? null) as { id: number; viewers: number; userId: number; place: object } | null;

async function setup(options: Parameters<typeof startLiveServer>[0] = {}) {
  const server = await startLiveServer({ screenTickMs: 20, ...options });
  servers.push(server);
  const enter = async (name: string, at: Spot | "desk") => {
    const user = await createUser(server.accounts, name);
    const sessionId = server.accounts.sessions.create(user.id);
    const tab = clientSocket(server, sessionId);
    const welcome = await tab.waitFor((m) => m.type === "welcome", "welcome");
    const deskId = (welcome.me as { deskId: string }).deskId;
    const zone = server.world.map.desks.find((desk) => desk.id === deskId)!.zone;
    const desk = { x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 };
    const screen = new ScreenSocket(server, sessionId);
    await screen.opened();
    const go = async (to: Spot) => {
      tab.send({ type: "move", ...to, dir: "down", moving: false });
      await settle(tab);
    };
    const start = async (place: object) => {
      tab.send({ type: "screenStart", place });
      await settle(tab);
      return tab.messages.filter((m) => m.type === "screenAccepted" || m.type === "screenRefused").at(-1)!;
    };
    const watch = async (id: number, active = true) => {
      tab.send({ type: "screenWatch", id, active });
      await settle(tab);
    };
    await go(at === "desk" ? desk : at);
    return { id: user.id, sessionId, tab, screen, go, start, watch, deskId, desk, place: { kind: "desk", id: deskId } };
  };
  return { server, enter };
}
const until = (screen: ScreenSocket, mark: number) => waitUntil(() => screen.seen.includes(mark), 5000, `quadro ${mark}`);

describe("tela compartilhada na sala (#118)", () => {
  it("quem está na sala vê; quem está fora não recebe nem o aviso, e quem sai deixa de ver na hora", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", IN_ROOM);
    const caio = await enter("caio", HALL);
    expect((ana.tab.messages.find((m) => m.type === "welcome")!.features as string[])).toContain("screen");
    const id = (await ana.start(ROOM)).id as number;
    await settle(bia.tab);
    expect(shareOf(bia.tab)).toMatchObject({ id, userId: ana.id, viewers: 0 });
    await bia.watch(id);
    await caio.watch(id);
    await ana.tab.waitFor((m) => m.type === "screenTune" && m.keyFrame === true, "pedido de quadro inteiro");
    ana.screen.show(id, 1);
    await until(bia.screen, 1);
    await settle(ana.tab);
    expect(shareOf(ana.tab)?.viewers).toBe(1);
    await bia.go(HALL);
    expect(shareOf(bia.tab)).toBeNull();
    ana.screen.show(id, 2);
    await ana.screen.settle();
    await bia.screen.settle();
    expect(bia.screen.seen).toEqual([1]);
    expect(caio.screen.seen).toEqual([]);
    expect(last(caio.tab, "screenState")).toBeUndefined();
  });

  it("quem entra na sala depois fica sabendo da tela", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", HALL);
    const id = (await ana.start(ROOM)).id;
    await bia.go(IN_ROOM);
    expect(shareOf(bia.tab)?.id).toBe(id);
  });

  it("todo mundo sabe quem está transmitindo, até de fora e chegando depois; a tela, não", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const caio = await enter("caio", HALL);
    const id = (await ana.start(ROOM)).id as number;
    await settle(caio.tab);
    expect(last(caio.tab, "playerSharing")).toEqual({ type: "playerSharing", playerId: ana.id, active: true });
    expect(last(ana.tab, "playerSharing")).toMatchObject({ active: true });
    const duda = await enter("duda", HALL);
    const sharing = () => (duda.tab.messages.find((m) => m.type === "welcome")!.players as { name: string; sharing?: boolean }[]).filter((player) => player.sharing).map((player) => player.name);
    expect(sharing()).toEqual(["ana"]);
    expect(last(duda.tab, "screenState")).toBeUndefined();
    ana.tab.send({ type: "screenStop", id });
    await settle(ana.tab);
    await settle(duda.tab);
    expect(last(duda.tab, "playerSharing")).toMatchObject({ playerId: ana.id, active: false });
  });

  it("sair da sala ou do escritório não deixa o aviso para trás", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", IN_ROOM);
    const caio = await enter("caio", HALL);
    await ana.start(ROOM);
    await ana.go(HALL);
    await bia.start(ROOM);
    await settle(caio.tab);
    expect(caio.tab.messages.filter((m) => m.type === "playerSharing")).toMatchObject([
      { playerId: ana.id, active: true },
      { playerId: ana.id, active: false },
      { playerId: bia.id, active: true },
    ]);
    bia.tab.ws.close();
    await caio.tab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.id, "saída de bia");
    expect(last(caio.tab, "playerSharing")).toMatchObject({ playerId: bia.id, active: false });
    expect((await enter("eva", HALL)).tab.messages.find((m) => m.type === "welcome")!.players).not.toContainEqual(expect.objectContaining({ sharing: true }));
  });

  it("uma por vez; quem só assiste não para a tela, e quem conduz a reunião ou é admin para", async () => {
    const { enter } = await setup({ config: { admins: new Set(["duda"]) } });
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", IN_ROOM);
    const duda = await enter("duda", HALL);
    const id = (await ana.start(ROOM)).id as number;
    expect(await bia.start(ROOM)).toEqual({ type: "screenRefused", reason: "busy" });
    bia.tab.send({ type: "screenStop", id });
    await settle(bia.tab);
    expect(shareOf(bia.tab)?.id).toBe(id);
    bia.tab.send({ type: "meetingStart", room: "reuniao" });
    bia.tab.send({ type: "screenStop", id });
    await settle(bia.tab);
    await settle(ana.tab);
    expect(shareOf(bia.tab)).toBeNull();
    expect(last(ana.tab, "screenEnded")).toMatchObject({ id, reason: "byHost", by: "bia" });
    const again = (await ana.start(ROOM)).id as number;
    duda.tab.send({ type: "screenStop", id: again });
    await settle(duda.tab);
    await settle(ana.tab);
    expect(last(ana.tab, "screenEnded")).toMatchObject({ id: again, reason: "byHost", by: "duda" });
  });

  it("a conexão de quem compartilha cai, e a tela some para todos", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", IN_ROOM);
    await ana.start(ROOM);
    ana.tab.ws.close();
    await ana.screen.closed;
    await waitUntil(() => bia.tab.messages.some((m) => m.type === "screenState" && m.share === null), 5000, "a tela acabou");
  });
});

describe("tela compartilhada na mesa (#118)", () => {
  it("só o dono compartilha, só quem está dentro vê, e um passo para fora acaba com ela", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", "desk");
    const bia = await enter("bia", ana.desk);
    const caio = await enter("caio", HALL);
    expect(await bia.start(ana.place)).toEqual({ type: "screenRefused", reason: "notHere" });
    const id = (await ana.start(ana.place)).id as number;
    await bia.watch(id);
    await caio.watch(id);
    ana.screen.show(id, 1);
    await until(bia.screen, 1);
    expect(last(caio.tab, "screenState")).toBeUndefined();
    await ana.go(HALL);
    expect(last(ana.tab, "screenEnded")).toMatchObject({ id, reason: "leftPlace" });
    await settle(bia.tab);
    expect(shareOf(bia.tab)).toBeNull();
  });

  it("do corredor, de mesa sem dono ou de um lugar onde a pessoa não está, o servidor recusa", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", HALL);
    const refused = { type: "screenRefused", reason: "notHere" };
    expect(await ana.start(ana.place)).toEqual(refused);
    expect(await ana.start(ROOM)).toEqual(refused);
    const free = server.world.desks().find((desk) => desk.ownerId === null)!;
    const zone = server.world.map.desks.find((desk) => desk.id === free.id)!.zone;
    await ana.go({ x: zone.x + 10, y: zone.y + 10 });
    expect(await ana.start({ kind: "desk", id: free.id })).toEqual(refused);
  });

  it("trocar de mesa acaba com a tela, sem ninguém andar", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", "desk");
    const id = (await ana.start(ana.place)).id;
    const free = server.world.desks().find((desk) => desk.ownerId === null)!;
    ana.tab.send({ type: "claimDesk", deskId: free.id });
    await settle(ana.tab);
    expect(last(ana.tab, "screenEnded")).toMatchObject({ id, reason: "leftPlace" });
  });

  it("a sala e a mesa ao mesmo tempo, cada tela só para os seus", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", "desk");
    const bia = await enter("bia", ana.desk);
    const caio = await enter("caio", IN_ROOM);
    const duda = await enter("duda", IN_ROOM);
    const desk = (await ana.start(ana.place)).id as number;
    const room = (await caio.start(ROOM)).id as number;
    await bia.watch(desk);
    await bia.watch(room);
    await duda.watch(room);
    await duda.watch(desk);
    ana.screen.show(desk, 1);
    caio.screen.show(room, 2);
    await until(bia.screen, 1);
    await until(duda.screen, 2);
    expect(bia.screen.seen).toEqual([1]);
    expect(duda.screen.seen).toEqual([2]);
  });
});

describe("a conexão da tela (#118)", () => {
  it("só para quem está no escritório, com a mesma sessão, e só binária", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    expect(await new ScreenSocket(server, "nada").closed).toBe(4001);
    expect(await new ScreenSocket(server, server.accounts.sessions.create(ana.id)).closed).toBe(4001);
    ana.screen.ws.send("texto");
    expect(await ana.screen.closed).toBe(4000);
    expect(await ana.start(ROOM)).toEqual({ type: "screenRefused", reason: "connection" });
  });

  it("cai com a expulsão, com a sessão e quando o escritório fecha", async () => {
    const { server, enter } = await setup({ sweepMs: 50 });
    const ana = await enter("ana", IN_ROOM);
    server.admin.kick(ana.id);
    await ana.screen.closed;
    const bia = await enter("bia", IN_ROOM);
    server.accounts.sessions.delete(bia.sessionId);
    await bia.screen.closed;
    const caio = await enter("caio", IN_ROOM);
    await servers.splice(0)[0]!.app.close();
    await caio.screen.closed;
  });
});
