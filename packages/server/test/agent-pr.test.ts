import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { bridgeSocket, clientSocket, hello, startLiveServer, type LiveServer } from "./helpers/live.js";
import { createUser } from "./helpers/setup.js";
import { sleep } from "./helpers/wait.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

const pr = { number: 12, url: "https://github.com/ana/loja/pull/12", ci: "running", draft: false };

async function setup() {
  const server = await startLiveServer();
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
  const ana = await person("ana");
  const bia = await person("bia");
  const { token } = server.accounts.tokens.create(ana.id, "teste");
  const bridge = bridgeSocket(server, token);
  await bridge.opened();
  const agentId = randomUUID();
  bridge.send(hello(agentId));
  await bia.socket.waitFor((m) => m.type === "agentAdded", "agente da ana");
  const shown = () => bia.socket.messages.filter((m) => m.type === "agentUpdated").map((m) => (m.agent as { pr?: unknown }).pr);
  return { server, ana, bia, agentId, shown };
}

describe("o PR do agente para os colegas (#120)", () => {
  it("o dono mostra, muda e tira; quem entra depois também vê", async () => {
    const { ana, bia, agentId, shown } = await setup();
    expect(ana.socket.messages[0]!.features).toContain("agentPr");
    ana.socket.send({ type: "setAgentPr", agentId, pr: { ...pr, title: "segredo" } });
    await bia.socket.waitFor(() => shown().length === 1, "PR");
    expect(shown()).toEqual([pr]);
    const late = await bia.enter();
    expect((late.messages[0]!.agents as { pr?: unknown }[])[0]!.pr).toEqual(pr);
    // Repetido não vira aviso.
    ana.socket.send({ type: "setAgentPr", agentId, pr });
    ana.socket.send({ type: "setAgentPr", agentId, pr: null });
    // A aba nova tomou o lugar da outra.
    await late.waitFor((m) => m.type === "agentUpdated", "sem PR");
    expect(late.messages.filter((m) => m.type === "agentUpdated").map((m) => (m.agent as { pr?: unknown }).pr)).toEqual([null]);
  });

  it("ninguém mexe no agente de outra pessoa", async () => {
    const { ana, bia, agentId, shown } = await setup();
    bia.socket.send({ type: "setAgentPr", agentId, pr });
    await sleep(200);
    expect(shown()).toEqual([]);
    expect(ana.socket.ws.readyState).toBe(ana.socket.ws.OPEN);
  });

  it("some quando o dono sai: ninguém mais acompanharia o CI", async () => {
    const { ana, bia, agentId, shown } = await setup();
    ana.socket.send({ type: "setAgentPr", agentId, pr });
    await bia.socket.waitFor(() => shown().length === 1, "PR");
    ana.socket.ws.close();
    await bia.socket.waitFor(() => shown().length === 2, "ana saiu");
    expect(shown().at(-1)).toBeUndefined();
  });
});
