import { encodeVoiceUp, parseVoiceDown, VOICE } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { clientSocket, startLiveServer, type LiveServer, type TestSocket } from "./helpers/live.js";
import { createUser, ORIGIN } from "./helpers/setup.js";
import { waitUntil } from "./helpers/wait.js";

const servers: LiveServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.app.close();
});

/** Na parede de baixo da sala de reunião (y = 288 a 384), dos dois lados, e bem longe. */
const IN_ROOM = { x: 860, y: 270 };
const BY_THE_WALL = { x: 860, y: 390 };
const DESK = { x: 72, y: 198 };
const NEXT_DESK = { x: 192, y: 198 };
const OTHER_ROW = { x: 72, y: 390 };

class VoiceSocket {
  readonly heard: { from: number; mark: number }[] = [];
  readonly ws: WebSocket;
  readonly closed: Promise<number>;
  private seq = 0;

  constructor(server: LiveServer, sessionId: string) {
    this.ws = new WebSocket(`${server.wsBase}/ws/voice`, { headers: { cookie: `wf_session=${sessionId}` }, origin: ORIGIN });
    this.ws.on("error", () => {});
    this.ws.on("message", (data) => {
      const packet = parseVoiceDown(data as Buffer)!;
      this.heard.push({ from: packet.playerId, mark: packet.opus[0]! });
    });
    this.closed = new Promise((resolve) => this.ws.on("close", resolve));
  }

  opened(): Promise<void> {
    return new Promise((resolve) => this.ws.once("open", () => resolve()));
  }

  say(mark: number): void {
    this.ws.send(encodeVoiceUp(this.seq++, new Uint8Array([mark, 1, 2])));
  }
}

async function setup(options: Parameters<typeof startLiveServer>[0] = {}) {
  const server = await startLiveServer(options);
  servers.push(server);
  /** Entra no escritório, vai a `at` e liga a voz; só volta quando o servidor já processou tudo. */
  const enter = async (name: string, at: { x: number; y: number }, state = { hearing: true, mic: true }) => {
    const user = await createUser(server.accounts, name);
    const sessionId = server.accounts.sessions.create(user.id);
    const tab = clientSocket(server, sessionId);
    await tab.waitFor((m) => m.type === "welcome", "welcome");
    const voice = new VoiceSocket(server, sessionId);
    await voice.opened();
    const person = { id: user.id, sessionId, tab, voice, set: async (next: object) => set(tab, next), go: async (to: { x: number; y: number }) => go(tab, to) };
    await person.go(at);
    await person.set(state);
    return person;
  };
  return { server, enter };
}

/** O chat volta a quem mandou depois de tudo o que veio antes na mesma conexão. */
let barrier = 0;
async function settle(tab: TestSocket): Promise<void> {
  const text = `barreira ${++barrier}`;
  tab.send({ type: "chat", text });
  await tab.waitFor((m) => m.type === "chat" && m.text === text, text);
}
async function set(tab: TestSocket, state: object): Promise<void> {
  tab.send({ type: "setVoice", state });
  await settle(tab);
}
async function go(tab: TestSocket, to: { x: number; y: number }): Promise<void> {
  tab.send({ type: "move", ...to, dir: "down", moving: false });
  await settle(tab);
}
const until = (voice: VoiceSocket, mark: number) => waitUntil(() => voice.heard.some((packet) => packet.mark === mark), 5000, `pacote ${mark}`);

describe("voz por proximidade (#89)", () => {
  it("quem está na mesma mesa ouve; a mesa vizinha, a outra fileira e quem fala, não (#109)", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", DESK);
    const bia = await enter("bia", NEXT_DESK);
    const caio = await enter("caio", OTHER_ROW);
    ana.voice.say(1);
    await settle(ana.tab);
    await bia.go(DESK);
    await caio.go(DESK);
    ana.voice.say(2);
    await until(bia.voice, 2);
    await until(caio.voice, 2);
    expect(bia.voice.heard).toEqual([{ from: ana.id, mark: 2 }]);
    expect(caio.voice.heard).toEqual([{ from: ana.id, mark: 2 }]);
    expect(ana.voice.heard).toEqual([]);
  });

  it("as paredes da sala isolam: dentro se ouve em qualquer ponto, e fora nada, mesmo encostado", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", IN_ROOM);
    const bia = await enter("bia", { x: 1045, y: 120 });
    const caio = await enter("caio", BY_THE_WALL);
    ana.voice.say(1);
    await until(bia.voice, 1);
    caio.voice.say(2);
    await caio.go(IN_ROOM);
    ana.voice.say(3);
    await until(caio.voice, 3);
    await until(bia.voice, 3);
    expect(caio.voice.heard.map((p) => p.mark)).toEqual([3]);
    expect(bia.voice.heard.map((p) => p.mark)).toEqual([1, 3]);
  });

  it("com o microfone mutado nada passa, e com o headset mutado nada chega", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", DESK, { hearing: true, mic: false });
    const bia = await enter("bia", DESK);
    const caio = await enter("caio", DESK, { hearing: false, mic: false });
    ana.voice.say(1);
    bia.voice.say(2);
    await until(ana.voice, 2);
    await ana.set({ hearing: true, mic: true });
    await caio.set({ hearing: true, mic: false });
    ana.voice.say(3);
    await until(bia.voice, 3);
    await until(caio.voice, 3);
    expect(bia.voice.heard.map((p) => p.mark)).toEqual([3]);
    expect(caio.voice.heard.map((p) => p.mark)).toEqual([3]);
  });

  it("os outros veem quem mutou, e quem chega depois também", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", DESK);
    const bia = await enter("bia", DESK);
    await ana.set({ hearing: false, mic: false });
    await bia.tab.waitFor((m) => m.type === "playerVoice" && m.playerId === ana.id, "playerVoice");
    const caio = await enter("caio", DESK);
    const welcome = caio.tab.messages.find((m) => m.type === "welcome")!;
    expect(welcome.features).toContain("voice");
    expect((welcome.players as { id: number; voice?: unknown }[]).find((p) => p.id === ana.id)?.voice).toEqual({ hearing: false, mic: false });
  });

  it("pacote vazio, grande ou em excesso é descartado sem derrubar", async () => {
    const clock = { now: 1_700_000_000_000 };
    const { enter } = await setup({ now: () => clock.now });
    const ana = await enter("ana", DESK);
    const bia = await enter("bia", DESK);
    ana.voice.ws.send(new Uint8Array(1));
    ana.voice.ws.send(encodeVoiceUp(0, new Uint8Array(VOICE.maxPacketBytes + 1)));
    for (let i = 0; i < 100; i++) ana.voice.say(1);
    // Só a volta de um pacote prova que os 102 de antes já passaram: espera a cota seguinte.
    await waitUntil(() => bia.voice.heard.length === VOICE.packetsPerSecond - 2, 5000, "a cota");
    await settle(ana.tab);
    clock.now += 1000;
    ana.voice.say(2);
    await until(bia.voice, 2);
    expect(bia.voice.heard.filter((p) => p.mark === 1)).toHaveLength(VOICE.packetsPerSecond - 2);
  });
});

describe("a conexão de voz (#89)", () => {
  it("texto no lugar de voz derruba a conexão", async () => {
    const { enter } = await setup();
    const ana = await enter("ana", DESK);
    ana.voice.ws.send("texto");
    expect(await ana.voice.closed).toBe(4000);
  });

  it("só para quem está no escritório, com a mesma sessão", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", DESK);
    expect(await new VoiceSocket(server, "nada").closed).toBe(4001);
    const bia = await createUser(server.accounts, "bia");
    expect(await new VoiceSocket(server, server.accounts.sessions.create(bia.id)).closed).toBe(4001);
    // Outro computador da ana, sem estar no escritório por ele, não escuta escondido.
    expect(await new VoiceSocket(server, server.accounts.sessions.create(ana.id)).closed).toBe(4001);
    expect(ana.voice.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("cai junto com o app, com a expulsão, com a sessão e quando o escritório fecha", async () => {
    const { server, enter } = await setup({ sweepMs: 50 });
    const ana = await enter("ana", DESK);
    ana.tab.ws.close();
    await ana.voice.closed;
    const bia = await enter("bia", DESK);
    server.admin.kick(bia.id);
    await bia.voice.closed;
    const caio = await enter("caio", DESK);
    server.accounts.sessions.delete(caio.sessionId);
    await caio.voice.closed;
    const davi = await enter("davi", DESK);
    await servers.splice(0)[0]!.app.close();
    await davi.voice.closed;
  });

  it("abrir em outro computador passa a voz para ele", async () => {
    const { server, enter } = await setup();
    const ana = await enter("ana", DESK);
    const bia = await enter("bia", DESK);
    const sessionId = server.accounts.sessions.create(ana.id);
    const tab = clientSocket(server, sessionId);
    await tab.waitFor((m) => m.type === "welcome", "welcome");
    await ana.voice.closed;
    // Até o app novo contar a própria voz, os outros veem que ele não ouve (um app antigo nunca conta).
    await bia.tab.waitFor((m) => m.type === "playerVoice" && m.playerId === ana.id && !(m.state as { hearing: boolean }).hearing, "sem ouvir");
    await set(tab, { hearing: true, mic: true });
    const voice = new VoiceSocket(server, sessionId);
    await voice.opened();
    bia.voice.say(5);
    await until(voice, 5);
  });
});
