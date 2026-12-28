import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiscordIpc, discordOpen, discordPaths, encodeFrame, FrameReader, type DiscordActivity } from "../src/discord/ipc.js";

const servers: Server[] = [];
const sockets: Socket[] = [];
const dirs: string[] = [];
let next = 0;
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function freePath(): string {
  if (process.platform === "win32") return `\\\\.\\pipe\\workforces-teste-discord-${process.pid}-${next++}`;
  const dir = mkdtempSync(join(tmpdir(), "wf-discord-"));
  dirs.push(dir);
  return join(dir, "discord-ipc-0");
}

type Message = { op: number; data: any };
/** Um Discord de mentira: guarda o que chega e deixa o teste responder. */
async function fakeDiscord(answer: (message: Message, socket: Socket) => void = ready) {
  const path = freePath();
  const got: Message[] = [];
  const live: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    live.push(socket);
    const reader = new FrameReader();
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      for (const message of reader.push(chunk)) {
        got.push(message);
        answer(message, socket);
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(path, resolve));
  return { path, got, live };
}
function ready(message: Message, socket: Socket): void {
  if (message.op === 0) socket.write(encodeFrame(1, { cmd: "DISPATCH", evt: "READY", data: { v: 1 } }));
}
function client(paths: string[]) {
  const log = vi.fn();
  const onClose = vi.fn();
  return { ipc: new DiscordIpc({ clientId: "123", paths, log, onClose, timeoutMs: 400 }), log, onClose };
}
const ACTIVITY: DiscordActivity = {
  details: "No escritório",
  timestamps: { start: 1_800_000_000 },
  assets: { large_image: "logo", large_text: "WorkForces" },
  buttons: [{ label: "Conhecer", url: "https://example.com/" }],
};

describe("os canais do Discord (#161)", () => {
  it("no Windows, de 0 a 9", () => {
    const paths = discordPaths({}, "win32");
    expect(paths).toHaveLength(10);
    expect(paths[0]).toBe("\\\\?\\pipe\\discord-ipc-0");
    expect(paths[9]).toBe("\\\\?\\pipe\\discord-ipc-9");
  });

  it("no Linux, a pasta da sessão e depois as do Snap e do Flatpak; sem ela, /tmp", () => {
    const paths = discordPaths({ XDG_RUNTIME_DIR: "/run/user/1000", TMPDIR: "/outra" }, "linux");
    expect(paths[0]).toBe("/run/user/1000/discord-ipc-0");
    expect(paths).toContain("/run/user/1000/snap.discord/discord-ipc-0");
    expect(paths).toContain("/run/user/1000/app/com.discordapp.Discord/discord-ipc-0");
    expect(paths.some((path) => path.startsWith("/outra"))).toBe(false);
    expect(discordPaths({}, "linux")[0]).toBe("/tmp/discord-ipc-0");
  });
});

describe("as mensagens", () => {
  it("cabeçalho com a operação e o tamanho em bytes", () => {
    const frame = encodeFrame(1, { a: "é" });
    expect(frame.readUInt32LE(0)).toBe(1);
    expect(frame.readUInt32LE(4)).toBe(Buffer.byteLength('{"a":"é"}'));
    expect(JSON.parse(frame.subarray(8).toString())).toEqual({ a: "é" });
  });

  it("junta uma partida e separa duas coladas", () => {
    const reader = new FrameReader();
    const frame = encodeFrame(1, { a: "é" });
    expect(reader.push(frame.subarray(0, 3))).toEqual([]);
    expect(reader.push(frame.subarray(3, 12))).toEqual([]);
    expect(reader.push(Buffer.concat([frame.subarray(12), encodeFrame(3, { b: 2 }), frame.subarray(0, 5)]))).toEqual([
      { op: 1, data: { a: "é" } },
      { op: 3, data: { b: 2 } },
    ]);
    expect(reader.push(frame.subarray(5))).toEqual([{ op: 1, data: { a: "é" } }]);
  });

  it("enorme ou sem JSON: erro", () => {
    const huge = Buffer.alloc(8);
    huge.writeUInt32LE(1, 0);
    huge.writeUInt32LE(64 * 1024 + 1, 4);
    expect(() => new FrameReader().push(huge)).toThrow();
    const broken = Buffer.from("00000000" + "{nao");
    broken.writeUInt32LE(1, 0);
    broken.writeUInt32LE(4, 4);
    expect(() => new FrameReader().push(broken)).toThrow();
  });
});

describe("há um Discord aberto? (#161)", () => {
  it("acha o canal sem mandar nada, e não deixa nada aberto", async () => {
    const discord = await fakeDiscord();
    expect(await discordOpen([freePath(), discord.path])).toBe(true);
    await vi.waitFor(() => expect(discord.live[0]?.destroyed).toBe(true));
    expect(discord.got).toEqual([]);
  });

  it("sem canal nenhum: não", async () => {
    expect(await discordOpen([freePath(), freePath()])).toBe(false);
    expect(await discordOpen([])).toBe(false);
  });
});

describe("a conversa", () => {
  it("cumprimenta com o Application ID, e só vale depois do READY", async () => {
    let greet: (() => void) | null = null;
    const discord = await fakeDiscord((message, socket) => (greet = () => ready(message, socket)));
    const { ipc } = client([freePath(), discord.path]);
    const connected = vi.fn();
    const done = ipc.connect().then((ok) => (connected(ok), ok));
    await vi.waitFor(() => expect(greet).not.toBeNull());
    expect(discord.got).toEqual([{ op: 0, data: { v: 1, client_id: "123" } }]);
    expect(connected).not.toHaveBeenCalled();
    greet!();
    expect(await done).toBe(true);
    ipc.close();
  });

  it("mostra e limpa com o pid do app", async () => {
    const discord = await fakeDiscord();
    const { ipc, onClose } = client([discord.path]);
    expect(await ipc.connect()).toBe(true);
    ipc.send(ACTIVITY);
    ipc.send(null);
    await vi.waitFor(() => expect(discord.got).toHaveLength(3));
    const [, show, clear] = discord.got;
    expect(show).toMatchObject({ op: 1, data: { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity: ACTIVITY } } });
    expect(clear!.data.args).toEqual({ pid: process.pid });
    expect(show!.data.nonce).not.toBe(clear!.data.nonce);
    // Fechar por aqui não é o Discord caindo.
    ipc.close();
    await vi.waitFor(() => expect(discord.live[0]!.readableEnded || discord.live[0]!.destroyed).toBe(true));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a última mensagem chega mesmo fechando logo em seguida", async () => {
    const discord = await fakeDiscord();
    const { ipc } = client([discord.path]);
    await ipc.connect();
    ipc.send(null);
    ipc.close();
    await vi.waitFor(() => expect(discord.got.at(-1)?.data.cmd).toBe("SET_ACTIVITY"));
  });

  it("responde ao ping", async () => {
    const discord = await fakeDiscord();
    const { ipc } = client([discord.path]);
    await ipc.connect();
    discord.live[0]!.write(encodeFrame(3, { n: 7 }));
    await vi.waitFor(() => expect(discord.got.at(-1)).toEqual({ op: 4, data: { n: 7 } }));
    ipc.close();
  });

  it("sem Discord, recusado ou mudo: false, sem erro", async () => {
    expect(await client([freePath()]).ipc.connect()).toBe(false);
    const refusing = await fakeDiscord((_message, socket) => socket.end(encodeFrame(2, { code: 4000, message: "Invalid Client ID" })));
    const refused = client([refusing.path]);
    expect(await refused.ipc.connect()).toBe(false);
    expect(refused.log.mock.calls.flat().join()).toContain("4000");
    expect(refused.onClose).not.toHaveBeenCalled();
    const mute = await fakeDiscord(() => {});
    expect(await client([mute.path]).ipc.connect()).toBe(false);
  });

  it("um canal mudo não impede o seguinte", async () => {
    const mute = await fakeDiscord(() => {});
    const discord = await fakeDiscord();
    const { ipc } = client([mute.path, discord.path]);
    expect(await ipc.connect()).toBe(true);
    ipc.close();
  });

  it("o Discord fechou, ou mandou lixo: avisa uma vez", async () => {
    const discord = await fakeDiscord();
    const first = client([discord.path]);
    await first.ipc.connect();
    discord.live[0]!.destroy();
    await vi.waitFor(() => expect(first.onClose).toHaveBeenCalledTimes(1));
    first.ipc.send(ACTIVITY);
    first.ipc.close();
    const second = client([discord.path]);
    await second.ipc.connect();
    discord.live[1]!.write(Buffer.alloc(16, 0xff));
    await vi.waitFor(() => expect(second.onClose).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(first.onClose).toHaveBeenCalledTimes(1);
    expect(second.onClose).toHaveBeenCalledTimes(1);
  });

  it("um erro do Discord vai para o log só com o código", async () => {
    const discord = await fakeDiscord((message, socket) => (message.op === 0 ? ready(message, socket) : socket.write(encodeFrame(1, { cmd: "SET_ACTIVITY", evt: "ERROR", data: { code: 4000, message: "child segredo" } }))));
    const { ipc, log, onClose } = client([discord.path]);
    await ipc.connect();
    ipc.send(ACTIVITY);
    await vi.waitFor(() => expect(log.mock.calls.flat().join()).toContain("4000"));
    expect(log.mock.calls.flat().join()).not.toContain("segredo");
    expect(onClose).not.toHaveBeenCalled();
    ipc.close();
  });

  it("fechado no meio da conexão, não fica nada aberto", async () => {
    const mute = await fakeDiscord(() => {});
    const { ipc, onClose } = client([mute.path]);
    const done = ipc.connect();
    await vi.waitFor(() => expect(mute.got).toHaveLength(1));
    ipc.close();
    expect(await done).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});
