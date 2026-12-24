import { readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createServer as createHttpsServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { encodeScreen, VOICE, type SideSocketEvent } from "@workforces/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { SocketRelay } from "../src/net/office-socket.js";
import { SCREEN_LINK, SideSocket, VOICE_LINK } from "../src/net/side-socket.js";

const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(`./fixtures/tls/${name}`, import.meta.url)), "utf8");
const opened: Server[] = [];
afterEach(() => {
  for (const server of opened.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

/** Um escritório de mentira com o certificado `a`, que guarda quem conectou e o que chegou. */
async function office() {
  const https = createHttpsServer({ key: fixture("a.key"), cert: fixture("a.crt") });
  opened.push(https);
  await new Promise<void>((resolve) => https.listen(0, "127.0.0.1", resolve));
  const conns: { ws: WebSocket; req: IncomingMessage; got: Buffer[]; closed: boolean }[] = [];
  new WebSocketServer({ server: https }).on("connection", (ws, req) => {
    const conn = { ws, req, got: [] as Buffer[], closed: false };
    ws.on("message", (data) => conn.got.push(data as Buffer));
    ws.on("close", () => (conn.closed = true));
    conns.push(conn);
  });
  const url = `https://127.0.0.1:${(https.address() as AddressInfo).port}`;
  return { conns, target: { url, session: "s1", anchor: fixture("a.crt") } };
}

function voice(kind = VOICE_LINK) {
  const events: [number, SideSocketEvent][] = [];
  return { events, socket: new SideSocket(kind, (id, event) => events.push([id, event])) };
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(check()).toBe(true);
};
const has = (events: [number, SideSocketEvent][], id: number, type: string) => events.some(([i, event]) => i === id && event.type === type);

describe("SideSocket (#89, #118)", () => {
  it("reabrir com o mesmo número (a página recarregou) não derruba a conexão nova com o fim da velha", async () => {
    const { conns, target } = await office();
    const { events, socket } = voice();
    socket.open(1, target);
    await until(() => has(events, 1, "open"));
    socket.open(1, target);
    await until(() => conns.length === 2 && conns[0]!.closed && events.filter(([, event]) => event.type === "open").length === 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(has(events, 1, "close")).toBe(false);
    socket.closeAll();
    expect(has(events, 1, "close")).toBe(true);
  });

  it("abre /ws/voice com a sessão e leva os pacotes nos dois sentidos", async () => {
    const { conns, target } = await office();
    const { events, socket } = voice();
    socket.open(1, target);
    await until(() => has(events, 1, "open"));
    expect(conns[0]!.req.url).toBe("/ws/voice");
    expect(conns[0]!.req.headers.authorization).toBe("Bearer s1");
    socket.send(2, new Uint8Array([9]));
    socket.send(1, new Uint8Array(3 + VOICE.maxPacketBytes));
    socket.send(1, new Uint8Array([1, 2, 3]));
    await until(() => conns[0]!.got.length > 0);
    expect(conns[0]!.got.map((data) => [...data])).toEqual([[1, 2, 3]]);
    conns[0]!.ws.send(new Uint8Array([4, 5]));
    await until(() => has(events, 1, "packet"));
    expect(events.at(-1)).toEqual([1, { type: "packet", data: new Uint8Array([4, 5]) }]);
    socket.closeAll();
  });

  it("só confia no certificado do escritório, e sem sessão nem vai à rede", async () => {
    const { conns, target } = await office();
    const { events, socket } = voice();
    socket.open(1, { ...target, anchor: fixture("b.crt") });
    await until(() => has(events, 1, "close"));
    socket.open(2, { ...target, session: null });
    socket.open(3, null);
    expect(events).toEqual([[1, { type: "close" }], [2, { type: "close" }], [3, { type: "close" }]]);
    expect(conns).toEqual([]);
  });

  it("fecha junto com a conexão do escritório, seja quem for que a encerre", async () => {
    for (const end of ["server", "app"] as const) {
      const { conns, target } = await office();
      const { events, socket } = voice();
      const relay = new SocketRelay(() => {}, () => {}, () => socket.closeAll());
      relay.open(1, target);
      await until(() => conns.length === 1);
      socket.open(1, target);
      await until(() => has(events, 1, "open"));
      if (end === "server") conns[0]!.ws.close(4011);
      else relay.closeAll();
      await until(() => conns[1]!.closed);
    }
  });
});

describe("a conexão da tela (#118)", () => {
  const frame = (mark: number, key: boolean, size = 8) => encodeScreen({ id: 1, key, timeMs: 0, data: new Uint8Array(size).fill(mark) });
  const marks = (got: Buffer[]) => got.map((data) => data.at(-1));

  it("com a rede parada, descarta até um quadro inteiro e avisa a página quando a fila esvazia", async () => {
    const { conns, target } = await office();
    const { events, socket } = voice(SCREEN_LINK);
    socket.open(1, target);
    await until(() => has(events, 1, "open"));
    expect(conns[0]!.req.url).toBe("/ws/screen");
    conns[0]!.ws.pause();
    // Enche os buffers do sistema e passa do teto da fila.
    for (let i = 0; i < 60; i++) socket.send(1, frame(1, true, 1000 * 1024));
    socket.send(1, frame(2, false));
    expect(has(events, 1, "behind")).toBe(false);
    conns[0]!.ws.resume();
    await until(() => has(events, 1, "behind"));
    socket.send(1, frame(3, false));
    socket.send(1, frame(4, true));
    socket.send(1, frame(5, false));
    await until(() => marks(conns[0]!.got).includes(5));
    expect(marks(conns[0]!.got).filter((mark) => mark !== 1)).toEqual([4, 5]);
    expect(events.filter(([, event]) => event.type === "behind")).toHaveLength(1);
    socket.closeAll();
  });
});
