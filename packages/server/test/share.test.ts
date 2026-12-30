import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { bridgeSocket, clientSocket, hello, startLiveServer, type LiveServer, type Message, type TestSocket } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";
import { sleep } from "./helpers/wait.js";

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

function goToDesk(server: LiveServer, viewer: TestSocket, ownerId: number): void {
  const desk = server.world.map.desks.find((candidate) => candidate.id === server.world.deskIdOf(ownerId))!;
  viewer.send({ type: "move", x: desk.zone.x + desk.zone.width / 2, y: desk.zone.y + desk.zone.height / 2, dir: "up", moving: false });
}

function goAway(server: LiveServer, viewer: TestSocket): void {
  viewer.send({ type: "move", x: server.world.map.spawn.x, y: server.world.map.spawn.y, dir: "down", moving: false });
}

const sharedWith = (agentId: string, userId: number | null) => (m: Message) =>
  m.type === "agentUpdated" && (m.agent as Message).id === agentId && ((m.agent as Message).sharedWith ?? null) === userId;
const remoteInputs = (bridge: TestSocket) => bridge.messages.filter((m) => m.type === "remoteInput");
const remoteMice = (bridge: TestSocket) => bridge.messages.filter((m) => m.type === "remoteMouse");
const WHEEL = { kind: "wheel", lines: -3, col: 1, row: 2 };

/** Ana com um agente que sabe compartilhar; bia e carla assistindo da mesa dela. */
async function scene(options?: Parameters<typeof startLiveServer>[0], canMouse = true) {
  const server = await live(options);
  const ana = await person(server, "ana");
  const bia = await person(server, "bia");
  const carla = await person(server, "carla");
  const agentId = randomUUID();
  const bridge = bridgeSocket(server, ana.token.token);
  await bridge.opened();
  bridge.send({ ...hello(agentId), canShare: true, canMouse });
  const owner = clientSocket(server, ana.session);
  const biaTab = clientSocket(server, bia.session);
  const carlaTab = clientSocket(server, carla.session);
  for (const tab of [owner, biaTab, carlaTab]) {
    await tab.waitFor((m) => m.type === "welcome" || m.type === "agentAdded", "entrou");
    await tab.waitFor((m) => (m.type === "welcome" && (m.agents as Message[]).some((a) => a.id === agentId)) || (m.type === "agentAdded" && (m.agent as Message).id === agentId), "agente");
  }
  for (const tab of [biaTab, carlaTab]) {
    goToDesk(server, tab, ana.user.id);
    tab.send({ type: "watch", agentId });
  }
  await bridge.waitFor((m) => m.type === "viewers" && m.n === 2, "dois assistindo");
  return { server, ana, bia, carla, agentId, bridge, owner, biaTab, carlaTab };
}

async function shareWithBia(s: Awaited<ReturnType<typeof scene>>) {
  s.bridge.send({ type: "shareChanged", userId: s.bia.user.id });
  await s.carlaTab.waitFor(sharedWith(s.agentId, s.bia.user.id), "todos veem que bia pode digitar");
}

describe("compartilhar o agente (#73)", () => {
  it("o servidor anuncia FEATURE_SHARE e o agente diz se a ponte sabe compartilhar", async () => {
    const s = await scene();
    const welcome = s.owner.messages.find((m) => m.type === "welcome")!;
    expect(welcome.features).toContain("share");
    const info = s.carlaTab.messages.find((m) => m.type === "welcome")!.agents as Message[];
    expect(info.find((a) => a.id === s.agentId)?.canShare ?? s.carlaTab.messages.some((m) => m.type === "agentAdded" && (m.agent as Message).canShare === true)).toBe(true);
  });

  it("o dono vê quem está assistindo cada agente que sabe compartilhar (para escolher quem libera)", async () => {
    const s = await scene();
    const ids = [s.bia.user.id, s.carla.user.id].sort((a, b) => a - b);
    const watchers = (m: Message) => m.type === "agentUpdated" && (m.agent as Message).id === s.agentId && JSON.stringify((m.agent as Message).watchers) === JSON.stringify(ids);
    await s.owner.waitFor(watchers, "bia e carla assistindo");
    s.carlaTab.send({ type: "unwatch" });
    await s.owner.waitFor((m) => m.type === "agentUpdated" && JSON.stringify((m.agent as Message).watchers) === JSON.stringify([s.bia.user.id]), "só bia");
  });

  it("bia liberada e na mesa digita: a ponte recebe com o userId dela; carla, sem permissão, não chega", async () => {
    const s = await scene();
    await shareWithBia(s);
    s.carlaTab.send({ type: "agentInput", agentId: s.agentId, data: "rm -rf /" });
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "oi" });
    await s.bridge.waitFor((m) => m.type === "remoteInput", "input da bia");
    await sleep(100);
    expect(remoteInputs(s.bridge)).toEqual([{ type: "remoteInput", userId: s.bia.user.id, data: "oi" }]);
  });

  it("liberar quem não está assistindo não vale: a ponte recebe shareRevoked", async () => {
    const s = await scene();
    const dani = await person(s.server, "dani");
    s.bridge.send({ type: "shareChanged", userId: dani.user.id });
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado");
    expect(s.carlaTab.messages.some(sharedWith(s.agentId, dani.user.id))).toBe(false);
  });

  it("bia sai da mesa: revoga (ponte e todos), o input seguinte não chega e voltar não devolve a permissão", async () => {
    const s = await scene();
    await shareWithBia(s);
    goAway(s.server, s.biaTab);
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado");
    await s.carlaTab.waitFor(sharedWith(s.agentId, null), "faixa some");
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "depois" });
    goToDesk(s.server, s.biaTab, s.ana.user.id);
    s.biaTab.send({ type: "watch", agentId: s.agentId });
    await s.bridge.waitFor((m) => m.type === "viewers" && m.n === 2, "bia assiste de novo");
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "voltei" });
    await sleep(150);
    expect(remoteInputs(s.bridge)).toEqual([]);
  });

  it("bia para de assistir ou sai do escritório: revoga", async () => {
    const s = await scene();
    await shareWithBia(s);
    s.biaTab.send({ type: "unwatch" });
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado no unwatch");
    s.biaTab.send({ type: "watch", agentId: s.agentId });
    await s.bridge.waitFor((m) => m.type === "viewers" && m.n === 2, "assiste de novo");
    s.bridge.messages.length = 0;
    await shareWithBia(s);
    s.biaTab.ws.close();
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado ao sair");
  });

  it("mesa fechada pelo dono: revoga na hora", async () => {
    const s = await scene();
    await shareWithBia(s);
    s.owner.send({ type: "setDeskClosed", closed: true });
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado");
    await s.carlaTab.waitFor(sharedWith(s.agentId, null), "todos sabem");
  });

  it("o dono tira: todos sabem e o input de bia deixa de chegar", async () => {
    const s = await scene();
    await shareWithBia(s);
    s.bridge.send({ type: "shareChanged", userId: null });
    await s.carlaTab.waitFor(sharedWith(s.agentId, null), "faixa some");
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "x" });
    await sleep(150);
    expect(remoteInputs(s.bridge)).toEqual([]);
  });

  it("segunda aba de bia: a antiga fecha e a permissão acaba; a nova só digita se o dono liberar de novo", async () => {
    const s = await scene();
    await shareWithBia(s);
    const second = clientSocket(s.server, s.bia.session);
    await second.waitFor((m) => m.type === "welcome", "aba nova");
    await s.biaTab.closed;
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado: a aba que assistia fechou");
    goToDesk(s.server, second, s.ana.user.id);
    second.send({ type: "watch", agentId: s.agentId });
    await s.bridge.waitFor((m) => m.type === "viewers" && m.n === 2, "aba nova assiste");
    second.send({ type: "agentInput", agentId: s.agentId, data: "antes" });
    await sleep(100);
    expect(remoteInputs(s.bridge)).toEqual([]);
    s.bridge.send({ type: "shareChanged", userId: s.bia.user.id });
    await s.carlaTab.waitFor(sharedWith(s.agentId, s.bia.user.id), "liberada de novo");
    second.send({ type: "agentInput", agentId: s.agentId, data: "nova" });
    await s.bridge.waitFor((m) => m.type === "remoteInput", "input da aba nova");
    expect(remoteInputs(s.bridge).map((m) => m.data)).toEqual(["nova"]);
  });

  it("aba antiga que demora a fechar (rede caída): a aba nova não herda a permissão", async () => {
    const s = await scene();
    await shareWithBia(s);
    (s.biaTab.ws as unknown as { _socket: { pause(): void } })._socket.pause(); // o fechamento da aba antiga não termina
    const second = clientSocket(s.server, s.bia.session);
    await second.waitFor((m) => m.type === "welcome", "aba nova");
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado ao abrir a aba nova");
  });

  it("a ponte cai: a permissão acaba", async () => {
    const s = await scene();
    await shareWithBia(s);
    s.bridge.ws.terminate();
    await s.carlaTab.waitFor(sharedWith(s.agentId, null), "faixa some");
  });

  it("limites: mais de 4096 bytes numa mensagem se perde; até 16 KB/s por pessoa; nada derruba a conexão", async () => {
    const s = await scene({ now: () => 1_000_000 });
    await shareWithBia(s);
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "é".repeat(3000) }); // 6000 bytes
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "\u001b".repeat(4096) }); // ~24 KB de JSON
    for (let i = 0; i < 4; i++) s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "a".repeat(4096) });
    await s.bridge.waitFor(() => remoteInputs(s.bridge).length >= 4, "entregues");
    await sleep(150);
    const bytes = remoteInputs(s.bridge).reduce((sum, m) => sum + Buffer.byteLength(m.data as string), 0);
    expect(bytes).toBeLessThanOrEqual(16 * 1024);
    expect(remoteInputs(s.bridge).some((m) => (m.data as string).startsWith("é"))).toBe(false);
    expect(s.biaTab.ws.readyState).toBe(s.biaTab.ws.OPEN);
  });

  it("ponte sem canShare: shareChanged é ignorado e nada vai à ponte", async () => {
    const server = await live();
    const ana = await person(server, "ana");
    const bia = await person(server, "bia");
    const agentId = randomUUID();
    const bridge = bridgeSocket(server, ana.token.token);
    await bridge.opened();
    bridge.send(hello(agentId));
    const biaTab = clientSocket(server, bia.session);
    await biaTab.waitFor((m) => m.type === "welcome", "entrou");
    goToDesk(server, biaTab, ana.user.id);
    biaTab.send({ type: "watch", agentId });
    await bridge.waitFor((m) => m.type === "viewers" && m.n === 1, "assistindo");
    bridge.send({ type: "shareChanged", userId: bia.user.id });
    biaTab.send({ type: "agentInput", agentId, data: "oi" });
    await sleep(150);
    expect(remoteInputs(bridge)).toEqual([]);
    expect(biaTab.messages.some(sharedWith(agentId, bia.user.id))).toBe(false);
  });

  it("o agente muda de nome para todos; um nome inválido derruba só a ponte dele (#83)", async () => {
    const s = await scene();
    expect(s.owner.messages.find((m) => m.type === "welcome")!.features).toContain("agentRename");
    const named = (label: string) => (m: Message) => m.type === "agentUpdated" && (m.agent as Message).id === s.agentId && (m.agent as Message).label === label;
    s.bridge.send({ type: "renamed", label: "Vitrine" });
    await s.carlaTab.waitFor(named("Vitrine"), "nome novo");
    s.bridge.send({ type: "renamed", label: "linha\nquebrada" });
    await s.carlaTab.waitFor((m) => m.type === "agentUpdated" && (m.agent as Message).id === s.agentId && (m.agent as Message).connected === false, "ponte derrubada");
    expect(s.carlaTab.messages.some(named("linha\nquebrada"))).toBe(false);
  });
});

describe("rolar e clicar no agente de um colega (#170)", () => {
  it("bia liberada rola e clica: a ponte recebe com o userId dela; carla, que só assiste, não chega", async () => {
    const s = await scene();
    expect(s.owner.messages.find((m) => m.type === "welcome")!.features).toContain("agentMouse");
    s.biaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: WHEEL });
    await shareWithBia(s);
    s.carlaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: WHEEL });
    s.biaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: { kind: "click", col: 4, row: 5 } });
    await s.bridge.waitFor((m) => m.type === "remoteMouse", "mouse da bia");
    await sleep(100);
    expect(remoteMice(s.bridge)).toEqual([{ type: "remoteMouse", userId: s.bia.user.id, mouse: { kind: "click", col: 4, row: 5 } }]);
  });

  it("fora da mesa, ou com a mesa fechada, não chega", async () => {
    const s = await scene();
    await shareWithBia(s);
    goAway(s.server, s.biaTab);
    await s.bridge.waitFor((m) => m.type === "shareRevoked", "revogado");
    s.biaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: WHEEL });
    await sleep(100);
    expect(remoteMice(s.bridge)).toEqual([]);
  });

  it("uma ponte antiga, que não entende o mouse, não recebe", async () => {
    const s = await scene(undefined, false);
    await shareWithBia(s);
    s.biaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: WHEEL });
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "oi" });
    await s.bridge.waitFor((m) => m.type === "remoteInput", "a digitação chega");
    expect(remoteMice(s.bridge)).toEqual([]);
  });

  it("até 25 por segundo; o excesso se perde sem derrubar a conexão nem gastar a cota da digitação", async () => {
    const s = await scene({ now: () => 1_000_000 });
    await shareWithBia(s);
    for (let i = 0; i < 40; i++) s.biaTab.send({ type: "agentMouse", agentId: s.agentId, mouse: WHEEL });
    s.biaTab.send({ type: "agentInput", agentId: s.agentId, data: "oi" });
    await s.bridge.waitFor((m) => m.type === "remoteInput", "a digitação chega");
    expect(remoteMice(s.bridge)).toHaveLength(25);
    expect(s.biaTab.ws.readyState).toBe(s.biaTab.ws.OPEN);
  });

  it("a tela rolada chega a quem assiste, e a quem começa a assistir depois", async () => {
    const s = await scene();
    const frame = { type: "frame", seq: 1, key: true, cols: 20, rows: 2, cursor: { x: 0, y: 0, visible: false }, lines: [[0, "a"], [1, "b"]] };
    const back = (n: number | undefined) => (m: Message) => m.type === "frame" && m.back === n;
    s.bridge.send({ ...frame, back: 12 });
    await s.biaTab.waitFor(back(12), "tela rolada");
    s.carlaTab.messages.length = 0;
    s.carlaTab.send({ type: "watch", agentId: s.agentId });
    await s.carlaTab.waitFor((m) => back(12)(m) && m.key === true, "tela inteira, rolada");
    s.bridge.send({ ...frame, seq: 2, key: false, lines: [] });
    await s.biaTab.waitFor((m) => back(undefined)(m) && m.seq === 2, "de volta ao fim");
    s.carlaTab.messages.length = 0;
    s.carlaTab.send({ type: "watch", agentId: s.agentId });
    await s.carlaTab.waitFor((m) => back(undefined)(m) && m.key === true, "tela inteira, no fim");
  });
});
