import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { connect, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { LOCAL_PROTOCOL_VERSION } from "@workforces/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { channelPath } from "../src/channel/index.js";
import { runHookCommand } from "../src/claude/hooks.js";
import { main } from "../src/main.js";
import { Mirror } from "../src/mirror/mirror.js";
import { stripAnsi } from "./helpers/ansi.js";
import { sleep, waitUntil } from "./helpers/wait.js";

const dirs: string[] = [];
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
const cleanTempDirs = () => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
};

const FAKE = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
const APP_MESSAGE = 'open the agent from the WorkForces app ("Call agent")';

function bufferIO() {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = "";
  let err = "";
  stdout.on("data", (chunk: Buffer) => {
    out += chunk.toString("utf8");
  });
  stderr.on("data", (chunk: Buffer) => {
    err += chunk.toString("utf8");
  });
  return { io: { stdin: new PassThrough(), stdout, stderr }, out: () => out, err: () => err };
}

const home = () => tempDir("wf-main-");
const channelId = () => randomBytes(16).toString("hex");
const agentArgs = (agentId = randomUUID(), channel = channelId()) => ["--agent-id", agentId, "--channel", channel];

const sockets: Socket[] = [];
const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
  for (const server of servers.splice(0)) server.close();
  cleanTempDirs();
});

const context = (argv: string[], env: NodeJS.ProcessEnv, io = bufferIO()) => ({
  ctx: { argv, env, cwd: process.cwd(), io: io.io, platform: process.platform },
  io,
});

/** Conecta ao canal assim que o invólucro abrir; junta as linhas recebidas. */
async function channelClient(path: string) {
  for (let attempt = 0; ; attempt++) {
    const socket = connect(path);
    sockets.push(socket);
    const opened = await Promise.race([once(socket, "connect").then(() => true), once(socket, "error").then(() => false)]);
    if (opened) {
      let raw = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk: string) => {
        raw += chunk;
      });
      socket.on("error", () => {});
      return {
        send: (message: unknown) => socket.write(`${JSON.stringify(message)}\n`),
        messages: () =>
          raw
            .split("\n")
            .filter(Boolean)
            .map((text) => JSON.parse(text) as Record<string, unknown>),
      };
    }
    if (attempt > 100) throw new Error(`o canal ${path} não abriu`);
    await sleep(50);
  }
}

describe("main", () => {
  it("sem argumentos mostra o uso", async () => {
    const { ctx, io } = context([], { WORKFORCES_HOME: home() });
    expect(await main(ctx)).toBe(0);
    expect(io.out()).toContain("workforces claude|codex|gemini --agent-id <uuid> --channel <id>");
    expect(io.out()).not.toContain("login");
  });

  it("comando desconhecido devolve 2", async () => {
    const { ctx, io } = context(["login"], { WORKFORCES_HOME: home() });
    expect(await main(ctx)).toBe(2);
    expect(io.err()).toContain("unknown command: login");
  });

  it("claude sem --channel, ou com --agent-id inválido, sai com 2 e pede o app", async () => {
    const env = { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath };
    for (const argv of [
      ["claude", FAKE, "--once"],
      ["claude", "--agent-id", randomUUID(), FAKE, "--once"],
      ["claude", "--agent-id", "nao-e-uuid", "--channel", channelId(), FAKE, "--once"],
      ["claude", "--agent-id", randomUUID(), "--channel", "../x", FAKE, "--once"],
      ["claude", "--agent-id", randomUUID(), "--channel"],
    ]) {
      const { ctx, io } = context(argv, env);
      expect(await main(ctx)).toBe(2);
      expect(io.err()).toContain(APP_MESSAGE);
    }
  });

  it("claude fora do PATH devolve 127", async () => {
    const { ctx, io } = context(["claude", ...agentArgs()], { WORKFORCES_HOME: home(), PATH: home() });
    expect(await main(ctx)).toBe(127);
    expect(io.err()).toContain("couldn't find `claude`");
  });

  it("sem terminal roda o claude direto e repassa o código", async () => {
    const env = { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath };
    const { ctx } = context(["claude", ...agentArgs(), FAKE, "--once"], env);
    expect(await main(ctx)).toBe(5);
  });

  it("o start pelo canal liga o espelho ao escritório, e os avisos aparecem ao sair", async () => {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    servers.push(wss);
    await once(wss, "listening");
    const seen: { authorization?: string; hello?: Record<string, unknown> } = {};
    wss.on("connection", (socket, request) => {
      seen.authorization = request.headers.authorization;
      socket.once("message", (data) => {
        seen.hello = JSON.parse(data.toString()) as Record<string, unknown>;
      });
    });

    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 30 });
    const stderr = new PassThrough();
    let out = "";
    let err = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString("utf8");
    });
    const agentId = randomUUID();
    const channel = channelId();
    const homeDir = home();
    const env = { ...process.env, WORKFORCES_HOME: homeDir, WORKFORCES_CLAUDE_BIN: process.execPath };
    const done = main({
      argv: ["claude", ...agentArgs(agentId, channel), FAKE],
      env,
      cwd: process.cwd(),
      io: { stdin, stdout, stderr },
      platform: process.platform,
    });
    await waitUntil(() => stripAnsi(out).includes("OLÁ_DO_FALSO"), 15_000, "saída do falso");

    const app = await channelClient(channelPath(channel));
    app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
    await waitUntil(() => app.messages().length >= 1, 5000, "info");
    expect(app.messages()[0]).toMatchObject({ type: "info", agentId, label: null, office: null, cols: 100, rows: 30 });

    const server = `http://127.0.0.1:${(wss.address() as AddressInfo).port}`;
    const token = "wf_" + "t".repeat(43);
    app.send({ type: "start", server, token, label: "loja", secretPatterns: ["("] });
    // O espelho também manda `status` pelo canal quando o Claude muda de estado, a qualquer momento: só os `info` contam.
    const infos = () => app.messages().filter((message) => message.type === "info");
    await waitUntil(() => infos().length >= 2, 5000, "info depois do start");
    expect(infos()[1]).toMatchObject({ type: "info", label: "loja", office: server });
    await waitUntil(() => seen.hello !== undefined, 10_000, "hello no escritório");
    expect(seen.authorization).toBe(`Bearer ${token}`);
    expect(seen.hello).toMatchObject({ type: "hello", kind: "agent", agentId, label: "loja" });
    expect(stripAnsi(out)).not.toContain(token);

    stdin.write("sair\r");
    expect(await done).toBe(7);
    // Durante a sessão a ponte não escreve no terminal: o aviso só aparece ao sair, uma vez.
    expect(err.split("invalid secret pattern").length - 1).toBe(1);
    // O token não vaza por nenhum lugar que a ponte escreve: terminal, stderr e os arquivos dela (#22).
    expect(err).not.toContain(token);
    const written = filesUnder(homeDir).map((file) => readFileSync(file, "utf8"));
    expect(written.length).toBeGreaterThan(0);
    for (const text of written) expect(text).not.toContain(token);
  });

  it("liberar um colega acelera os quadros do escritório; tirar, ou a conexão cair e voltar, desfaz (#94)", async () => {
    const pace = vi.spyOn(Mirror.prototype, "setTypist");
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    servers.push(wss);
    await once(wss, "listening");
    const sockets: { close(): void }[] = [];
    let hellos = 0;
    wss.on("connection", (socket) => {
      sockets.push(socket);
      socket.once("message", () => hellos++);
    });
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 30 });
    let out = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    const channel = channelId();
    const done = main({
      argv: ["claude", ...agentArgs(randomUUID(), channel), FAKE],
      env: { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath },
      cwd: process.cwd(),
      io: { stdin, stdout, stderr: new PassThrough() },
      platform: process.platform,
    });
    try {
      await waitUntil(() => stripAnsi(out).includes("OLÁ_DO_FALSO"), 15_000, "saída do falso");
      const app = await channelClient(channelPath(channel));
      app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
      app.send({ type: "start", server: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`, token: "wf_" + "t".repeat(43), label: "loja", secretPatterns: [] });
      await waitUntil(() => hellos === 1, 10_000, "hello no escritório");
      const calls = () => pace.mock.calls.map(([on]) => on);
      app.send({ type: "share", userId: 7, name: "bia" });
      await waitUntil(() => calls().length === 1, 5000, "liberar");
      app.send({ type: "share", userId: null });
      await waitUntil(() => calls().length === 2, 5000, "tirar");
      app.send({ type: "share", userId: 7, name: "bia" });
      await waitUntil(() => calls().length === 3, 5000, "liberar de novo");
      sockets[0]!.close();
      await waitUntil(() => calls().length === 4, 15_000, "reconectar");
      expect(calls()).toEqual([true, false, true, false]);
    } finally {
      stdin.write("sair\r");
      await done;
      pace.mockRestore();
    }
  }, 60_000);

  it("os hooks do Claude avisam o app pelo canal (terminou), e digitar no agente apaga o aviso (#72)", async () => {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 30 });
    let out = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    const channel = channelId();
    const env = { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath };
    const done = main({
      argv: ["claude", ...agentArgs(randomUUID(), channel), FAKE],
      env,
      cwd: process.cwd(),
      io: { stdin, stdout, stderr: new PassThrough() },
      platform: process.platform,
      self: { node: process.execPath, cli: "/caminho/do/cli.js" },
    });
    await waitUntil(() => /hook=\S+\s/.test(stripAnsi(out)), 15_000, "saída do falso");
    const text = stripAnsi(out);
    const hookPath = /hook=(\S+)\s/.exec(text)![1]!;
    expect(hookPath).not.toBe("-");
    // O --settings vai no fim dos argumentos, com o arquivo dos hooks.
    const settingsFile = /args=(?:.*\|)?--settings\|(\S+)\s/.exec(text)![1]!.replaceAll("_", " ");
    expect(JSON.parse(readFileSync(settingsFile, "utf8")).hooks.Stop[0].hooks[0].command).toContain("'/caminho/do/cli.js' hook stop");

    const app = await channelClient(channelPath(channel));
    app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
    await waitUntil(() => app.messages().length >= 1, 5000, "info");
    expect(app.messages()[0]).toMatchObject({ type: "info", attention: null });

    await runHookCommand("stop", { WORKFORCES_HOOK: hookPath });
    const attentions = () => app.messages().filter((message) => message.type === "attention");
    await waitUntil(() => attentions().length >= 1, 5000, "aviso");
    expect(attentions()[0]).toEqual({ type: "attention", kind: "done" });

    app.send({ type: "input", data: "x" });
    await waitUntil(() => attentions().length >= 2, 5000, "aviso apagado");
    expect(attentions()[1]).toEqual({ type: "attention", kind: null });

    stdin.write("\rsair\r");
    expect(await done).toBe(7);
    // O arquivo dos hooks some com a sessão.
    expect(() => readFileSync(settingsFile)).toThrow();
  });

  describe.each([
    { ai: "codex", program: "codex", bin: "WORKFORCES_CODEX_BIN" },
    { ai: "gemini", program: "agy", bin: "WORKFORCES_GEMINI_BIN" },
  ])("$ai segue as regras da ponte do Claude (#9)", ({ ai, program, bin }) => {
    it("só o app abre: sem o canal sai com 2; sem o programa, 127 com o nome dele; `which` diz se está instalado", async () => {
      const outside = context([ai, FAKE, "--once"], { ...process.env, WORKFORCES_HOME: home(), [bin]: process.execPath });
      expect(await main(outside.ctx)).toBe(2);
      expect(outside.io.err()).toContain(APP_MESSAGE);
      const empty = { WORKFORCES_HOME: home(), PATH: home() };
      const missing = context([ai, ...agentArgs()], empty);
      expect(await main(missing.ctx)).toBe(127);
      expect(missing.io.err()).toContain(`couldn't find \`${program}\``);
      const absent = context(["which", ai], empty);
      expect(await main(absent.ctx)).toBe(127);
      const present = context(["which", ai], { ...empty, [bin]: process.execPath });
      expect(await main(present.ctx)).toBe(0);
      // A variável que aponta para o que não existe também é "não achei".
      const broken = context(["which", ai], { ...empty, [bin]: join(home(), "nada") });
      expect(await main(broken.ctx)).toBe(127);
      expect(absent.io.out() + absent.io.err() + present.io.out() + present.io.err()).toBe("");
    });

    it("o dono muda o nome e encerra o agente pelo app (#83)", async () => {
      const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
      servers.push(wss);
      await once(wss, "listening");
      const office: Record<string, unknown>[] = [];
      wss.on("connection", (socket) => socket.on("message", (data) => office.push(JSON.parse(data.toString()) as Record<string, unknown>)));
      const stdin = Object.assign(new PassThrough(), { isTTY: true });
      const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 200, rows: 30 });
      stdout.resume();
      const channel = channelId();
      const done = main({
        argv: [ai, ...agentArgs(randomUUID(), channel), FAKE],
        env: { ...process.env, WORKFORCES_HOME: home(), [bin]: process.execPath },
        cwd: process.cwd(),
        io: { stdin, stdout, stderr: new PassThrough() },
        platform: process.platform,
        self: { node: process.execPath, cli: "/caminho/do/cli.js" },
      });
      const app = await channelClient(channelPath(channel));
      const infos = () => app.messages().filter((message) => message.type === "info");
      app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
      await waitUntil(() => infos().length >= 1, 15_000, "info");
      expect(infos()[0]).toMatchObject({ canManage: true });
      app.send({ type: "start", server: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`, token: "wf_" + "t".repeat(43), label: "loja", secretPatterns: [] });
      await waitUntil(() => office.length >= 1, 10_000, "hello no escritório");
      app.send({ type: "rename", label: "Vitrine" });
      await waitUntil(() => office.some((message) => message.type === "renamed"), 5000, "nome novo no escritório");
      expect(office.find((message) => message.type === "renamed")).toEqual({ type: "renamed", label: "Vitrine" });
      await waitUntil(() => infos().some((info) => info.label === "Vitrine"), 5000, "nome novo no app");
      // Encerrado pelo dono: código 0, e o terminal fecha a janela.
      app.send({ type: "stop" });
      expect(await done).toBe(0);
    });

    it("espelha com máscara, diz qual IA é, avisa pelo estado do terminal e só o dono digita", async () => {
      const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
      servers.push(wss);
      await once(wss, "listening");
      const office: Record<string, unknown>[] = [];
      let colleague: { send(data: string): void } | undefined;
      wss.on("connection", (socket) => {
        socket.on("message", (data) => office.push(JSON.parse(data.toString()) as Record<string, unknown>));
        colleague = socket;
        // Ninguém foi liberado: o que um colega mandar não chega ao terminal.
        socket.once("message", () => {
          socket.send(JSON.stringify({ type: "remoteInput", userId: 9, data: "intruso\r" }));
          socket.send(JSON.stringify({ type: "remoteMouse", userId: 9, mouse: { kind: "wheel", lines: -3, col: 0, row: 0 } }));
        });
      });
      const stdin = Object.assign(new PassThrough(), { isTTY: true });
      const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 200, rows: 30 });
      let out = "";
      stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      const channel = channelId();
      const homeDir = home();
      const done = main({
        argv: [ai, ...agentArgs(randomUUID(), channel), FAKE],
        env: { ...process.env, WORKFORCES_HOME: homeDir, [bin]: process.execPath },
        cwd: process.cwd(),
        io: { stdin, stdout, stderr: new PassThrough() },
        platform: process.platform,
        self: { node: process.execPath, cli: "/caminho/do/cli.js" },
      });
      await waitUntil(() => /hook=\S+\s/.test(stripAnsi(out)), 15_000, "saída do falso");
      // Nada do Claude vai para a outra IA: nem o --settings nem o canal dos hooks.
      expect(stripAnsi(out)).toContain("hook=-");
      expect(stripAnsi(out)).not.toContain("--settings");

      const app = await channelClient(channelPath(channel));
      const of = (type: string) => app.messages().filter((message) => message.type === type);
      app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
      await waitUntil(() => of("info").length >= 1, 5000, "info");
      expect(of("info")[0]).toMatchObject({ ai, attention: null, canShare: true, canMouse: true, sharedWith: null });
      const token = "wf_" + "t".repeat(43);
      app.send({ type: "start", server: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`, token, label: "loja", secretPatterns: ["segredo-[0-9]+"] });
      await waitUntil(() => office.length >= 1, 10_000, "hello no escritório");
      expect(office[0]).toMatchObject({ type: "hello", label: "loja", ai });

      app.send({ type: "watch" });
      stdin.write("segredo-123\r");
      await waitUntil(() => JSON.stringify(app.messages()).includes("eco:"), 10_000, "eco na tela local");
      const seen = JSON.stringify(app.messages());
      expect(seen).not.toContain("segredo-123");
      expect(seen).not.toContain("ghp_aaaa");
      expect(stripAnsi(out)).not.toContain("intruso");

      stdin.write("estado done\r");
      await waitUntil(() => of("attention").length >= 1, 5000, "aviso de terminou");
      expect(of("attention")[0]).toEqual({ type: "attention", kind: "done" });
      app.send({ type: "input", data: "x" });
      await waitUntil(() => of("attention").length >= 2, 5000, "aviso apagado");
      expect(of("attention")[1]).toEqual({ type: "attention", kind: null });

      // Quem usou (#172): só depois de liberado, e sem o que foi digitado.
      expect(of("info").some((info) => "usedBy" in info)).toBe(false);
      app.send({ type: "share", userId: 9, name: "Bia" });
      await waitUntil(() => office.some((message) => message.type === "shareChanged"), 5000, "colega liberada");
      expect(of("info").some((info) => "usedBy" in info)).toBe(false);
      colleague!.send(JSON.stringify({ type: "remoteInput", userId: 9, data: "x" }));
      await waitUntil(() => of("info").some((info) => "usedBy" in info), 5000, "quem usou");
      expect(of("info").at(-1)).toMatchObject({ sharedWith: 9, usedBy: { userId: 9, name: "Bia" } });
      app.send({ type: "rename", label: "Vitrine" });
      await waitUntil(() => of("info").at(-1)?.label === "Vitrine", 5000, "nome novo");
      expect(of("info").at(-1)).not.toHaveProperty("usedBy");

      // A tela parada não é o agente parado, se ele diz que trabalha (#172).
      const states = () => app.messages().flatMap((message) => (message.type === "status" || message.type === "info" ? [message.state] : []));
      stdin.write("\restado working\r");
      await waitUntil(() => states().at(-1) === "working", 5000, "trabalhando");
      const before = states().length;
      await new Promise((resolve) => setTimeout(resolve, 4_500));
      expect(states().slice(before)).toEqual([]);
      stdin.write("estado done\r");
      await waitUntil(() => states().at(-1) === "idle", 8000, "parado");

      stdin.write("sair\r");
      expect(await done).toBe(7);
      for (const file of filesUnder(homeDir)) expect(readFileSync(file, "utf8")).not.toContain(token);
    });
  });

  it.each([
    { ai: "claude", bin: "WORKFORCES_CLAUDE_BIN", expected: "--continue" },
    { ai: "codex", bin: "WORKFORCES_CODEX_BIN", expected: "resume|--last" },
    { ai: "gemini", bin: "WORKFORCES_GEMINI_BIN", expected: "--continue" },
  ])("--resume volta à última conversa do jeito de cada IA: $ai (#9)", async ({ ai, bin, expected }) => {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 200, rows: 30 });
    let out = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    // O programa falso é um script à parte: os argumentos dele são só os que a ponte montou.
    const dir = home();
    const windows = process.platform === "win32";
    const fake = join(dir, windows ? "falso.cmd" : "falso.sh");
    writeFileSync(fake, windows ? `@"${process.execPath}" "${FAKE}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
    const done = main({
      argv: [ai, ...agentArgs(), "--resume"],
      env: { ...process.env, WORKFORCES_HOME: dir, [bin]: fake },
      cwd: process.cwd(),
      io: { stdin, stdout, stderr: new PassThrough() },
      platform: process.platform,
    });
    await waitUntil(() => /hook=\S+\s/.test(stripAnsi(out)), 15_000, "saída do falso");
    expect(/args=(\S+)/.exec(stripAnsi(out))![1]!.startsWith(expected)).toBe(true);
    stdin.write("sair\r");
    expect(await done).toBe(7);
  });

  it("a âncora do start chega à conexão com o escritório: com ela, o hello passa pelo TLS próprio (#22)", async () => {
    const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../../app/test/fixtures/tls/${name}`, import.meta.url)), "utf8");
    const https = createHttpsServer({ cert: fixture("a.crt"), key: fixture("a.key") });
    const wss = new WebSocketServer({ server: https });
    servers.push(wss);
    const hellos: unknown[] = [];
    wss.on("connection", (socket) => socket.once("message", (data) => hellos.push(JSON.parse(data.toString()))));
    https.listen(0, "127.0.0.1");
    await once(https, "listening");
    try {
      const stdin = Object.assign(new PassThrough(), { isTTY: true });
      const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 30 });
      let out = "";
      stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      const channel = channelId();
      const done = main({
        argv: ["claude", ...agentArgs(randomUUID(), channel), FAKE],
        env: { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath },
        cwd: process.cwd(),
        io: { stdin, stdout, stderr: new PassThrough() },
        platform: process.platform,
      });
      await waitUntil(() => stripAnsi(out).includes("OLÁ_DO_FALSO"), 15_000, "saída do falso");
      const app = await channelClient(channelPath(channel));
      app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
      await waitUntil(() => app.messages().length >= 1, 5000, "info");
      const server = `https://127.0.0.1:${(https.address() as AddressInfo).port}`;
      app.send({ type: "start", server, token: "wf_" + "t".repeat(43), label: "loja", secretPatterns: [], anchor: fixture("a.crt") });
      await waitUntil(() => hellos.length === 1, 10_000, "hello pelo TLS com a âncora");
      stdin.write("sair" + String.fromCharCode(13));
      expect(await done).toBe(7);
    } finally {
      https.close();
    }
  });

  it("start com endereço inválido: sem espelho, mas os padrões extras já valem para a tela local (#22)", async () => {
    const stdin = Object.assign(new PassThrough(), { isTTY: true });
    const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 30 });
    let out = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
    });
    const channel = channelId();
    const env = { ...process.env, WORKFORCES_HOME: home(), WORKFORCES_CLAUDE_BIN: process.execPath };
    const done = main({
      argv: ["claude", ...agentArgs(randomUUID(), channel), FAKE],
      env,
      cwd: process.cwd(),
      io: { stdin, stdout, stderr: new PassThrough() },
      platform: process.platform,
    });
    await waitUntil(() => stripAnsi(out).includes("OLÁ_DO_FALSO"), 15_000, "saída do falso");
    const app = await channelClient(channelPath(channel));
    app.send({ type: "hello", protocol: LOCAL_PROTOCOL_VERSION });
    await waitUntil(() => app.messages().length >= 1, 5000, "info");
    app.send({ type: "start", server: "nao-e-um-endereco", token: "wf_" + "t".repeat(43), label: "loja", secretPatterns: ["segredo-[0-9]+"] });
    await waitUntil(() => app.messages().filter((m) => m.type === "info").length >= 2, 5000, "info depois do start");
    app.send({ type: "watch" });
    stdin.write("segredo-123" + String.fromCharCode(13));
    await waitUntil(() => JSON.stringify(app.messages()).includes("eco:"), 10_000, "eco na tela local");
    const screen = JSON.stringify(app.messages());
    expect(screen).not.toContain("segredo-123");
    stdin.write("sair" + String.fromCharCode(13));
    expect(await done).toBe(7);
  });
});

/** Todos os arquivos de uma pasta, com as subpastas. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]));
}
