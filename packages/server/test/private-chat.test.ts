import { PRIVATE_HISTORY, type PrivateEntry } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { PrivateLog } from "../src/realtime/private-log.js";
import { clientSocket, pickerSocket, startLiveServer, type LiveServer } from "./helpers/live.js";
import { JSON_HEADERS, createUser } from "./helpers/setup.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

async function setup() {
  const server = await startLiveServer();
  servers.push(server);
  const person = async (name: string) => {
    const user = await createUser(server.accounts, name);
    return { user, sessionId: server.accounts.sessions.create(user.id) };
  };
  const tab = async (sessionId: string) => {
    const socket = clientSocket(server, sessionId);
    await socket.waitFor((m) => m.type === "welcome", "welcome");
    return socket;
  };
  return { server, person, tab };
}

describe("mensagens privadas (#76)", () => {
  it("ana manda para bia: só bia e ana recebem; carla online não recebe", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    anaTab.send({ type: "privateChat", toId: bia.user.id, text: "só entre nós" });
    const onBia = await biaTab.waitFor((m) => m.type === "privateChat", "privada na bia");
    const onAna = await anaTab.waitFor((m) => m.type === "privateChat", "confirmação na ana");
    expect(onBia).toMatchObject({ type: "privateChat", id: 1, fromId: ana.user.id, toId: bia.user.id, name: "ana", text: "só entre nós" });
    expect(onAna).toEqual(onBia);

    // Manda um chat geral e espera chegar na carla: garante que nada anterior ficou na fila.
    anaTab.send({ type: "chat", text: "oi sala" });
    await carlaTab.waitFor((m) => m.type === "chat" && m.text === "oi sala", "chat geral na carla");
    expect(carlaTab.messages.filter((m) => m.type === "privateChat")).toEqual([]);
  });

  it("welcome anuncia a feature, traz o histórico só dos pares da pessoa e mantém ao reconectar", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);

    expect(anaTab.messages[0]!.features as string[]).toContain("privateChat");
    anaTab.send({ type: "privateChat", toId: bia.user.id, text: "segredo" });
    await biaTab.waitFor((m) => m.type === "privateChat", "privada na bia");

    const carlaTab = await tab(carla.sessionId);
    const carlaWelcome = carlaTab.messages.find((m) => m.type === "welcome")!;
    expect(carlaWelcome.features as string[]).toContain("privateChat");
    expect(carlaWelcome.privateChats).toEqual([]);

    biaTab.ws.close();
    await anaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "bia saiu");
    const biaBack = await tab(bia.sessionId);
    const biaWelcome = biaBack.messages.find((m) => m.type === "welcome")!;
    expect(biaWelcome.privateChats).toEqual([
      expect.objectContaining({ id: 1, fromId: ana.user.id, toId: bia.user.id, name: "ana", text: "segredo" }),
    ]);
  });

  it("para quem saiu ou id inexistente devolve privateFailed offline sem derrubar a conexão", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);

    biaTab.ws.close();
    await anaTab.waitFor((m) => m.type === "playerLeft" && m.playerId === bia.user.id, "bia saiu");

    anaTab.send({ type: "privateChat", toId: bia.user.id, text: "tá aí?" });
    expect(await anaTab.waitFor((m) => m.type === "privateFailed" && m.toId === bia.user.id, "falha para quem saiu")).toEqual({
      type: "privateFailed",
      toId: bia.user.id,
      reason: "offline",
    });

    anaTab.send({ type: "privateChat", toId: 9999, text: "alô?" });
    expect(await anaTab.waitFor((m) => m.type === "privateFailed" && m.toId === 9999, "falha para id desconhecido")).toEqual({
      type: "privateFailed",
      toId: 9999,
      reason: "offline",
    });

    anaTab.send({ type: "chat", text: "sigo conectada" });
    await anaTab.waitFor((m) => m.type === "chat" && m.text === "sigo conectada", "chat geral após privateFailed");
    expect(anaTab.ws.readyState).toBe(anaTab.ws.OPEN);
  });

  it("para si mesma devolve privateFailed sem derrubar", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const anaTab = await tab(ana.sessionId);

    anaTab.send({ type: "privateChat", toId: ana.user.id, text: "oi eu" });
    expect(await anaTab.waitFor((m) => m.type === "privateFailed", "falha para si mesma")).toEqual({
      type: "privateFailed",
      toId: ana.user.id,
      reason: "offline",
    });
    expect(anaTab.ws.readyState).toBe(anaTab.ws.OPEN);
  });

  it("rajada misturando privadas e gerais além do limite fecha com 4008", async () => {
    const { person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const anaTab = await tab(ana.sessionId);
    await tab(bia.sessionId);

    for (let i = 0; i < 3; i++) {
      anaTab.send({ type: "privateChat", toId: bia.user.id, text: `priv ${i}` });
      anaTab.send({ type: "chat", text: `geral ${i}` });
    }
    expect(await anaTab.closed).toBe(4008);
  });

  it("privateChat para quem ainda escolhe a mesa devolve privateFailed", async () => {
    const { server, person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const anaTab = await tab(ana.sessionId);
    const biaPicker = pickerSocket(server, bia.sessionId);
    await biaPicker.waitFor((m) => m.type === "welcome" && m.choosing === true, "bia escolhendo");

    anaTab.send({ type: "privateChat", toId: bia.user.id, text: "escolheu?" });
    expect(await anaTab.waitFor((m) => m.type === "privateFailed" && m.toId === bia.user.id, "falha para quem escolhe")).toEqual({
      type: "privateFailed",
      toId: bia.user.id,
      reason: "offline",
    });
    expect(biaPicker.messages.filter((m) => m.type === "privateChat")).toEqual([]);
  });

  it("privateChat enviado por quem ainda escolhe a mesa é ignorado sem derrubar a conexão", async () => {
    const { server, person, tab } = await setup();
    const ana = await person("ana");
    const bia = await person("bia");
    const anaTab = await tab(ana.sessionId);
    const biaPicker = pickerSocket(server, bia.sessionId);
    await biaPicker.waitFor((m) => m.type === "welcome" && m.choosing === true, "bia escolhendo");

    biaPicker.send({ type: "privateChat", toId: ana.user.id, text: "oi antes da mesa" });
    // Segue escolhendo e entra normalmente: prova que a conexão continuou aberta e nada foi entregue antes.
    biaPicker.send({ type: "claimDesk", deskId: "mesa-2" });
    await biaPicker.waitFor((m) => m.type === "welcome" && m.choosing === undefined, "bia entrou");
    await anaTab.waitFor((m) => m.type === "playerJoined" && (m.player as { id: number }).id === bia.user.id, "ana viu bia entrar");
    expect(anaTab.messages.filter((m) => m.type === "privateChat")).toEqual([]);
    expect(biaPicker.ws.readyState).toBe(biaPicker.ws.OPEN);
  });

  it("banir apaga as privadas da pessoa no welcome ao reconectar; kick não apaga", async () => {
    const { server, person, tab } = await setup();
    const dona = await person("dona");
    server.accounts.users.setAdmin(dona.user.id, true);
    const ana = await person("ana");
    const bia = await person("bia");
    const carla = await person("carla");
    const anaTab = await tab(ana.sessionId);
    const biaTab = await tab(bia.sessionId);
    const carlaTab = await tab(carla.sessionId);

    anaTab.send({ type: "privateChat", toId: bia.user.id, text: "com bia" });
    await biaTab.waitFor((m) => m.type === "privateChat", "privada na bia");
    anaTab.send({ type: "privateChat", toId: carla.user.id, text: "com carla" });
    await carlaTab.waitFor((m) => m.type === "privateChat", "privada na carla");

    const ban = await server.app.inject({
      method: "POST",
      url: `/api/admin/users/${bia.user.id}/ban`,
      headers: { ...JSON_HEADERS, authorization: `Bearer ${dona.sessionId}` },
      payload: {},
    });
    expect(ban.statusCode).toBe(204);
    expect(await biaTab.closed).toBe(4012);

    const kick = await server.app.inject({
      method: "POST",
      url: `/api/admin/users/${carla.user.id}/kick`,
      headers: { ...JSON_HEADERS, authorization: `Bearer ${dona.sessionId}` },
      payload: {},
    });
    expect(kick.statusCode).toBe(204);
    expect(await carlaTab.closed).toBe(4011);

    anaTab.ws.close();
    await anaTab.closed;
    const anaBack = await tab(ana.sessionId);
    const welcome = anaBack.messages.find((m) => m.type === "welcome")!;
    expect(welcome.privateChats).toEqual([
      expect.objectContaining({ fromId: ana.user.id, toId: carla.user.id, text: "com carla" }),
    ]);
  });
});

describe("PrivateLog", () => {
  const entry = (id: number, fromId: number, toId: number, at = id * 1000): PrivateEntry => ({
    id,
    fromId,
    toId,
    name: `user${fromId}`,
    text: `msg ${id}`,
    at,
  });

  it("guarda no máximo PRIVATE_HISTORY por par, sem afetar outros pares, e forUser filtra em ordem de id", () => {
    const log = new PrivateLog();
    let id = 1;
    // Outro par intercalado para garantir que não é afetado e que forUser ordena por id.
    log.add(entry(id++, 1, 3));
    for (let i = 0; i < PRIVATE_HISTORY + 1; i++) {
      // Alterna a direção no mesmo par (1 e 2) para confirmar que a chave é simétrica.
      const from = i % 2 === 0 ? 1 : 2;
      const to = i % 2 === 0 ? 2 : 1;
      log.add(entry(id++, from, to));
    }
    log.add(entry(id++, 2, 3));

    const pair12 = log.forUser(1).filter((m) => m.fromId === 2 || m.toId === 2);
    expect(pair12).toHaveLength(PRIVATE_HISTORY);
    // A primeira do par (id 2) foi descartada; ficaram 3..52.
    expect(pair12[0]!.id).toBe(3);
    expect(pair12[pair12.length - 1]!.id).toBe(52);

    // O par (1, 3) não foi afetado e vem ordenado por id junto com (1, 2).
    const for1 = log.forUser(1);
    expect(for1.map((m) => m.id)).toEqual([1, ...Array.from({ length: PRIVATE_HISTORY }, (_, i) => i + 3)]);
    expect(for1.every((m) => m.fromId === 1 || m.toId === 1)).toBe(true);

    // Usuário 3 só vê os pares (1, 3) e (2, 3), nunca o par (1, 2).
    expect(log.forUser(3).map((m) => m.id)).toEqual([1, 53]);
    expect(log.forUser(99)).toEqual([]);
  });

  it("forget apaga os pares da pessoa nos dois lados e preserva os dos outros", () => {
    const log = new PrivateLog();
    log.add(entry(1, 1, 2));
    log.add(entry(2, 3, 1));
    log.add(entry(3, 2, 3));
    log.add(entry(4, 2, 1));

    log.forget(1);
    expect(log.forUser(1)).toEqual([]);
    expect(log.forUser(2).map((m) => m.id)).toEqual([3]);
    expect(log.forUser(3).map((m) => m.id)).toEqual([3]);

    // Nova conversa com quem foi esquecido volta a indexar normalmente e mantém ordem de id.
    log.add(entry(5, 1, 3));
    expect(log.forUser(1).map((m) => m.id)).toEqual([5]);
    expect(log.forUser(3).map((m) => m.id)).toEqual([3, 5]);
    // Esquecer quem não tem pares não falha.
    log.forget(99);
  });

  it("sweep apaga só os pares cuja última mensagem é mais antiga que now - maxIdleMs", () => {
    const log = new PrivateLog();
    // Par (1, 2): última mensagem antiga (100 < 1000 - 500 = 500) -> some.
    log.add(entry(1, 1, 2, 50));
    log.add(entry(2, 2, 1, 100));
    // Par (1, 3): primeira antiga, última recente (600 >= 500) -> fica inteiro.
    log.add(entry(3, 1, 3, 100));
    log.add(entry(4, 3, 1, 600));
    // Par (2, 3): exatamente no limite (500 == 500) -> fica.
    log.add(entry(5, 2, 3, 500));

    log.sweep(1000, 500);
    expect(log.forUser(1).map((m) => m.id)).toEqual([3, 4]);
    expect(log.forUser(2).map((m) => m.id)).toEqual([5]);
    expect(log.forUser(3).map((m) => m.id)).toEqual([3, 4, 5]);

    // Par removido pode voltar a receber mensagens depois.
    log.add(entry(6, 1, 2, 1100));
    expect(log.forUser(1).map((m) => m.id)).toEqual([3, 4, 6]);
    expect(log.forUser(2).map((m) => m.id)).toEqual([5, 6]);
  });
});
