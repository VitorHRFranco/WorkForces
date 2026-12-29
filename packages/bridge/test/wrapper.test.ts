import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentFrame, AgentToServer } from "@workforces/protocol";
import { describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { resolveProgram, type ResolvedCommand } from "../src/claude/resolve.js";
import { isTerminalReport, pasteBytes, runDirect, shouldUsePty, startPty, type Connector } from "../src/claude/wrapper.js";
import { BUILTIN_PATTERNS } from "../src/masking/patterns.js";
import { AgentConnection, type AgentLink } from "../src/net/agent-connection.js";
import { stripAnsi } from "./helpers/ansi.js";
import { fakeIO } from "./helpers/fake-io.js";
import { sleep, waitUntil } from "./helpers/wait.js";

const FAKE = fileURLToPath(new URL("./fixtures/fake-claude.mjs", import.meta.url));
const fakeCommand = (...args: string[]): ResolvedCommand => ({ file: process.execPath, args: [FAKE, ...args], viaCmd: false });

function run(command: ResolvedCommand, connect: Connector | null, agentId = randomUUID(), log?: (message: string) => void) {
  const fake = fakeIO();
  const session = startPty({ command, cwd: process.cwd(), env: process.env, io: fake.io, agentId, patterns: BUILTIN_PATTERNS, local: () => false, log });
  if (connect) session.connect(connect, []);
  return { fake, done: session.exit, agentId, session };
}

function realConnector(url: string, logs: string[] = []): Connector {
  return (size, events) => {
    const connection = new AgentConnection({
      url,
      token: "wf_teste",
      hello: { agentId: randomUUID(), label: "teste", ...size },
      log: (message) => logs.push(message),
      handlers: { ...events, onFatal: () => {} },
    });
    connection.start();
    return connection;
  };
}

describe("startPty", () => {
  it("repassa saída, entrada e código de saída, e expõe WORKFORCES_AGENT_ID", async () => {
    const { fake, done, agentId } = run(fakeCommand("um arg", "dois"), null);
    await fake.waitFor("OLÁ_DO_FALSO");
    await fake.waitFor("args=um_arg|dois");
    await fake.waitFor(`agent=${agentId}`);
    fake.type("oi\r");
    await fake.waitFor("eco:oi");
    fake.type("sair\r");
    expect(await done).toBe(7);
    expect(fake.errors()).toBe("");
  });

  it("input do painel chega ao PTY", async () => {
    const { fake, done, session } = run(fakeCommand(), null);
    await fake.waitFor("OLÁ_DO_FALSO");
    session.input("do-painel\r");
    await fake.waitFor("eco:do-painel");
    session.input("sair\r");
    expect(await done).toBe(7);
  });

  it("o mouse do painel chega ao programa que o pediu (#170)", async () => {
    const { fake, done, session } = run(fakeCommand(), null);
    await fake.waitFor("OLÁ_DO_FALSO");
    expect(session.mouse({ kind: "click", col: 4, row: 2 })).toBe(false);
    session.input("mouse\r");
    await fake.waitFor("eco:mouse");
    // Antes de o programa pedir, o clique não vira nada; agora chega inteiro, com o soltar.
    expect(session.mouse({ kind: "click", col: 4, row: 2 })).toBe(true);
    await fake.waitFor(`rato:${Buffer.from("\x1b[<0;5;3M\x1b[<0;5;3m").toString("hex")}`);
    session.stop();
    await done;
  });

  it("sem mouse no programa, a roda mostra o histórico, e digitar no terminal volta ao fim (#170)", async () => {
    const sent: AgentToServer[] = [];
    const link: AgentLink = { send: (message) => sent.push(message) > 0, ready: () => true, updateSize: () => {}, close: () => {} };
    const connect: Connector = (_size, events) => {
      setTimeout(() => {
        events.onOpen();
        events.onViewers(1);
      }, 0);
      return link;
    };
    const { fake, done, session } = run(fakeCommand(), connect);
    const last = () => sent.filter((m): m is AgentFrame => m.type === "frame").at(-1);
    await fake.waitFor("OLÁ_DO_FALSO");
    fake.type("historico\r");
    // Na tela espelhada, e não só no terminal: a roda anda no que ela já leu.
    const mirrored = () => sent.filter((m): m is AgentFrame => m.type === "frame").some((frame) => frame.lines.some(([, text]) => text.includes("eco:historico")));
    await waitUntil(mirrored, 15_000, "histórico na tela espelhada");
    session.mouse({ kind: "wheel", lines: -20, col: 0, row: 0 });
    // Um resto da saída que chegue depois só afasta mais o fim.
    await waitUntil(() => (last()!.back ?? 0) >= 20, 5_000, "tela rolada");
    // O que o terminal responde sozinho (a janela ganhou o foco) não é digitação.
    fake.type("\x1b[I");
    await sleep(300);
    expect(last()!.back).toBeGreaterThanOrEqual(20);
    fake.type("a");
    await waitUntil(() => last()!.back === undefined, 5_000, "de volta ao fim");
    session.stop();
    await done;
  });

  it("espelha a tela mascarada quando há visitante", async () => {
    const sent: AgentToServer[] = [];
    const link: AgentLink = {
      send: (message) => {
        sent.push(message);
        return true;
      },
      ready: () => true,
      updateSize: () => {},
      close: () => {},
    };
    const connect: Connector = (_size, events) => {
      setTimeout(() => {
        events.onOpen();
        events.onViewers(1);
      }, 0);
      return link;
    };
    const { fake, done } = run(fakeCommand(), connect);
    const screenText = () =>
      sent
        .filter((m): m is AgentFrame => m.type === "frame")
        .flatMap((frame) => frame.lines.map(([, text]) => stripAnsi(text)))
        .join("\n");
    await waitUntil(() => screenText().includes("OLÁ_DO_FALSO"), 15_000, "quadro com o texto");
    expect(screenText()).toContain("token=" + "•".repeat(40));
    expect(screenText()).not.toContain("ghp_");
    fake.type("sair\r");
    expect(await done).toBe(7);
  });

  it("nada que vem da rede chega ao PTY", async () => {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(wss, "listening");
    wss.on("connection", (socket) => {
      socket.send("sair\r");
      socket.send(JSON.stringify({ type: "input", data: "sair\r" }));
      socket.send(JSON.stringify({ type: "viewers", n: 1 }));
    });
    const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/ws/bridge`;
    const logs: string[] = [];
    const { fake, done } = run(fakeCommand(), realConnector(url, logs));
    await fake.waitFor("OLÁ_DO_FALSO");
    await waitUntil(() => logs.filter((line) => line.includes("invalid")).length >= 2, 15_000, "mensagens recebidas do servidor");
    const early = await Promise.race([done.then(() => "saiu"), sleep(1500).then(() => "vivo")]);
    expect(early).toBe("vivo");
    fake.type("sair\r");
    expect(await done).toBe(7);
    wss.close();
  });

  it("servidor fora do ar não atrapalha o Claude nem escreve no terminal", async () => {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await once(wss, "listening");
    const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/ws/bridge`;
    wss.close();
    const { fake, done } = run(fakeCommand(), realConnector(url));
    await fake.waitFor("OLÁ_DO_FALSO");
    fake.type("sair\r");
    expect(await done).toBe(7);
    expect(fake.errors()).toBe("");
    expect(fake.output()).not.toContain("workforces:");
  });

  it("redimensionar logo depois que o Claude sai não derruba o invólucro", async () => {
    const { fake, done } = run(fakeCommand(), null);
    await fake.waitFor("OLÁ_DO_FALSO");
    fake.type("sair\r");
    let finished = false;
    void done.then(() => {
      finished = true;
    });
    const timer = setInterval(() => {
      if (finished) clearInterval(timer);
      else fake.io.stdout.emit("resize");
    }, 50);
    try {
      expect(await done).toBe(7);
    } finally {
      clearInterval(timer);
    }
  });

  it("falha ao criar a conexão não deixa o Claude órfão", async () => {
    const logs: string[] = [];
    const connect: Connector = () => {
      throw new Error("token ruim");
    };
    const { fake, done } = run(fakeCommand(), connect, randomUUID(), (message) => logs.push(message));
    await fake.waitFor("OLÁ_DO_FALSO");
    fake.type("sair\r");
    expect(await done).toBe(7);
    expect(logs.some((line) => line.includes("couldn't connect to the office: token ruim"))).toBe(true);
  });

  it("fechar a janela do terminal (SIGHUP) avisa o escritório e encerra o Claude", async () => {
    const closes: string[] = [];
    const link: AgentLink = { send: () => true, ready: () => true, updateSize: () => {}, close: () => closes.push("close") };
    const { fake, done } = run(fakeCommand(), () => link);
    await fake.waitFor("OLÁ_DO_FALSO");
    process.emit("SIGHUP", "SIGHUP");
    expect(closes.length).toBeGreaterThan(0);
    await done;
    expect(process.listenerCount("SIGHUP")).toBe(0);
  });

  it.runIf(process.platform === "win32")("roda um claude.cmd numa pasta com espaços", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wf cmd "));
    writeFileSync(join(dir, "claude.cmd"), `@"${process.execPath}" "${FAKE}" %*\r\n`);
    const resolved = resolveProgram("claude", ["um arg", "dois"], { env: { PATH: dir, PATHEXT: ".EXE;.CMD" }, platform: "win32" });
    expect(resolved?.viaCmd).toBe(true);
    const { fake, done } = run(resolved!, null);
    await fake.waitFor("args=um_arg|dois");
    fake.type("sair\r");
    expect(await done).toBe(7);
  });
});

describe("runDirect e shouldUsePty", () => {
  it("roda sem PTY e repassa o código de saída", async () => {
    expect(await runDirect(fakeCommand("--once"), process.cwd(), process.env)).toBe(5);
  });

  it("só usa PTY quando stdin e stdout são terminal", () => {
    expect(shouldUsePty({ stdin: { isTTY: true }, stdout: { isTTY: true } })).toBe(true);
    expect(shouldUsePty({ stdin: { isTTY: true }, stdout: {} })).toBe(false);
    expect(shouldUsePty({ stdin: {}, stdout: { isTTY: true } })).toBe(false);
  });
});

describe("colagem do painel (#19)", () => {
  const ESC = String.fromCharCode(27);
  it("com o bracketed paste ligado, a colagem inteira vai entre as marcas, com as quebras como Enter", () => {
    expect(pasteBytes("um\ndois\r\ntrês", "whole", true)).toBe(`${ESC}[200~um\rdois\rtrês${ESC}[201~`);
  });

  it("em pedaços, a marca abre no primeiro e fecha no último", () => {
    expect(pasteBytes("a\n", "start", true)).toBe(`${ESC}[200~a\r`);
    expect(pasteBytes("b", "middle", true)).toBe("b");
    expect(pasteBytes("c", "end", true)).toBe(`c${ESC}[201~`);
  });

  it("sem o modo ligado, vai só o texto, como digitação", () => {
    expect(pasteBytes("um\ndois", "whole", false)).toBe("um\rdois");
  });
});

describe("isTerminalReport: o que o terminal responde sozinho não é digitação (#9)", () => {
  it("foco, tipo do terminal, cursor, modos e cores não contam; teclas, setas e colagens contam", () => {
    for (const report of ["\x1b[I", "\x1b[?61;4c", "\x1b[12;40R", "\x1b[?2026;2$y", "\x1b]11;rgb:0c0c/0c0c/0c0c\x1b\\", "\x1b]10;rgb:ffff/ffff/ffff\x07\x1b[?61c"]) expect(isTerminalReport(report), JSON.stringify(report)).toBe(true);
    for (const typed of ["a", "\r", "\x1b", "\x1b[A", "\x1b[3~", "\x1b[200~oi\x1b[201~", "\x1b[?61cx"]) expect(isTerminalReport(typed), JSON.stringify(typed)).toBe(false);
  });
});
