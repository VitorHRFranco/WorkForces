import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeVoiceUp, mergeStats, type OfficeStatsSent, type StatTotals } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { bridgeSocket, clientSocket, hello, pickerSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser, ORIGIN, REPO_MAP } from "./helpers/setup.js";
import { waitUntil } from "./helpers/wait.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

const DESK = { x: 72, y: 198 };
const FAR = { x: 72, y: 390 };
const ROOM = "reuniao";
const IN_ROOM = { x: 860, y: 270 };
const MIN = 60_000;

async function setup(dbFile?: string) {
  const clock = { now: 1_800_000_000_000 };
  const server = await startLiveServer({ now: () => clock.now, config: { mapFile: REPO_MAP }, dbFile });
  servers.push(server);
  const enter = async (name: string, at = DESK) => {
    const user = await createUser(server.accounts, name);
    const sessionId = server.accounts.sessions.create(user.id);
    const socket = clientSocket(server, sessionId);
    await socket.waitFor((m) => m.type === "welcome", "welcome");
    socket.send({ type: "move", ...at, dir: "down", moving: false });
    return { user, sessionId, socket };
  };
  return { clock, server, enter };
}

/** Os números de agora, já somados. A resposta também prova que o servidor tratou tudo o que esta conexão mandou antes. */
async function numbers(socket: TestSocket): Promise<StatTotals> {
  const before = socket.messages.filter((m) => m.type === "stats").length;
  socket.send({ type: "getStats" });
  await waitUntil(() => socket.messages.filter((m) => m.type === "stats").length > before, 5000, "stats");
  const { hours, older } = socket.messages.filter((m) => m.type === "stats").at(-1) as unknown as OfficeStatsSent;
  return hours.reduce((sum, { values }) => mergeStats(sum, values), older);
}

describe("os números do escritório em tempo real (#176)", () => {
  it("o servidor anuncia que conta, e só responde a quem pediu", async () => {
    const { enter } = await setup();
    const ana = await enter("ana");
    const bia = await enter("bia");
    expect(ana.socket.messages.find((m) => m.type === "welcome")!.features).toContain("stats");
    expect(await numbers(ana.socket)).toEqual({ people: 2 });
    await numbers(bia.socket);
    expect(bia.socket.messages.filter((m) => m.type === "stats")).toHaveLength(1);
  });

  it("o agente conta enquanto trabalha, e para quando fica parado ou a ponte cai", async () => {
    const { clock, server, enter } = await setup();
    const ana = await enter("ana");
    const { token } = server.accounts.tokens.create(ana.user.id, "pc");
    const bridge = bridgeSocket(server, token);
    await bridge.opened();
    bridge.send(hello(randomUUID()));
    const state = async (next: "working" | "idle") => {
      const seen = ana.socket.messages.length;
      bridge.send({ type: "status", state: next });
      await waitUntil(() => ana.socket.messages.slice(seen).some((m) => m.type === "agentUpdated" && (m.agent as { status: string }).status === next), 5000, next);
    };
    await ana.socket.waitFor((m) => m.type === "agentAdded", "agentAdded");
    await state("working");
    clock.now += MIN;
    await state("idle");
    clock.now += MIN;
    expect(await numbers(ana.socket)).toMatchObject({ agentMs: MIN, agentsAtOnce: 1 });
    await state("working");
    clock.now += MIN;
    await numbers(ana.socket);
    bridge.ws.terminate();
    await ana.socket.waitFor((m) => m.type === "agentUpdated" && (m.agent as { connected: boolean }).connected === false, "ponte caiu");
    clock.now += MIN;
    expect((await numbers(ana.socket)).agentMs).toBe(2 * MIN);
  });

  it("falar só conta se alguém ouve", async () => {
    const { clock, server, enter } = await setup();
    const ana = await enter("ana");
    const bia = await enter("bia", FAR);
    const voices: WebSocket[] = [];
    for (const person of [ana, bia]) {
      const ws = new WebSocket(`${server.wsBase}/ws/voice`, { headers: { cookie: `wf_session=${person.sessionId}` }, origin: ORIGIN });
      await new Promise((resolve) => ws.once("open", resolve));
      person.socket.send({ type: "setVoice", state: { hearing: true, mic: true } });
      await numbers(person.socket);
      voices.push(ws);
    }
    let heard = 0;
    voices[1]!.on("message", () => heard++);
    const say = (seq: number) => voices[0]!.send(encodeVoiceUp(seq, new Uint8Array([1, 2, 3])));
    say(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await numbers(ana.socket)).talkMs).toBeUndefined();
    bia.socket.send({ type: "move", ...DESK, dir: "down", moving: false });
    await numbers(bia.socket);
    say(2);
    await waitUntil(() => heard === 1, 5000, "pacote 2");
    clock.now += 5_000;
    say(3);
    await waitUntil(() => heard === 2, 5000, "pacote 3");
    expect((await numbers(ana.socket)).talkMs).toBe(5_020);
  });

  it("conta as mensagens do escritório e da sala e as reações, nunca as privadas", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia");
    ana.socket.send({ type: "chat", text: "oi, gente" });
    ana.socket.send({ type: "chat", text: "só na sala", room: ROOM });
    ana.socket.send({ type: "privateChat", toId: bia.user.id, text: "em particular" });
    ana.socket.send({ type: "react", reaction: "coffee" });
    expect(await numbers(ana.socket)).toEqual({ people: 2, messages: 2, "react:coffee": 1 });
  });

  it("conta a reunião do começo ao fim, também a fechada, sem dizer qual sala", async () => {
    const { clock, enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    ana.socket.send({ type: "meetingStart", room: ROOM });
    ana.socket.send({ type: "meetingClose", room: ROOM, closed: true });
    await numbers(ana.socket);
    clock.now += MIN;
    ana.socket.send({ type: "meetingEnd", room: ROOM });
    await numbers(ana.socket);
    clock.now += MIN;
    expect(await numbers(ana.socket)).toEqual({ people: 1, meetings: 1, meetingMs: MIN });
  });

  it("nada no banco nem no log diz quem, o quê ou onde", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    ana.socket.send({ type: "chat", text: "segredo da sala", room: ROOM });
    ana.socket.send({ type: "meetingStart", room: ROOM });
    await numbers(ana.socket);
    const sent = JSON.stringify(ana.socket.messages.filter((m) => m.type === "stats"));
    for (const word of ["ana", "segredo", ROOM]) expect(sent + server.logs.join("\n")).not.toContain(word);
  });

  it("quem ainda escolhe a mesa não recebe, e pedir sem parar não derruba", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana");
    const caio = await createUser(server.accounts, "caio");
    const choosing = pickerSocket(server, server.accounts.sessions.create(caio.id));
    await choosing.waitFor((m) => m.type === "welcome", "welcome");
    choosing.send({ type: "getStats" });
    for (let i = 0; i < 20; i++) ana.socket.send({ type: "getStats" });
    ana.socket.send({ type: "chat", text: "fim" });
    await ana.socket.waitFor((m) => m.type === "chat", "chat");
    const answers = ana.socket.messages.filter((m) => m.type === "stats").length;
    expect(answers).toBeGreaterThan(0);
    expect(answers).toBeLessThan(20);
    expect(choosing.messages.some((m) => m.type === "stats")).toBe(false);
  });

  it("desligar o servidor guarda o que ainda não tinha sido gravado", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf-stats-"));
    try {
      const first = await setup(join(dir, "office.db"));
      const ana = await first.enter("ana");
      ana.socket.send({ type: "chat", text: "oi" });
      await numbers(ana.socket);
      await servers.pop()!.app.close();
      const again = await setup(join(dir, "office.db"));
      expect((await numbers((await again.enter("bia")).socket)).messages).toBe(1);
      await servers.pop()!.app.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
