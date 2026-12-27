import { fork as nodeFork, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer as netServer, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { officeFetch } from "../src/net/pinned.js";
import { EmbeddedServer, type ServerLaunch } from "../src/host/server-process.js";

const fakeEntry = fileURLToPath(new URL("./fixtures/fake-embedded.mjs", import.meta.url));
const realEntry = fileURLToPath(new URL("../../server/dist/embedded.js", import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = netServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

/** true quando algo aceita conexão na porta. */
function accepts(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

let dir: string;
let servers: EmbeddedServer[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-proc-"));
  servers = [];
});
afterEach(async () => {
  for (const server of servers) await server.stop(300);
  rmSync(dir, { recursive: true, force: true });
});

const launchFor = (entry: string, port: number): ServerLaunch => ({
  node: process.execPath,
  entry,
  host: "127.0.0.1",
  port,
  publicUrl: `https://127.0.0.1:${port}`,
  dataDir: dir,
  mapFile: "/x/office.tmj",
  floor: null,
  officeName: null,
  officePassword: null,
  admins: null,
});

/** `mode` em lista: um modo por filho, na ordem dos `start`. */
function fakeServer(mode: string | string[], extra: { readyTimeoutMs?: number; envSeen?: NodeJS.ProcessEnv[]; children?: ChildProcess[] } = {}) {
  const logs: string[] = [];
  const entries: Array<{ message: string; level: string | undefined }> = [];
  const modes = typeof mode === "string" ? [] : [...mode];
  const next = (): string => (typeof mode === "string" ? mode : (modes.shift() ?? "ready"));
  const server = new EmbeddedServer({
    log: (message, level) => {
      logs.push(message);
      entries.push({ message, level });
    },
    readyTimeoutMs: extra.readyTimeoutMs,
    fork: ((entry, args, options) => {
      extra.envSeen?.push(options?.env ?? {});
      const child = nodeFork(entry, args, { ...options, env: { ...options?.env, FAKE_MODE: next() } });
      extra.children?.push(child);
      return child;
    }) as typeof nodeFork,
  });
  servers.push(server);
  return { server, logs, entries };
}

describe("EmbeddedServer com o dublê", () => {
  it("ready dá ok e running()", async () => {
    const { server } = fakeServer("ready");
    const result = await server.start(launchFor(fakeEntry, 4700));
    expect(result).toMatchObject({ ok: true, anchor: "ANCHOR" });
    expect(result).not.toHaveProperty("adminInvite");
    expect(server.running()).toBe(true);
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "failed" });
    await server.stop();
    expect(server.running()).toBe(false);
  });

  it("setOwner conta ao servidor no ar quem é o dono; com ele desligado não faz nada (#127)", async () => {
    const { server, logs } = fakeServer("ready");
    server.setOwner("ana");
    await server.start(launchFor(fakeEntry, 4700));
    server.setOwner("bia");
    await expect.poll(() => logs).toEqual(["[escritório] dono: bia"]);
  });

  it("porta ocupada dá port-in-use", async () => {
    const { server } = fakeServer("port");
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "port-in-use" });
  });

  it("sem resposta dá timeout e mata o filho", async () => {
    const { server } = fakeServer("silent", { readyTimeoutMs: 500 });
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "timeout" });
    await expect.poll(() => server.running(), { timeout: 3000 }).toBe(false);
  });

  it("filho preso na subida (ignora o SIGTERM e o stop) some no prazo, e o start seguinte funciona", async () => {
    const children: ChildProcess[] = [];
    // 3 s, e não 500 ms: o segundo filho é um Node de verdade subindo, e com a suíte inteira em paralelo ele passa de 500 ms
    // (o start voltava "timeout"). O primeiro nunca fica pronto, então o prazo só custa a espera dele.
    const { server } = fakeServer(["hung", "ready"], { readyTimeoutMs: 3000, children });
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "timeout" });
    // Logo depois do prazo, sem esperar: o filho preso não pode travar a próxima tentativa.
    // O erro aparece na falha (o `.ok` sozinho escondia que era "timeout").
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual(expect.objectContaining({ ok: true }));
    const hung = children[0]!;
    await expect.poll(() => hung.exitCode !== null || hung.signalCode !== null, { timeout: 3000 }).toBe(true);
  });

  it("saída que ninguém pediu chama onExit", async () => {
    const { server } = fakeServer("crash");
    let exited = 0;
    server.onExit(() => exited++);
    expect((await server.start(launchFor(fakeEntry, 4700))).ok).toBe(true);
    await expect.poll(() => exited, { timeout: 3000 }).toBe(1);
    expect(server.running()).toBe(false);
  });

  it("stop não chama onExit", async () => {
    const { server } = fakeServer("ready");
    let exited = 0;
    server.onExit(() => exited++);
    await server.start(launchFor(fakeEntry, 4700));
    await server.stop();
    expect(exited).toBe(0);
  });

  it("filho que ignora o stop é morto no prazo", async () => {
    const { server } = fakeServer("stubborn");
    await server.start(launchFor(fakeEntry, 4700));
    await server.stop(300);
    expect(server.running()).toBe(false);
  });

  it("o env do filho não herda WF_* e leva a configuração do app", async () => {
    process.env.WF_TLS_PIN_FILE = "/herdado";
    const envSeen: NodeJS.ProcessEnv[] = [];
    try {
      const { server } = fakeServer("ready", { envSeen });
      await server.start(launchFor(fakeEntry, 4701));
    } finally {
      delete process.env.WF_TLS_PIN_FILE;
    }
    const env = envSeen[0]!;
    expect(env.WF_TLS_PIN_FILE).toBeUndefined();
    expect(env).toMatchObject({ WF_PORT: "4701", WF_HOST: "127.0.0.1", WF_PUBLIC_URL: "https://127.0.0.1:4701", WF_DATA_DIR: dir, WF_TLS: "self-signed" });
  });

  it("a senha do escritório e os admins vão como WF_OFFICE_PASSWORD e WF_ADMINS; null não leva as variáveis", async () => {
    const envSeen: NodeJS.ProcessEnv[] = [];
    const { server } = fakeServer("ready", { envSeen });
    await server.start({ ...launchFor(fakeEntry, 4706), officePassword: "segredo", admins: "ana" });
    await server.stop(300);
    await server.start(launchFor(fakeEntry, 4707));
    expect(envSeen[0]).toMatchObject({ WF_OFFICE_PASSWORD: "segredo", WF_ADMINS: "ana" });
    expect(envSeen[1]!.WF_OFFICE_PASSWORD).toBeUndefined();
    expect(envSeen[1]!.WF_ADMINS).toBeUndefined();
  });

  it("o nome do escritório vai como WF_OFFICE_NAME; null não leva a variável", async () => {
    const envSeen: NodeJS.ProcessEnv[] = [];
    const { server } = fakeServer("ready", { envSeen });
    await server.start({ ...launchFor(fakeEntry, 4704), officeName: "Loja" });
    await server.stop(300);
    await server.start(launchFor(fakeEntry, 4705));
    expect(envSeen[0]).toMatchObject({ WF_OFFICE_NAME: "Loja" });
    expect(envSeen[1]!.WF_OFFICE_NAME).toBeUndefined();
  });

  it("o mapa vai como WF_MAP e o piso como WF_FLOOR; null não leva WF_FLOOR (nem o herdado) (#126)", async () => {
    process.env.WF_FLOOR = "wood";
    const envSeen: NodeJS.ProcessEnv[] = [];
    try {
      const { server } = fakeServer("ready", { envSeen });
      await server.start({ ...launchFor(fakeEntry, 4702), mapFile: "/x/rooms-studio.tmj", floor: "concrete" });
      await server.stop(300);
      await server.start(launchFor(fakeEntry, 4703));
    } finally {
      delete process.env.WF_FLOOR;
    }
    expect(envSeen[0]).toMatchObject({ WF_MAP: "/x/rooms-studio.tmj", WF_FLOOR: "concrete" });
    expect(envSeen[1]).toMatchObject({ WF_MAP: "/x/office.tmj" });
    expect(envSeen[1]!.WF_FLOOR).toBeUndefined();
  });

  it("numa planta em que não cabe todo mundo, diz quantas pessoas e quantas mesas (#126)", async () => {
    const { server, logs } = fakeServer("plan-too-small");
    expect(await server.start(launchFor(fakeEntry, 4708))).toEqual({ ok: false, error: "plan-too-small", people: 6, desks: 4 });
    expect(logs).toContain("[escritório] a planta tem 4 mesas, e 6 pessoas têm uma");
  });

  it("as linhas do filho (stdout e stderr) vão para o log com o prefixo", async () => {
    const { server, logs } = fakeServer("output");
    await server.start(launchFor(fakeEntry, 4700));
    await expect.poll(() => logs).toEqual(expect.arrayContaining(["[escritório] linha-stdout", "[escritório] linha-stderr"]));
  });

  it("o stdout do filho vai como info e o stderr como erro", async () => {
    const { server, entries } = fakeServer("output");
    await server.start(launchFor(fakeEntry, 4700));
    await expect.poll(() => entries).toEqual(
      expect.arrayContaining([
        { message: "[escritório] linha-stdout", level: "info" },
        { message: "[escritório] linha-stderr", level: "error" },
      ]),
    );
  });

  it("failed com motivo: o motivo do filho chega ao log como erro", async () => {
    const { server, entries } = fakeServer("fail");
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "failed" });
    expect(entries).toContainEqual({ message: expect.stringContaining("o servidor não gerou o certificado"), level: "error" });
  });

  it("prazo estourado vai ao log como erro", async () => {
    const { server, entries } = fakeServer("silent", { readyTimeoutMs: 300 });
    expect(await server.start(launchFor(fakeEntry, 4700))).toEqual({ ok: false, error: "timeout" });
    expect(entries).toContainEqual({ message: expect.stringContaining("não respondeu"), level: "error" });
  });

  it("Node inexistente: failed, não trava e uma nova tentativa funciona", async () => {
    const { server } = fakeServer("ready");
    const result = await server.start({ ...launchFor(fakeEntry, 4700), node: join(dir, "nao-existe-node") });
    expect(result).toEqual({ ok: false, error: "failed" });
    expect(server.running()).toBe(false);
    await server.stop(300);
    expect((await server.start(launchFor(fakeEntry, 4700))).ok).toBe(true);
  });
});

describe.skipIf(!existsSync(realEntry))("EmbeddedServer com o servidor de verdade", () => {
  it("liga, responde com a âncora e desliga", async () => {
    const port = await freePort();
    const server = new EmbeddedServer({ log: () => {} });
    servers.push(server);
    const result = await server.start({ ...launchFor(realEntry, port), mapFile: fileURLToPath(new URL("../../../assets/map/open-corporate.tmj", import.meta.url)), floor: "wood" });
    if (!result.ok) throw new Error(`não subiu: ${result.error}`);
    const response = await officeFetch(result.anchor)(`https://127.0.0.1:${port}/api/health`);
    expect(response.status).toBe(200);
    await server.stop();
    expect(await accepts(port)).toBe(false);
  }, 30_000);

  it("porta ocupada: o filho manda o failed antes de fechar o canal", async () => {
    const blocker = netServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const port = (blocker.address() as { port: number }).port;
    const child = nodeFork(realEntry, [], {
      execPath: process.execPath,
      execArgv: [],
      env: { ...process.env, WF_HOST: "127.0.0.1", WF_PORT: String(port), WF_PUBLIC_URL: `https://127.0.0.1:${port}`, WF_DATA_DIR: dir, WF_TLS: "self-signed" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      windowsHide: true,
    });
    const events: string[] = [];
    child.on("message", (message) => events.push(`message:${(message as { type?: string; reason?: string }).type}:${(message as { reason?: string }).reason}`));
    child.on("disconnect", () => events.push("disconnect"));
    try {
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
      expect(events).toEqual(["message:failed:port-in-use", "disconnect"]);
    } finally {
      child.kill();
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  }, 30_000);

  it("o app cair (disconnect) faz o filho sair sozinho e liberar a porta", async () => {
    const port = await freePort();
    const child = nodeFork(realEntry, [], {
      execPath: process.execPath,
      execArgv: [],
      env: { ...process.env, WF_HOST: "127.0.0.1", WF_PORT: String(port), WF_PUBLIC_URL: `https://127.0.0.1:${port}`, WF_DATA_DIR: dir, WF_TLS: "self-signed" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      windowsHide: true,
    });
    try {
      const first = await new Promise<unknown>((resolve, reject) => {
        child.once("message", (message) => resolve(message));
        child.once("exit", () => reject(new Error("o filho saiu antes do ready")));
      });
      // A primeira mensagem é o ready (e não um failed), e a porta estava aceitando antes do disconnect.
      expect(first).toMatchObject({ type: "ready" });
      expect(await accepts(port)).toBe(true);
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.disconnect();
      await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error("o filho não saiu em 5 s")), 5000))]);
      expect(await accepts(port)).toBe(false);
    } finally {
      child.kill();
    }
  }, 30_000);
});
