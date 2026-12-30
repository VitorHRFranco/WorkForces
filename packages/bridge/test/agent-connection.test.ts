import type { AgentToServer, TerminalMouse } from "@workforces/protocol";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { AgentConnection, ServerUrlError, bridgeSocketUrl } from "../src/net/agent-connection.js";
import { sleep, waitUntil } from "./helpers/wait.js";

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function startServer() {
  const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  servers.push(wss);
  await once(wss, "listening");
  return { wss, url: `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/ws/bridge` };
}

function nextConnection(wss: WebSocketServer) {
  return new Promise<{ socket: WebSocket; auth: string | undefined; first: Promise<unknown> }>((resolve) => {
    wss.once("connection", (socket, request) => {
      const first = new Promise((done) => socket.once("message", (data) => done(JSON.parse(data.toString()))));
      resolve({ socket, auth: request.headers.authorization, first });
    });
  });
}

function makeConnection(url: string, extra: { random?: () => number; stableMs?: number; anchor?: string | null } = {}) {
  const events = { open: 0, viewers: [] as number[], fatal: [] as string[], logs: [] as string[], inputs: [] as [number, string][], mice: [] as [number, TerminalMouse][], revoked: 0 };
  const agentId = randomUUID();
  const connection = new AgentConnection({
    url,
    token: "wf_teste",
    hello: { agentId, label: "loja", cols: 600, rows: 40 },
    log: (message) => events.logs.push(message),
    handlers: {
      onOpen: () => events.open++,
      onViewers: (n) => events.viewers.push(n),
      onFatal: (message) => events.fatal.push(message),
      onRemoteInput: (userId, data) => events.inputs.push([userId, data]),
      onRemoteMouse: (userId, mouse) => events.mice.push([userId, mouse]),
      onShareRevoked: () => events.revoked++,
    },
    ...extra,
  });
  return { connection, events, agentId };
}

describe("AgentConnection", () => {
  it("autentica com Bearer, manda hello com tamanho limitado e repassa viewers", async () => {
    const { wss, url } = await startServer();
    const { connection, events, agentId } = makeConnection(url);
    const pending = nextConnection(wss);
    connection.start();
    const { socket, auth, first } = await pending;
    expect(auth).toBe("Bearer wf_teste");
    expect(await first).toEqual({ type: "hello", protocol: 2, kind: "agent", agentId, label: "loja", cols: 500, rows: 40, canShare: true, canMouse: true });
    await waitUntil(() => events.open === 1, 5000, "onOpen");
    socket.send(JSON.stringify({ type: "viewers", n: 2 }));
    await waitUntil(() => events.viewers.includes(2), 5000, "viewers");
    expect(connection.send({ type: "status", state: "working" })).toBe(true);
    connection.close();
  });

  it("com a rede lenta, a próxima tela espera a fila andar; o resto continua saindo (#94)", async () => {
    const { wss, url } = await startServer();
    const { connection, events } = makeConnection(url);
    const pending = nextConnection(wss);
    connection.start();
    const { socket } = await pending;
    await waitUntil(() => events.open === 1, 5000, "onOpen");
    socket.pause();
    const frame = { type: "frame", seq: 1, key: true, cols: 80, rows: 1, cursor: { x: 0, y: 0, visible: true }, lines: [[0, "x".repeat(512 * 1024)]] } as unknown as AgentToServer;
    for (let i = 0; i < 200 && connection.ready(); i++) {
      expect(connection.send(frame)).toBe(true);
      await sleep(5);
    }
    // A próxima tela espera, mas o resto da mesma tela (repartida em quadros) ainda sai, e o status também.
    expect(connection.ready()).toBe(false);
    expect(connection.send(frame)).toBe(true);
    expect(connection.send({ type: "status", state: "working" })).toBe(true);
    socket.resume();
    await waitUntil(() => connection.ready(), 5000, "a fila andar");
    connection.close();
  });

  it("repassa remoteInput e shareRevoked do servidor (#73)", async () => {
    const { wss, url } = await startServer();
    const { connection, events } = makeConnection(url);
    const pending = nextConnection(wss);
    connection.start();
    const { socket } = await pending;
    await waitUntil(() => events.open === 1, 5000, "onOpen");
    socket.send(JSON.stringify({ type: "remoteInput", userId: 7, data: "oi" }));
    socket.send(JSON.stringify({ type: "remoteMouse", userId: 7, mouse: { kind: "click", col: 1, row: 2 } }));
    socket.send(JSON.stringify({ type: "shareRevoked" }));
    await waitUntil(() => events.revoked === 1, 5000, "shareRevoked");
    expect(events.mice).toEqual([[7, { kind: "click", col: 1, row: 2 }]]);
    expect(events.inputs).toEqual([[7, "oi"]]);
    connection.close();
  });

  it("não envia antes de conectar", () => {
    const { connection } = makeConnection("ws://127.0.0.1:1/ws/bridge");
    expect(connection.send({ type: "status", state: "idle" })).toBe(false);
  });

  it("ignora mensagem inválida do servidor", async () => {
    const { wss, url } = await startServer();
    const { connection, events } = makeConnection(url);
    const pending = nextConnection(wss);
    connection.start();
    const { socket } = await pending;
    socket.send(JSON.stringify({ type: "input", data: "sair\r" }));
    await waitUntil(() => events.logs.some((l) => l.includes("invalid")), 5000, "log");
    expect(events.viewers).toEqual([]);
    connection.close();
  });

  it("reconecta quando o servidor fecha a conexão", async () => {
    const { wss, url } = await startServer();
    const { connection, events } = makeConnection(url, { random: () => 0 });
    const first = nextConnection(wss);
    connection.start();
    (await first).socket.close(1011);
    const second = nextConnection(wss);
    expect(await (await second).first).toMatchObject({ type: "hello" });
    expect(events.viewers).toContain(0);
    connection.close();
  });

  it("para de tentar quando o token é recusado (4001)", async () => {
    const { wss, url } = await startServer();
    const { connection, events } = makeConnection(url, { random: () => 0 });
    const first = nextConnection(wss);
    connection.start();
    (await first).socket.close(4001);
    await waitUntil(() => events.fatal.length === 1, 5000, "onFatal");
    let reconnected = false;
    wss.once("connection", () => {
      reconnected = true;
    });
    await sleep(1200);
    expect(reconnected).toBe(false);
    expect(events.fatal[0]).toContain("call the agent again from the WorkForces app");
  });

  const delays = (logs: string[]) =>
    logs.map((line) => /retrying in (\d+) ms/.exec(line)?.[1]).filter((value): value is string => value !== undefined).map(Number);

  it("não volta ao início da espera se a conexão cai logo depois de abrir", async () => {
    const { wss, url } = await startServer();
    wss.on("connection", (socket) => socket.once("message", () => socket.close(1011)));
    const { connection, events } = makeConnection(url, { random: () => 0 });
    connection.start();
    await waitUntil(() => delays(events.logs).length >= 2, 8000, "duas reconexões");
    expect(delays(events.logs).slice(0, 2)).toEqual([800, 1600]);
    connection.close();
  });

  it("volta ao início da espera depois de uma conexão estável", async () => {
    const { wss, url } = await startServer();
    wss.on("connection", (socket) => socket.once("message", () => setTimeout(() => socket.close(1011), 150)));
    const { connection, events } = makeConnection(url, { random: () => 0, stableMs: 50 });
    connection.start();
    await waitUntil(() => delays(events.logs).length >= 2, 8000, "duas reconexões");
    expect(delays(events.logs).slice(0, 2)).toEqual([800, 800]);
    connection.close();
  });

  it("HTTP 401 no upgrade também é fatal", async () => {
    const http = createHttpServer();
    http.on("upgrade", (_request, socket) => socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"));
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const port = (http.address() as AddressInfo).port;
    const { connection, events } = makeConnection(`ws://127.0.0.1:${port}/ws/bridge`, { random: () => 0 });
    connection.start();
    await waitUntil(() => events.fatal.length === 1, 5000, "onFatal");
    expect(events.fatal[0]).toContain("call the agent again from the WorkForces app");
    await sleep(1200);
    expect(delays(events.logs)).toEqual([]);
    http.close();
  });

  it("HTTP 403 no upgrade não para a ponte", async () => {
    const http = createHttpServer();
    http.on("upgrade", (_request, socket) => socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"));
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
    const port = (http.address() as AddressInfo).port;
    const { connection, events } = makeConnection(`ws://127.0.0.1:${port}/ws/bridge`, { random: () => 0 });
    connection.start();
    await waitUntil(() => delays(events.logs).length >= 1, 5000, "nova tentativa");
    expect(events.fatal).toEqual([]);
    connection.close();
    http.close();
  });
});

describe("bridgeSocketUrl", () => {
  it("converte para ws/wss e fixa o caminho", () => {
    expect(bridgeSocketUrl("https://workforces.exemplo")).toBe("wss://workforces.exemplo/ws/bridge");
    expect(bridgeSocketUrl("http://localhost:4599")).toBe("ws://localhost:4599/ws/bridge");
    expect(bridgeSocketUrl("http://127.0.0.1:4599/escritorio?x=1#y")).toBe("ws://127.0.0.1:4599/ws/bridge");
  });

  it("recusa HTTP fora de localhost e esquemas estranhos", () => {
    expect(() => bridgeSocketUrl("http://10.0.0.5:8080")).toThrow(ServerUrlError);
    expect(() => bridgeSocketUrl("ftp://x")).toThrow(ServerUrlError);
  });
});

describe("AgentConnection: âncora do escritório (#22)", () => {
  const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../../app/test/fixtures/tls/${name}`, import.meta.url)), "utf8");
  const httpsServers: ReturnType<typeof createHttpsServer>[] = [];
  afterEach(() => {
    for (const server of httpsServers.splice(0)) server.close();
  });

  async function tlsOffice() {
    const https = createHttpsServer({ cert: fixture("a.crt"), key: fixture("a.key") });
    httpsServers.push(https);
    const wss = new WebSocketServer({ server: https });
    const hellos: unknown[] = [];
    wss.on("connection", (socket) => socket.once("message", (data) => hellos.push(JSON.parse(data.toString()))));
    https.listen(0, "127.0.0.1");
    await once(https, "listening");
    return { hellos, url: `https://127.0.0.1:${(https.address() as AddressInfo).port}`, close: () => wss.close() };
  }

  it("a âncora chega até o socket: com a certa manda o hello; com a de outro certificado, não", async () => {
    const good = await tlsOffice();
    const right = makeConnection(good.url, { anchor: fixture("a.crt") });
    right.connection.start();
    await waitUntil(() => good.hellos.length === 1, 5000, "hello com a âncora certa");
    right.connection.close();

    const bad = await tlsOffice();
    const wrong = makeConnection(bad.url, { anchor: fixture("b.crt") });
    wrong.connection.start();
    await waitUntil(() => /self[- ]signed|certificate/i.test(wrong.events.logs.join(" | ")), 5000, "recusa do certificado");
    expect(bad.hellos).toEqual([]);
    wrong.connection.close();
    good.close();
    bad.close();
  });
});

