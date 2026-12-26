import { randomUUID } from "node:crypto";
import { connect } from "node:net";
import { LEGACY, mapMark } from "@workforces/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { disableUser } from "../src/accounts/index.js";
import type { ServerConfig } from "../src/config.js";
import { TestSocket, bridgeSocket, clientSocket, hello, pickerSocket, startLiveServer, type LiveServer, type Message } from "./helpers/live.js";
import { JSON_HEADERS, ORIGIN, createUser } from "./helpers/setup.js";
import { sleep, waitUntil } from "./helpers/wait.js";

const DAY = 24 * 60 * 60 * 1000;
const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function live(options?: Parameters<typeof startLiveServer>[0]) {
  const server = await startLiveServer(options);
  servers.push(server);
  return server;
}

async function person(server: LiveServer, name: string) {
  const user = await createUser(server.accounts, name);
  return { user, session: server.accounts.sessions.create(user.id), token: server.accounts.tokens.create(user.id, "notebook") };
}

const keyFrame = (seq: number, text: string) => ({
  type: "frame",
  seq,
  key: true,
  cols: 20,
  rows: 2,
  cursor: { x: 0, y: 0, visible: true },
  lines: [[0, text], [1, ""]],
});

const knowsAgent = (agentId: string) => (m: Message) =>
  (m.type === "welcome" && (m.agents as Message[]).some((a) => a.id === agentId)) ||
  (m.type === "agentAdded" && (m.agent as Message).id === agentId);

/** Leva quem assiste para o meio da mesa do dono e pede para assistir (o `move` chega antes do `watch`). */
function watchFromDesk(server: LiveServer, viewer: TestSocket, ownerId: number, agentId: string): void {
  const deskId = server.world.deskIdOf(ownerId);
  const desk = server.world.map.desks.find((candidate) => candidate.id === deskId);
  if (!desk) throw new Error("o dono não tem mesa");
  viewer.send({ type: "move", x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y + desk.zone.height / 2, dir: "up", moving: false });
  viewer.send({ type: "watch", agentId });
}

describe("conexão da ponte", () => {
  it("token inválido fecha com 4001 depois do upgrade", async () => {
    const server = await live();
    expect(await bridgeSocket(server, "wf_errado").closed).toBe(4001);
  });

  it("versão diferente fecha com 4002; mensagem inválida e falta de hello, com 4000", async () => {
    const server = await live({ helloTimeoutMs: 100 });
    const { token } = await person(server, "ana");
    const old = bridgeSocket(server, token.token);
    await old.opened();
    old.send({ ...hello(randomUUID()), protocol: 99 });
    expect(await old.closed).toBe(4002);
    const garbage = bridgeSocket(server, token.token);
    await garbage.opened();
    garbage.send("{");
    expect(await garbage.closed).toBe(4000);
    const silent = bridgeSocket(server, token.token);
    expect(await silent.closed).toBe(4000);
  });

  it("hello de ouvinte (protocolo antigo) fecha com 4000", async () => {
    const server = await live();
    const { token } = await person(server, "ana");
    const socket = bridgeSocket(server, token.token);
    await socket.opened();
    socket.send({ type: "hello", protocol: 2, kind: "listener", aliases: [] });
    expect(await socket.closed).toBe(4000);
  });

  it("pedido de upgrade malformado não derruba o servidor", async () => {
    const server = await live();
    const port = Number(new URL(server.wsBase).port);
    const raw = connect(port, "127.0.0.1");
    raw.on("error", () => {});
    const ended = new Promise<void>((resolve) => {
      raw.on("close", () => resolve());
      setTimeout(resolve, 500);
    });
    raw.write("GET //[ HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n");
    await ended;
    raw.destroy();
    expect((await server.app.inject({ method: "GET", url: "/api/health" })).statusCode).toBe(200);
    expect(await bridgeSocket(server, "wf_errado").closed).toBe(4001);
  });

  it("o /api/health diz a lotação: online no mapa e mesas com dono, mesmo offline (#70)", async () => {
    const server = await live();
    const total = server.world.map.desks.length;
    const ana = await person(server, "ana");
    const health = async () =>
      (await server.app.inject({ method: "GET", url: "/api/health", headers: { authorization: `Bearer ${ana.session}` } })).json().occupancy;
    expect(await health()).toEqual({ online: 0, desksTaken: 0, desksTotal: total });
    const tab = clientSocket(server, ana.session);
    await tab.waitFor((m) => m.type === "welcome", "ana entrou");
    expect(await health()).toEqual({ online: 1, desksTaken: 1, desksTotal: total });
    tab.ws.close();
    await waitUntil(() => server.world.online().length === 0, 5000, "ana saiu");
    expect(await health()).toEqual({ online: 0, desksTaken: 1, desksTotal: total });
  });

  it("sem sessão válida, o /api/health diz só as mesas: o número de pessoas online é só para quem tem conta (#70)", async () => {
    const server = await live();
    const total = server.world.map.desks.length;
    const ana = await person(server, "ana");
    const tab = clientSocket(server, ana.session);
    await tab.waitFor((m) => m.type === "welcome", "ana entrou");
    const health = async (headers: Record<string, string>) => (await server.app.inject({ method: "GET", url: "/api/health", headers })).json().occupancy;
    expect(await health({})).toEqual({ desksTaken: 1, desksTotal: total });
    expect(await health({ authorization: "Bearer wf_errado" })).toEqual({ desksTaken: 1, desksTotal: total });
    expect(await health({ cookie: `wf_session=${ana.session}` })).toEqual({ online: 1, desksTaken: 1, desksTotal: total });
  });

  it("recusa agentId de outra pessoa", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const mine = bridgeSocket(server, ana.token.token);
    await mine.opened();
    mine.send(hello(agentId));
    const viewer = clientSocket(server, ana.session);
    await viewer.waitFor(knowsAgent(agentId), "agente da ana");
    const thief = bridgeSocket(server, bia.token.token);
    await thief.opened();
    thief.send(hello(agentId, "roubado"));
    expect(await thief.closed).toBe(4000);
    expect(viewer.messages.some((m) => m.type === "agentUpdated")).toBe(false);
  });

  it("mensagens demais fecham com 4008", async () => {
    const server = await live();
    const { token } = await person(server, "ana");
    const bridge = bridgeSocket(server, token.token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    for (let i = 0; i < 150; i++) bridge.send({ type: "status", state: i % 2 ? "working" : "idle" });
    expect(await bridge.closed).toBe(4008);
  });
});

describe("conexão do navegador", () => {
  it("o app entra com a sessão por Bearer, sem Origin; token da ponte não serve", async () => {
    const server = await live();
    const { session, token } = await person(server, "ana");
    const app = new TestSocket(`${server.wsBase}/ws/client`, { headers: { authorization: `Bearer ${session}` } });
    await app.waitFor((m) => m.type === "welcome", "welcome do app");
    const withBridgeToken = new TestSocket(`${server.wsBase}/ws/client`, { headers: { authorization: `Bearer ${token.token}` } });
    expect(await withBridgeToken.closed).toBe(4001);
  });

  it("com cookie, a origem continua obrigatória mesmo com Bearer", async () => {
    const server = await live();
    const { session } = await person(server, "ana");
    const mixed = new TestSocket(`${server.wsBase}/ws/client`, { headers: { authorization: `Bearer ${session}`, cookie: `wf_session=${session}` }, origin: "https://malicioso.exemplo" });
    expect(await mixed.closed).toBe(4003);
  });

  it("sem cookie, Origin de outro endereço é recusada mesmo com Bearer (DNS rebinding)", async () => {
    const server = await live();
    const { session } = await person(server, "ana");
    const rebound = new TestSocket(`${server.wsBase}/ws/client`, { headers: { authorization: `Bearer ${session}` }, origin: "http://malicioso.exemplo" });
    expect(await rebound.closed).toBe(4003);
  });

  it("exige a origem do escritório e uma sessão válida", async () => {
    const server = await live();
    const { session } = await person(server, "ana");
    expect(await clientSocket(server, session, "https://malicioso.exemplo").closed).toBe(4003);
    expect(await clientSocket(server, "sessao-falsa").closed).toBe(4001);
  });

  it("uma segunda aba fecha a primeira com 4009", async () => {
    const server = await live();
    const { session } = await person(server, "ana");
    const first = clientSocket(server, session);
    await first.waitFor((m) => m.type === "welcome", "welcome da primeira");
    const second = clientSocket(server, session);
    await second.waitFor((m) => m.type === "welcome", "welcome da segunda");
    expect(await first.closed).toBe(4009);
    expect(second.ws.readyState).toBe(second.ws.OPEN);
  });

  it("o welcome diz a versão 3: um app de antes das plantas (2) vê que é outra, não entra e pede para atualizar (#126)", async () => {
    const server = await live();
    const { session } = await person(server, "ana");
    expect(await clientSocket(server, session).waitFor((m) => m.type === "welcome", "welcome")).toMatchObject({ protocol: 3 });
  });

  it("o welcome leva a marca do mapa que o servidor serve, com o piso escolhido (#126)", async () => {
    const markOf = async (config: Partial<ServerConfig>) => {
      const server = await live({ config });
      const { session } = await person(server, "ana");
      const welcome = await clientSocket(server, session).waitFor((m) => m.type === "welcome", "welcome");
      const { body } = await server.app.inject({ method: "GET", url: "/map/map.tmj" });
      expect(welcome.map).toBe(mapMark(JSON.parse(body)));
      return welcome.map;
    };
    expect(new Set([await markOf({}), await markOf({}), await markOf({ floor: "carpet-blue" })]).size).toBe(2);
  });

  it("o navegador recebe a mesa dele e as mesas do escritório; mesa nova é avisada a todos", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const tab = clientSocket(server, ana.session);
    const welcome = await tab.waitFor((m) => m.type === "welcome", "welcome");
    expect(welcome.me).toMatchObject({ name: "ana", deskId: "mesa-1" });
    expect((welcome.desks as Message[])[0]).toEqual({ id: "mesa-1", ownerId: ana.user.id, ownerName: "ana", closed: false });
    expect((welcome.desks as Message[])).toHaveLength(8);
    // A ponte de quem nunca abriu o escritório também recebe mesa (no hello).
    const bia = await person(server, "bia");
    const bridge = bridgeSocket(server, bia.token.token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    await tab.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === "mesa-2" && (m.desk as Message).ownerName === "bia", "mesa da bia");
  });

  it("sem mesa livre a pessoa entra sem mesa", async () => {
    const server = await live();
    for (let i = 1; i <= 8; i++) {
      const user = await createUser(server.accounts, `pessoa${i}`);
      server.accounts.desks.ensure(user.id, server.world.map.desks.map((desk) => desk.id));
    }
    const caio = await person(server, "caio");
    const welcome = await clientSocket(server, caio.session).waitFor((m) => m.type === "welcome", "welcome");
    expect(welcome.me).toMatchObject({ name: "caio", deskId: null });
  });
  it("falha ao gravar a mesa não derruba a ponte nem o navegador", async () => {
    const server = await live();
    server.accounts.desks.ensure = () => {
      throw new Error("database is locked");
    };
    const ana = await person(server, "ana");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const tab = clientSocket(server, ana.session);
    const welcome = await tab.waitFor(knowsAgent(agentId), "agente registrado");
    expect(welcome.type === "welcome" ? welcome.me : null).toMatchObject({ name: "ana", deskId: null });
    expect(server.logs.some((line) => line.includes("couldn't save the desk"))).toBe(true);
  });

  it("erro do servidor ao abrir a conexão vai para o log e derruba só aquela conexão", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    server.accounts.sessions.lookup = () => {
      throw new Error("banco fora do ar");
    };
    const tab = clientSocket(server, ana.session);
    expect(await tab.closed).toBe(1006);
    expect(server.logs).toContain("error opening the connection /ws/client: banco fora do ar");
  });

  it("reconectar não renova a sessão: a aba vai para o login 14 dias depois da última vez que a página foi aberta", async () => {
    const clock = { now: Date.now() };
    const server = await live({ sweepMs: 50, now: () => clock.now });
    const ana = await person(server, "ana");
    clock.now += 8 * DAY;
    const tab = clientSocket(server, ana.session);
    await tab.waitFor((m) => m.type === "welcome", "welcome");
    clock.now += 6 * DAY + 1_000;
    expect(await tab.closed).toBe(4001);
  });
});

describe("varredura e fechamento", () => {
  it("a varredura derruba o socket aberto por Bearer quando a sessão acaba", async () => {
    const server = await live({ sweepMs: 50 });
    const ana = await person(server, "ana");
    const app = new TestSocket(`${server.wsBase}/ws/client`, { headers: { authorization: `Bearer ${ana.session}` } });
    await app.waitFor((m) => m.type === "welcome", "welcome");
    server.accounts.sessions.delete(ana.session);
    expect(await app.closed).toBe(4001);
  });

  it("fechar o servidor limpa os intervalos da varredura e do heartbeat", async () => {
    // Os intervalos são `unref` (não aparecem em getActiveResourcesInfo): confere pelo par setInterval/clearInterval.
    const created: unknown[] = [];
    const cleared = new Set<unknown>();
    const realSet = globalThis.setInterval;
    const realClear = globalThis.clearInterval;
    const setSpy = vi.spyOn(globalThis, "setInterval").mockImplementation(((...args: Parameters<typeof setInterval>) => {
      const handle = realSet(...args);
      created.push(handle);
      return handle;
    }) as typeof setInterval);
    const clearSpy = vi.spyOn(globalThis, "clearInterval").mockImplementation(((handle?: Parameters<typeof clearInterval>[0]) => {
      cleared.add(handle);
      realClear(handle);
    }) as typeof clearInterval);
    try {
      const server = await startLiveServer({ sweepMs: 50, heartbeatMs: 50 });
      expect(created.length).toBeGreaterThanOrEqual(2);
      await server.app.close();
      expect(created.filter((handle) => !cleared.has(handle))).toEqual([]);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });
});

describe("repasse de quadros", () => {
  it("o visitante vê a tela e nada do que ele manda chega à ponte", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));

    const viewer = clientSocket(server, bia.session);
    await viewer.waitFor(knowsAgent(agentId), "agente na lista");
    watchFromDesk(server, viewer, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 1, "viewers 1");
    bridge.send(keyFrame(1, "OLÁ"));
    const received = await viewer.waitFor((m) => m.type === "frame" && m.seq === 1, "quadro 1");
    expect(received).toMatchObject({ agentId, key: true, lines: [[0, "OLÁ"], [1, ""]] });

    const late = clientSocket(server, ana.session);
    await late.waitFor((m) => m.type === "welcome", "welcome");
    watchFromDesk(server, late, ana.user.id, agentId);
    await late.waitFor((m) => m.type === "frame" && m.key === true && m.seq === 1, "tela guardada");
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 2, "viewers 2");

    viewer.send({ type: "input", agentId, data: "sair\r" });
    expect(await viewer.closed).toBe(4000);
    await bridge.waitFor(() => bridge.messages.filter((m) => m.n === 1).length === 2, "viewers volta a 1");
    expect(bridge.messages.every((m) => m.type === "viewers")).toBe(true);
  });

  it("revogar o token pela API derruba a ponte com 4001", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const viewer = clientSocket(server, ana.session);
    await viewer.waitFor(knowsAgent(agentId), "agente da ana");
    const response = await server.app.inject({
      method: "DELETE",
      url: `/api/tokens/${ana.token.id}`,
      headers: { ...JSON_HEADERS, cookie: `wf_session=${ana.session}` },
      payload: {},
    });
    expect(response.statusCode).toBe(204);
    expect(await bridge.closed).toBe(4001);
    await viewer.waitFor((m) => m.type === "agentUpdated" && (m.agent as Message).connected === false, "agente desconectado");
  });

  it("token revogado antes do hello não registra o agente", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    server.accounts.tokens.revoke(ana.user.id, ana.token.id);
    bridge.send(hello(randomUUID()));
    expect(await bridge.closed).toBe(4001);
  });

  it("conexão que não responde ao ping sai do mapa", async () => {
    const server = await live({ heartbeatMs: 300 });
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const watcher = clientSocket(server, bia.session);
    await watcher.waitFor((m) => m.type === "welcome", "welcome");
    const ghost = new TestSocket(`${server.wsBase}/ws/client`, { headers: { cookie: `wf_session=${ana.session}` }, origin: ORIGIN, autoPong: false });
    await watcher.waitFor((m) => m.type === "playerJoined", "ana entrou");
    await watcher.waitFor((m) => m.type === "playerLeft" && m.playerId === ana.user.id, "ana saiu");
    expect(await ghost.closed).toBe(1006);
  });

  it("conexão que manda mensagens continua viva mesmo sem responder ao ping, e cai quando para", async () => {
    const server = await live({ heartbeatMs: 300 });
    const ana = await person(server, "ana");
    const busy = new TestSocket(`${server.wsBase}/ws/client`, { headers: { cookie: `wf_session=${ana.session}` }, origin: ORIGIN, autoPong: false });
    await busy.waitFor((m) => m.type === "welcome", "welcome");
    const { spawn } = server.world.map;
    for (let i = 0; i < 15; i++) {
      busy.send({ type: "move", x: spawn.x + (i % 2), y: spawn.y, dir: "right", moving: true });
      await sleep(100);
    }
    expect(busy.ws.readyState).toBe(busy.ws.OPEN); // 1,5 s = 5 rodadas de ping sem pong
    expect(await busy.closed).toBe(1006);
  });

  it("desativar a conta derruba ponte e navegador na varredura", async () => {
    const server = await live({ sweepMs: 50 });
    const ana = await person(server, "ana");
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    const viewer = clientSocket(server, ana.session);
    await viewer.waitFor((m) => m.type === "welcome", "welcome");
    const bia = await person(server, "bia");
    const other = clientSocket(server, bia.session);
    await other.waitFor((m) => m.type === "welcome", "welcome da bia");
    disableUser(server.accounts, ana.user.id);
    await other.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === "mesa-1" && (m.desk as Message).ownerId === null, "mesa-1 livre");
    expect(await bridge.closed).toBe(4001);
    expect(await viewer.closed).toBe(4001);
  });

  it("quando a ponte cai, quem assiste é avisado e o agente some depois do prazo", async () => {
    const server = await live({ graceMs: 50 });
    const ana = await person(server, "ana");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const viewer = clientSocket(server, ana.session);
    await viewer.waitFor(knowsAgent(agentId), "agente na lista");
    watchFromDesk(server, viewer, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers", "viewers");
    bridge.ws.close();
    await viewer.waitFor((m) => m.type === "agentUpdated" && (m.agent as Message).connected === false, "reconectando");
    await viewer.waitFor((m) => m.type === "watchEnded" && m.reason === "agent-gone", "watchEnded");
    await viewer.waitFor((m) => m.type === "agentRemoved" && m.agentId === agentId, "agentRemoved");
  });

  it("quando o claude termina (fechamento 1000), o agente some na hora", async () => {
    const server = await live({ graceMs: 60_000 });
    const ana = await person(server, "ana");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const viewer = clientSocket(server, ana.session);
    await viewer.waitFor(knowsAgent(agentId), "agente na lista");
    watchFromDesk(server, viewer, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers", "viewers");
    bridge.ws.close(1000);
    await viewer.waitFor((m) => m.type === "watchEnded" && m.reason === "agent-gone", "watchEnded");
    await viewer.waitFor((m) => m.type === "agentRemoved" && m.agentId === agentId, "agentRemoved");
  });

  it("assistir exige estar perto da mesa do dono; sair de perto encerra a visita", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const viewer = clientSocket(server, bia.session);
    await viewer.waitFor(knowsAgent(agentId), "agente na lista");

    viewer.send({ type: "watch", agentId }); // bia ainda está na entrada, longe da mesa
    await viewer.waitFor((m) => m.type === "watchEnded" && m.reason === "left-zone", "recusado de longe");
    expect(bridge.messages.some((m) => m.type === "viewers")).toBe(false);

    watchFromDesk(server, viewer, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 1, "viewers 1");
    viewer.send({ type: "move", x: server.world.map.spawn.x, y: server.world.map.spawn.y, dir: "down", moving: true });
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 0, "viewers 0");
    await viewer.waitFor(() => viewer.messages.filter((m) => m.type === "watchEnded" && m.reason === "left-zone").length === 2, "saiu de perto");
  });

  it("agente de quem não tem mesa não pode ser assistido", async () => {
    const server = await live();
    const ids = server.world.map.desks.map((desk) => desk.id);
    const bia = await person(server, "bia");
    server.accounts.desks.ensure(bia.user.id, ids);
    for (let i = 1; i <= 7; i++) server.accounts.desks.ensure((await createUser(server.accounts, `pessoa${i}`)).id, ids);
    const caio = await person(server, "caio");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, caio.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const viewer = clientSocket(server, bia.session);
    await viewer.waitFor(knowsAgent(agentId), "agente do caio");
    expect(server.world.deskIdOf(caio.user.id)).toBeNull();
    const desk = server.world.map.desks[0]!;
    viewer.send({ type: "move", x: desk.zone.x + 8, y: desk.zone.y + 8, dir: "up", moving: false });
    viewer.send({ type: "watch", agentId });
    await viewer.waitFor((m) => m.type === "watchEnded" && m.reason === "left-zone", "recusado");
    expect(bridge.messages.some((m) => m.type === "viewers")).toBe(false);
  });
});

describe("presença e movimento", () => {
  it("quem entra e quem anda aparece para os outros, dentro dos limites do mapa", async () => {
    const server = await live();
    const { spawn, widthPx } = server.world.map;
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    const anaWelcome = await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    expect(anaWelcome.players).toEqual([{ id: ana.user.id, name: "ana", x: spawn.x, y: spawn.y, dir: "down", moving: false, appearance: null }]);
    const biaTab = clientSocket(server, bia.session);
    const biaWelcome = await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    expect((biaWelcome.players as Message[]).map((p) => p.name).sort()).toEqual(["ana", "bia"]);
    await anaTab.waitFor((m) => m.type === "playerJoined" && (m.player as Message).name === "bia", "bia entrou");

    biaTab.send({ type: "move", x: 99_999, y: -5, dir: "right", moving: true });
    const moved = await anaTab.waitFor((m) => m.type === "playerMoved", "bia andou");
    expect(moved).toEqual({ type: "playerMoved", playerId: bia.user.id, x: widthPx, y: 0, dir: "right", moving: true });
    expect(biaTab.messages.some((m) => m.type === "playerMoved")).toBe(false);

    biaTab.ws.close();
    await anaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "bia saiu");
    const again = clientSocket(server, bia.session);
    const back = await again.waitFor((m) => m.type === "welcome", "bia voltou");
    expect((back.players as Message[]).find((p) => p.id === bia.user.id)).toMatchObject({ x: widthPx, y: 0, moving: false });
  });

  it("a aparência guardada vai no welcome e no playerJoined; quem nunca escolheu vem com null", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    server.accounts.appearances.set(bia.user.id, LEGACY[5]!);
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    const biaWelcome = await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const players = biaWelcome.players as Message[];
    expect(players.find((p) => p.id === bia.user.id)!.appearance).toEqual(LEGACY[5]);
    expect(players.find((p) => p.id === ana.user.id)!.appearance).toBeNull();
    const joined = await anaTab.waitFor((m) => m.type === "playerJoined", "bia entrou");
    expect((joined.player as Message).appearance).toEqual(LEGACY[5]);
  });

  it("um PUT aceito faz todos os conectados receberem playerAppearance", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    const biaTab = clientSocket(server, bia.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const response = await server.app.inject({
      method: "PUT",
      url: "/api/me/appearance",
      headers: { ...JSON_HEADERS, cookie: `wf_session=${ana.session}` },
      payload: LEGACY[2],
    });
    expect(response.statusCode).toBe(204);
    const expected = { type: "playerAppearance", playerId: ana.user.id, appearance: LEGACY[2] };
    expect(await anaTab.waitFor((m) => m.type === "playerAppearance", "aviso para a ana")).toEqual(expected);
    expect(await biaTab.waitFor((m) => m.type === "playerAppearance", "aviso para a bia")).toEqual(expected);
  });

  it("trocar o nome avisa todos com playerRenamed, e quem chega depois já vê o nome novo no jogador, na mesa e nos agentes", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const carla = await person(server, "carla");
    const agentId = randomUUID();
    const anaTab = clientSocket(server, ana.session);
    const biaTab = clientSocket(server, bia.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    await biaTab.waitFor(knowsAgent(agentId), "agente da ana");
    const response = await server.app.inject({
      method: "PUT",
      url: "/api/me/name",
      headers: { ...JSON_HEADERS, cookie: `wf_session=${ana.session}` },
      payload: { name: "Chefe" },
    });
    expect(response.statusCode).toBe(200);
    const expected = { type: "playerRenamed", playerId: ana.user.id, name: "Chefe" };
    expect(await anaTab.waitFor((m) => m.type === "playerRenamed", "aviso para a ana")).toEqual(expected);
    expect(await biaTab.waitFor((m) => m.type === "playerRenamed", "aviso para a bia")).toEqual(expected);
    const carlaTab = clientSocket(server, carla.session);
    const welcome = await carlaTab.waitFor((m) => m.type === "welcome", "welcome da carla");
    expect((welcome.players as Message[]).find((p) => p.id === ana.user.id)).toMatchObject({ name: "Chefe" });
    expect((welcome.desks as Message[]).find((d) => d.ownerId === ana.user.id)).toMatchObject({ ownerName: "Chefe" });
    expect((welcome.agents as Message[]).find((a) => a.id === agentId)).toMatchObject({ ownerName: "Chefe" });
  });

  it("ponte que já estava conectada antes da troca de nome registra o agente novo com o nome novo", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    const response = await server.app.inject({
      method: "PUT",
      url: "/api/me/name",
      headers: { ...JSON_HEADERS, cookie: `wf_session=${ana.session}` },
      payload: { name: "Chefe" },
    });
    expect(response.statusCode).toBe(200);
    const agentId = randomUUID();
    bridge.send(hello(agentId));
    const added = await biaTab.waitFor((m) => m.type === "agentAdded" && (m.agent as Message).id === agentId, "agente novo");
    expect(added.agent).toMatchObject({ ownerName: "Chefe" });
  });

  it("segunda aba não faz a pessoa sair nem entrar de novo", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const watcher = clientSocket(server, bia.session);
    await watcher.waitFor((m) => m.type === "welcome", "welcome");
    const first = clientSocket(server, ana.session);
    await watcher.waitFor((m) => m.type === "playerJoined", "ana entrou");
    const second = clientSocket(server, ana.session);
    expect(await first.closed).toBe(4009);
    await second.waitFor((m) => m.type === "welcome", "segunda aba");
    await sleep(100);
    expect(watcher.messages.filter((m) => m.type === "playerJoined")).toHaveLength(1);
    expect(watcher.messages.some((m) => m.type === "playerLeft")).toBe(false);
  });

  it("agente aparece como dono fora até o dono abrir o escritório", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const watcher = clientSocket(server, bia.session);
    await watcher.waitFor((m) => m.type === "welcome", "welcome");
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    await watcher.waitFor((m) => m.type === "agentAdded" && (m.agent as Message).ownerAway === true, "dono fora");
    const anaTab = clientSocket(server, ana.session);
    await watcher.waitFor((m) => m.type === "agentUpdated" && (m.agent as Message).ownerAway === false, "dono chegou");
    anaTab.ws.close();
    await watcher.waitFor(
      () => watcher.messages.filter((m) => m.type === "agentUpdated" && (m.agent as Message).ownerAway === true).length === 1,
      "dono saiu",
    );
  });

  it("movimento demais fecha com 4008", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const tab = clientSocket(server, ana.session);
    await tab.waitFor((m) => m.type === "welcome", "welcome");
    for (let i = 0; i < 25; i++) tab.send({ type: "move", x: i, y: 10, dir: "right", moving: true });
    expect(await tab.closed).toBe(4008);
  });
});

describe("chat", () => {
  it("a mensagem vai para todos, com o nome de quem mandou, e quem chega depois recebe o histórico", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    biaTab.send({ type: "chat", text: "bom dia!" });
    const received = await anaTab.waitFor((m) => m.type === "chat", "chat na ana");
    expect(received).toMatchObject({ type: "chat", id: 1, fromId: bia.user.id, name: "bia", text: "bom dia!" });
    await biaTab.waitFor((m) => m.type === "chat", "chat de volta na bia");
    expect(server.logs.join("\n")).not.toContain("bom dia");
    anaTab.ws.close();
    const later = clientSocket(server, ana.session);
    const welcome = await later.waitFor((m) => m.type === "welcome", "welcome de novo");
    expect(welcome.chat).toEqual([expect.objectContaining({ id: 1, name: "bia", text: "bom dia!" })]);
  });

  it("chat inválido fecha com 4000 e chat demais com 4008", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const first = clientSocket(server, ana.session);
    await first.waitFor((m) => m.type === "welcome", "welcome");
    first.send({ type: "chat", text: " oi" });
    expect(await first.closed).toBe(4000);
    const second = clientSocket(server, ana.session);
    await second.waitFor((m) => m.type === "welcome", "welcome");
    for (let i = 0; i < 6; i++) second.send({ type: "chat", text: `oi ${i}` });
    expect(await second.closed).toBe(4008);
  });
});

describe("chat: limites por pessoa e remetente", () => {
  it("a cota de chat não zera ao reconectar", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const first = clientSocket(server, ana.session);
    await first.waitFor((m) => m.type === "welcome", "welcome");
    for (let i = 0; i < 4; i++) first.send({ type: "chat", text: `oi ${i}` });
    const second = clientSocket(server, ana.session);
    await second.waitFor((m) => m.type === "welcome", "welcome da segunda aba");
    expect(await first.closed).toBe(4009);
    second.send({ type: "chat", text: "mais um" });
    second.send({ type: "chat", text: "e outro" });
    expect(await second.closed).toBe(4008);
  });

  it("reconectar em laço fecha com 4008", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    let last = 0;
    for (let i = 0; i < 21; i++) {
      const tab = clientSocket(server, ana.session);
      const outcome = await Promise.race([tab.waitFor((m) => m.type === "welcome", `welcome ${i}`).then(() => 0), tab.closed]);
      last = outcome;
    }
    expect(last).toBe(4008);
  });

  it("o remetente vem da sessão, não da mensagem", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    biaTab.send({ type: "chat", text: "oi", fromId: ana.user.id, name: "ana" });
    const received = await anaTab.waitFor((m) => m.type === "chat", "chat na ana");
    expect(received).toMatchObject({ fromId: bia.user.id, name: "bia", text: "oi" });
  });
});

describe("mesa fechada", () => {
  it("fechar tira quem assiste, para os quadros, recusa novas visitas e avisa todo mundo; abrir libera", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const owner = clientSocket(server, ana.session);
    await owner.waitFor((m) => m.type === "welcome", "welcome da ana");
    const viewer = clientSocket(server, bia.session);
    await viewer.waitFor(knowsAgent(agentId), "agente na lista");
    watchFromDesk(server, viewer, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 1, "viewers 1");
    const deskId = server.world.deskIdOf(ana.user.id);
    const deskClosed = (closed: boolean) => (m: Message) => m.type === "deskUpdated" && (m.desk as Message).id === deskId && (m.desk as Message).closed === closed;

    owner.send({ type: "setDeskClosed", closed: true });
    await viewer.waitFor((m) => m.type === "watchEnded" && m.reason === "desk-closed", "visita encerrada");
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 0, "viewers 0");
    await viewer.waitFor(deskClosed(true), "mesa fechada para quem visita");
    await owner.waitFor(deskClosed(true), "mesa fechada para a dona");
    expect(server.accounts.desks.closedOwners()).toEqual(new Set([ana.user.id]));

    viewer.send({ type: "watch", agentId });
    await viewer.waitFor(() => viewer.messages.filter((m) => m.type === "watchEnded" && m.reason === "desk-closed").length === 2, "nova visita recusada");
    expect(bridge.messages.filter((m) => m.type === "viewers")).toHaveLength(2);

    const caio = await person(server, "caio");
    const third = clientSocket(server, caio.session);
    const welcome = await third.waitFor((m) => m.type === "welcome", "welcome do caio");
    expect((welcome.desks as Message[]).find((desk) => desk.id === deskId)).toMatchObject({ closed: true });

    owner.send({ type: "setDeskClosed", closed: false });
    await viewer.waitFor(deskClosed(false), "mesa aberta");
    viewer.send({ type: "watch", agentId });
    await bridge.waitFor(() => bridge.messages.filter((m) => m.type === "viewers" && m.n === 1).length === 2, "visita de novo");
  });
});

describe("digitando (#57)", () => {
  const typingOf = (tab: TestSocket, playerId: number) => tab.messages.filter((m) => m.type === "playerTyping" && m.playerId === playerId);

  async function twoPeople(options?: Parameters<typeof startLiveServer>[0]) {
    const server = await live(options);
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    const welcome = await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    return { server, ana, bia, anaTab, biaTab, welcome };
  }

  it("o welcome anuncia que o servidor entende o typing", async () => {
    const { welcome } = await twoPeople();
    expect(welcome.features).toContain("typing");
  });

  it("repassa só quando o estado muda, e não devolve a quem digita", async () => {
    const clock = { now: Date.now() };
    const { bia, anaTab, biaTab } = await twoPeople({ now: () => clock.now });
    biaTab.send({ type: "typing", active: true });
    biaTab.send({ type: "typing", active: true });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 1, 5000, "o primeiro playerTyping na ana");
    clock.now += 1_100; // um segundo novo para o limite de 2 por segundo
    biaTab.send({ type: "typing", active: false });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 2, 5000, "dois playerTyping na ana");
    biaTab.send({ type: "chat", text: "marca" });
    await anaTab.waitFor((m) => m.type === "chat", "a marca");
    expect(typingOf(anaTab, bia.user.id).map((m) => m.active)).toEqual([true, false]);
    expect(typingOf(biaTab, bia.user.id)).toEqual([]);
  });

  it("sem o aviso de novo, o digitando vence e todos recebem active false", async () => {
    const clock = { now: Date.now() };
    const { bia, anaTab, biaTab } = await twoPeople({ typingSweepMs: 20, now: () => clock.now });
    biaTab.send({ type: "typing", active: true });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 1, 5000, "active true");
    clock.now += 6_000;
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 2, 5000, "active false pelo prazo");
    expect(typingOf(anaTab, bia.user.id)[1]).toMatchObject({ active: false });
  });

  it("mandar uma mensagem no chat limpa o digitando", async () => {
    const { bia, anaTab, biaTab } = await twoPeople();
    biaTab.send({ type: "typing", active: true });
    biaTab.send({ type: "chat", text: "bom dia" });
    await anaTab.waitFor((m) => m.type === "chat", "o chat");
    biaTab.send({ type: "typing", active: true });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 2, 5000, "active true de novo");
    expect(typingOf(anaTab, bia.user.id).map((m) => m.active)).toEqual([true, true]);
  });

  it("sair limpa o digitando", async () => {
    const { server, bia, anaTab, biaTab } = await twoPeople();
    biaTab.send({ type: "typing", active: true });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 1, 5000, "active true");
    biaTab.ws.close();
    await anaTab.waitFor((m) => m.type === "playerLeft", "playerLeft");
    const again = clientSocket(server, bia.session);
    await again.waitFor((m) => m.type === "welcome", "welcome de novo");
    again.send({ type: "typing", active: true });
    await waitUntil(() => typingOf(anaTab, bia.user.id).length === 2, 5000, "active true depois de voltar");
  });

  it("typing demais é descartado sem derrubar a conexão", async () => {
    const { bia, anaTab, biaTab } = await twoPeople();
    for (let i = 0; i < 10; i++) biaTab.send({ type: "typing", active: i % 2 === 0 });
    biaTab.send({ type: "chat", text: "ainda aqui" });
    const chat = await anaTab.waitFor((m) => m.type === "chat", "o chat depois dos typing");
    expect(chat).toMatchObject({ text: "ainda aqui" });
    expect(typingOf(anaTab, bia.user.id).length).toBeLessThanOrEqual(2);
    expect(biaTab.ws.readyState).toBe(biaTab.ws.OPEN);
  });
});

describe("status da pessoa (#60)", () => {
  const statusOf = (tab: TestSocket, playerId: number) => tab.messages.filter((m) => m.type === "playerStatus" && m.playerId === playerId);

  async function twoPeople(options?: Parameters<typeof startLiveServer>[0]) {
    const server = await live(options);
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    const welcome = await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    return { server, ana, bia, anaTab, biaTab, welcome };
  }

  it("o welcome anuncia que o servidor entende status", async () => {
    const { welcome } = await twoPeople();
    expect(welcome.features).toContain("status");
  });

  it("repassa playerStatus só quando muda, não devolve a quem mudou, e quem entra depois já vê no welcome", async () => {
    const { server, ana, anaTab, biaTab } = await twoPeople();
    anaTab.send({ type: "setStatus", status: "busy" });
    anaTab.send({ type: "setStatus", status: "busy" });
    await waitUntil(() => statusOf(biaTab, ana.user.id).length === 1, 5000, "playerStatus busy na bia");
    anaTab.send({ type: "chat", text: "marca" });
    await biaTab.waitFor((m) => m.type === "chat", "a marca");
    expect(statusOf(biaTab, ana.user.id)).toEqual([{ type: "playerStatus", playerId: ana.user.id, status: "busy" }]);
    expect(statusOf(anaTab, ana.user.id)).toEqual([]);

    const caio = await person(server, "caio");
    const caioTab = clientSocket(server, caio.session);
    const welcome = await caioTab.waitFor((m) => m.type === "welcome", "welcome do caio");
    expect((welcome.players as Message[]).find((p) => p.id === ana.user.id)).toMatchObject({ status: "busy" });
  });

  it("setStatus demais é descartado sem derrubar a conexão", async () => {
    const { ana, anaTab, biaTab } = await twoPeople();
    for (let i = 0; i < 10; i++) anaTab.send({ type: "setStatus", status: i % 2 === 0 ? "busy" : "away" });
    anaTab.send({ type: "chat", text: "ainda aqui" });
    const chat = await biaTab.waitFor((m) => m.type === "chat", "o chat depois dos setStatus");
    expect(chat).toMatchObject({ text: "ainda aqui" });
    expect(statusOf(biaTab, ana.user.id).length).toBeGreaterThanOrEqual(1);
    expect(statusOf(biaTab, ana.user.id).length).toBeLessThanOrEqual(2);
    expect(anaTab.ws.readyState).toBe(anaTab.ws.OPEN);
  });
});

describe("reações (#59)", () => {
  const reactionsOf = (tab: TestSocket, playerId: number) => tab.messages.filter((m) => m.type === "playerReacted" && m.playerId === playerId);

  async function twoPeople(options?: Parameters<typeof startLiveServer>[0]) {
    const server = await live(options);
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    const welcome = await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    return { server, ana, bia, anaTab, biaTab, welcome };
  }

  it("o welcome anuncia que o servidor entende reações", async () => {
    const { welcome } = await twoPeople();
    expect(welcome.features).toContain("reactions");
  });

  it("repassa playerReacted aos outros e não devolve a quem reagiu", async () => {
    const { ana, anaTab, biaTab } = await twoPeople();
    anaTab.send({ type: "react", reaction: "thumbs" });
    await waitUntil(() => reactionsOf(biaTab, ana.user.id).length === 1, 5000, "playerReacted na bia");
    anaTab.send({ type: "chat", text: "marca" });
    await biaTab.waitFor((m) => m.type === "chat", "a marca na bia");
    await anaTab.waitFor((m) => m.type === "chat", "a marca na ana");
    expect(reactionsOf(biaTab, ana.user.id)).toEqual([{ type: "playerReacted", playerId: ana.user.id, reaction: "thumbs" }]);
    expect(reactionsOf(anaTab, ana.user.id)).toEqual([]);
  });

  it("excesso de reações é descartado (2 por segundo) sem derrubar a conexão", async () => {
    const clock = { now: Date.now() };
    const { ana, anaTab, biaTab } = await twoPeople({ now: () => clock.now });
    for (let i = 0; i < 5; i++) anaTab.send({ type: "react", reaction: "heart" });
    anaTab.send({ type: "chat", text: "ainda aqui" });
    const chat = await biaTab.waitFor((m) => m.type === "chat", "o chat depois das reações");
    expect(chat).toMatchObject({ text: "ainda aqui" });
    expect(reactionsOf(biaTab, ana.user.id)).toHaveLength(2);
    expect(anaTab.ws.readyState).toBe(anaTab.ws.OPEN);
  });
});

describe("trocar de mesa (#63)", () => {
  async function twoPeople() {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = clientSocket(server, ana.session);
    const anaWelcome = await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    return { server, ana, bia, anaTab, biaTab, anaWelcome };
  }
  const deskUpdate = (id: string, ownerId: number | null) => (m: Message) =>
    m.type === "deskUpdated" && (m.desk as Message).id === id && (m.desk as Message).ownerId === ownerId;

  it("o welcome anuncia; a mesa livre fica com quem pediu, a antiga fica livre, e todos ficam sabendo", async () => {
    const { server, ana, anaTab, biaTab, anaWelcome } = await twoPeople();
    expect(anaWelcome.features).toContain("claimDesk");
    const before = server.world.deskIdOf(ana.user.id)!;
    expect(before).toBe("mesa-1");
    anaTab.send({ type: "claimDesk", deskId: "mesa-5" });
    for (const tab of [anaTab, biaTab]) {
      await tab.waitFor(deskUpdate("mesa-5", ana.user.id), "mesa nova");
      await tab.waitFor(deskUpdate("mesa-1", null), "mesa antiga livre");
    }
    expect(server.world.deskIdOf(ana.user.id)).toBe("mesa-5");
    expect(server.accounts.desks.owners().get("mesa-5")).toMatchObject({ id: ana.user.id });
  });

  it("a mesa de outra pessoa é recusada com taken, uma que não existe com unknown, e nada muda", async () => {
    const { server, bia, biaTab } = await twoPeople();
    biaTab.send({ type: "claimDesk", deskId: "mesa-1" });
    await biaTab.waitFor((m) => m.type === "deskClaimFailed" && m.deskId === "mesa-1" && m.reason === "taken", "recusa taken");
    biaTab.send({ type: "claimDesk", deskId: "mesa-99" });
    await biaTab.waitFor((m) => m.type === "deskClaimFailed" && m.deskId === "mesa-99" && m.reason === "unknown", "recusa unknown");
    expect(server.world.deskIdOf(bia.user.id)).toBe("mesa-2");
  });

  it("quem assistia um agente da pessoa e ficou fora da zona nova deixa de assistir; a mesa fechada continua fechada", async () => {
    const { server, ana, anaTab, biaTab } = await twoPeople();
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    await biaTab.waitFor(knowsAgent(agentId), "agente na lista");
    watchFromDesk(server, biaTab, ana.user.id, agentId);
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 1, "viewers 1");
    anaTab.send({ type: "claimDesk", deskId: "mesa-8" });
    await biaTab.waitFor((m) => m.type === "watchEnded" && m.agentId === agentId && m.reason === "left-zone", "visita encerrada");
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 0, "viewers 0");

    anaTab.send({ type: "setDeskClosed", closed: true });
    await biaTab.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === "mesa-8" && (m.desk as Message).closed === true, "mesa-8 fechada");
    anaTab.send({ type: "claimDesk", deskId: "mesa-6" });
    await biaTab.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === "mesa-6" && (m.desk as Message).closed === true, "mesa-6 fechada também");
  });
});

describe("escolher a mesa ao entrar (#68)", () => {
  const welcomes = (tab: TestSocket) => tab.messages.filter((m) => m.type === "welcome");
  /** Ocupa as mesas do mapa com contas que entram pelo app antigo (primeira mesa livre). */
  async function fill(server: LiveServer, count: number) {
    const people = [];
    for (let i = 0; i < count; i++) {
      const someone = await person(server, `p${i}`);
      const tab = clientSocket(server, someone.session);
      await tab.waitFor((m) => m.type === "welcome", `welcome de p${i}`);
      people.push({ ...someone, tab });
    }
    return people;
  }

  it("quem não tem mesa escolhe antes de entrar: ninguém a vê até a claimDesk; depois, welcome completo e playerJoined", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const anaTab = pickerSocket(server, ana.session);
    const first = await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    expect(first.choosing).toBe(true);
    expect((first.me as Message).deskId).toBeNull();
    expect((first.players as Message[]).some((p) => p.id === ana.user.id)).toBe(false);
    expect(server.world.isOnline(ana.user.id)).toBe(false);
    expect(server.world.deskIdOf(ana.user.id)).toBeNull();

    // Mensagens além da claimDesk são ignoradas sem derrubar a conexão, e ela continua invisível.
    anaTab.send({ type: "move", x: 100, y: 100, dir: "down", moving: false });
    anaTab.send({ type: "chat", text: "oi" });
    await sleep(100);
    expect(biaTab.messages.some((m) => m.type === "playerMoved" || m.type === "chat" || m.type === "playerJoined")).toBe(false);

    anaTab.send({ type: "claimDesk", deskId: "mesa-4" });
    await waitUntil(() => welcomes(anaTab).length === 2, 5000, "segundo welcome");
    const second = welcomes(anaTab)[1]!;
    expect(second.choosing).toBeUndefined();
    expect((second.me as Message).deskId).toBe("mesa-4");
    expect((second.players as Message[]).some((p) => p.id === ana.user.id)).toBe(true);
    await biaTab.waitFor((m) => m.type === "playerJoined" && (m.player as Message).id === ana.user.id, "playerJoined da ana");
    await biaTab.waitFor((m) => m.type === "deskUpdated" && (m.desk as Message).id === "mesa-4" && (m.desk as Message).ownerId === ana.user.id, "mesa-4 da ana");

    // Quem já tem mesa entra direto da próxima vez.
    anaTab.ws.close();
    await anaTab.closed;
    const again = pickerSocket(server, ana.session);
    const back = await again.waitFor((m) => m.type === "welcome", "welcome de volta");
    expect(back.choosing).toBeUndefined();
    expect((back.me as Message).deskId).toBe("mesa-4");
  });

  it("fechar no meio da escolha não manda playerLeft; a mesa pedida que já tem dono dá taken e a pessoa continua escolhendo", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const anaTab = pickerSocket(server, ana.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    anaTab.send({ type: "claimDesk", deskId: "mesa-1" });
    await anaTab.waitFor((m) => m.type === "deskClaimFailed" && m.reason === "taken", "taken");
    expect(anaTab.ws.readyState).toBe(anaTab.ws.OPEN);
    anaTab.ws.close();
    await anaTab.closed;
    await sleep(100);
    expect(biaTab.messages.some((m) => m.type === "playerLeft")).toBe(false);
  });

  it("escritório cheio: quem não tem mesa é fechado com 4010; quem tem mesa entra; sem o parâmetro, o app antigo entra sem mesa", async () => {
    const server = await live();
    await fill(server, server.world.map.desks.length);
    const zeca = await person(server, "zeca");
    expect(await pickerSocket(server, zeca.session).closed).toBe(4010);
    const old = clientSocket(server, zeca.session);
    const welcome = await old.waitFor((m) => m.type === "welcome", "welcome do app antigo");
    expect((welcome.me as Message).deskId).toBeNull();
  });

  it("dois escolhendo e uma mesa livre: quem pega primeiro entra; o outro é fechado com 4010 na hora", async () => {
    const server = await live();
    await fill(server, server.world.map.desks.length - 1);
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const anaTab = pickerSocket(server, ana.session);
    const biaTab = pickerSocket(server, bia.session);
    await anaTab.waitFor((m) => m.type === "welcome", "welcome da ana");
    await biaTab.waitFor((m) => m.type === "welcome", "welcome da bia");
    const free = server.world.desks().find((d) => d.ownerId === null)!.id;
    anaTab.send({ type: "claimDesk", deskId: free });
    await waitUntil(() => welcomes(anaTab).length === 2, 5000, "ana entrou");
    expect(await biaTab.closed).toBe(4010);
  });

  it("quem estava no mapa sem mesa (app antigo, lotado) e reabre pelo app novo sem escolher sai do mapa ao fechar", async () => {
    const server = await live();
    const [p0, p1] = await fill(server, server.world.map.desks.length);
    const zeca = await person(server, "zeca");
    const old = clientSocket(server, zeca.session);
    await old.waitFor((m) => m.type === "welcome", "zeca sem mesa pelo app antigo");
    expect(server.world.isOnline(zeca.user.id)).toBe(true);
    // Uma mesa fica livre: o p0 sai e a conta dele é desativada.
    disableUser(server.accounts, p0!.user.id);
    server.world.setDesk(p0!.user, null);
    const biaTab = p1!.tab;
    const picker = pickerSocket(server, zeca.session);
    const welcome = await picker.waitFor((m) => m.type === "welcome", "zeca escolhendo");
    expect(welcome.choosing).toBe(true);
    expect(await old.closed).toBe(4009);
    picker.ws.close();
    await picker.closed;
    await biaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === zeca.user.id, "zeca saiu do mapa");
    expect(server.world.isOnline(zeca.user.id)).toBe(false);
  });

  it("a ponte da própria pessoa ganha a última mesa no meio da escolha: ela entra com essa mesa, sem ser fechada", async () => {
    const server = await live();
    const [, p1] = await fill(server, server.world.map.desks.length - 1);
    const ana = await person(server, "ana");
    const tab = pickerSocket(server, ana.session);
    await tab.waitFor((m) => m.type === "welcome" && m.choosing === true, "ana escolhendo");
    const free = server.world.desks().find((d) => d.ownerId === null)!.id;
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    await waitUntil(() => tab.messages.filter((m) => m.type === "welcome").length === 2, 5000, "ana entrou pela mesa da ponte");
    const second = tab.messages.filter((m) => m.type === "welcome")[1]!;
    expect((second.me as Message).deskId).toBe(free);
    expect(second.choosing).toBeUndefined();
    await p1!.tab.waitFor((m) => m.type === "playerJoined" && (m.player as Message).id === ana.user.id, "os outros a veem");
    expect(tab.ws.readyState).toBe(tab.ws.OPEN);
  });

  it("quem já tem mesa entra direto, sem choosing", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const old = clientSocket(server, ana.session);
    await old.waitFor((m) => m.type === "welcome", "primeira entrada pelo app antigo");
    old.ws.close();
    await old.closed;
    const tab = pickerSocket(server, ana.session);
    const welcome = await tab.waitFor((m) => m.type === "welcome", "welcome");
    expect(welcome.choosing).toBeUndefined();
    expect((welcome.me as Message).deskId).toBe("mesa-1");
  });
});
