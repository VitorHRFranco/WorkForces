import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hookSettings, hookSocketPath, startHookListener } from "../src/claude/hooks.js";
import { findGitBash, parseClaudeQuota, runStatusLineCommand, statusLineFor, userStatusLine } from "../src/quota/claude.js";
import { parseCodexQuota, parseGeminiQuota, readQuota } from "../src/quota/read.js";
import { waitUntil } from "./helpers/wait.js";

const NOW = 1_797_703_058_089;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-cota-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

// As respostas de verdade de cada programa (19/12/2026), sem os dados da conta.
const CLAUDE = { session_id: "segredo", cwd: "/pasta", rate_limits: { five_hour: { used_percentage: 45, resets_at: 1797711000 }, seven_day: { used_percentage: 53, resets_at: 1797822000 } } };
const CODEX = { rateLimits: { limitId: "codex", primary: { usedPercent: 1, windowDurationMins: 43200, resetsAt: 1800062435 }, secondary: null, planType: "free" }, accountId: "conta" };
const AGY = {
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.977459728717804, reset_time: "2026-12-23T23:24:53Z" },
            { id: "gemini-5h", window: "5h", remaining_fraction: 0.9983788132667542, reset_time: "2026-12-19T22:14:37Z" },
          ],
        },
        { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 0.5, reset_time: "2026-12-26T01:30:30Z" }, { id: "3p-5h", window: "5h", remaining_fraction: 1 }] },
      ],
    },
  },
};

describe("a cota de cada IA, em \"quanto resta\" (#92)", () => {
  it("Claude Code: o usado vira o que resta, e a hora vira milissegundos", () => {
    expect(parseClaudeQuota(JSON.stringify(CLAUDE), NOW)).toEqual({
      readAt: NOW,
      groups: [{ name: null, windows: [{ minutes: 300, left: 55, resetsAt: 1797711000_000 }, { minutes: 10_080, left: 47, resetsAt: 1797822000_000 }] }],
    });
  });

  it("Claude Code: só uma janela vale; sem rate_limits (chave de API, sessão sem resposta) não há cota", () => {
    expect(parseClaudeQuota(JSON.stringify({ rate_limits: { seven_day: { used_percentage: 120 } } }), NOW)!.groups[0]!.windows).toEqual([{ minutes: 10_080, left: 0, resetsAt: null }]);
    for (const text of ["", "lixo", "null", "{}", '{"rate_limits":null}']) expect(parseClaudeQuota(text, NOW), text).toBeNull();
  });

  it("Codex: a duração é a que a conta informa (30 dias no plano grátis)", () => {
    expect(parseCodexQuota(CODEX, NOW)!.groups).toEqual([{ name: null, windows: [{ minutes: 43_200, left: 99, resetsAt: 1800062435_000 }] }]);
    for (const value of [null, {}, { rateLimits: { primary: null, secondary: null } }]) expect(parseCodexQuota(value, NOW)).toBeNull();
  });

  it("Antigravity: dois grupos, a janela curta primeiro, e a renovação pode faltar", () => {
    const groups = parseGeminiQuota(AGY, NOW)!.groups;
    expect(groups.map((group) => group.name)).toEqual(["gemini", "third-party"]);
    expect(groups[0]!.windows.map((w) => [w.minutes, Math.round(w.left)])).toEqual([[300, 100], [10_080, 98]]);
    expect(groups[1]!.windows[0]).toEqual({ minutes: 300, left: 100, resetsAt: null });
    for (const value of [null, {}, { command: { data: { groups: [{ buckets: [{ id: "outro", window: "monthly", remaining_fraction: 1 }] }] } } }]) expect(parseGeminiQuota(value, NOW)).toBeNull();
  });
});

describe("a linha de status do Claude (#92)", () => {
  const settings = (folder: string, name: string, value: unknown) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, name), typeof value === "string" ? value : JSON.stringify(value));
  };
  const line = (command: string) => ({ statusLine: { type: "command", command } });

  it("manda à ponte só as janelas da cota, nada mais da sessão", async () => {
    const got: string[] = [];
    const events: string[] = [];
    const listener = await startHookListener(hookSocketPath(), (kind) => events.push(kind), (json) => got.push(json));
    try {
      const env = { WORKFORCES_HOOK: listener.path };
      await runStatusLineCommand(Readable.from([JSON.stringify({ ...CLAUDE, rate_limits: null })]), env);
      await runStatusLineCommand(Readable.from([JSON.stringify(CLAUDE)]), env);
      await waitUntil(() => got.length === 1);
      expect(got[0]).not.toContain("segredo");
      expect(got[0]).not.toContain("pasta");
      expect(parseClaudeQuota(got[0]!, NOW)).toEqual(parseClaudeQuota(JSON.stringify(CLAUDE), NOW));
      expect(events).toEqual([]);
    } finally {
      listener.close();
    }
  });

  it("acha a linha da pessoa na ordem do Claude Code, e não arrisca com um arquivo que não dá para ler", () => {
    const config = join(dir, "config");
    const project = join(dir, "projeto");
    const env = { CLAUDE_CONFIG_DIR: config };
    expect(userStatusLine(project, env)).toBeNull();
    settings(config, "settings.json", line("usuario"));
    const command = () => (userStatusLine(project, env) as { command: string }).command;
    expect(command()).toBe("usuario");
    settings(join(project, ".claude"), "settings.json", line("projeto"));
    expect(command()).toBe("projeto");
    // Sem conseguir ler, não dá para saber se ela tem uma: a nossa não entra.
    settings(join(project, ".claude"), "settings.local.json", "{ quebrado");
    expect(userStatusLine(project, env)).toBe("unknown");
    expect(statusLineFor("nosso", "unknown", "/bin/sh")).toBeNull();
    settings(join(project, ".claude"), "settings.local.json", line("local"));
    expect(command()).toBe("local");
    // Com BOM, como o PowerShell 5 salva.
    settings(join(project, ".claude"), "settings.local.json", `\uFEFF${JSON.stringify(line("bom"))}`);
    expect(command()).toBe("bom");
  });

  it("no Windows vale o USERPROFILE, mesmo com HOME definido; fora dele, o HOME", () => {
    settings(join(dir, "perfil", ".claude"), "settings.json", line("perfil"));
    settings(join(dir, "casa", ".claude"), "settings.json", line("casa"));
    const env = { USERPROFILE: join(dir, "perfil"), HOME: join(dir, "casa") };
    expect(userStatusLine(dir, env, "win32")).toMatchObject({ command: "perfil" });
    expect(userStatusLine(dir, env, "linux")).toMatchObject({ command: "casa" });
  });

  it("sem linha da pessoa entra só a nossa; com uma, as opções dela ficam; sem sh, a dela não é tocada", () => {
    expect(statusLineFor("nosso", null, "/bin/sh")).toEqual({ type: "command", command: "nosso" });
    expect(statusLineFor("'C:/d'\\''agua/node.exe' statusline", null, null)!.command).toBe("& 'C:/d''agua/node.exe' statusline");
    expect(statusLineFor("nosso", { type: "command", command: "dela", padding: 2 }, "/bin/sh", "linux")).toMatchObject({ type: "command", padding: 2 });
    expect(statusLineFor("nosso", { type: "command", command: "dela" }, null)).toBeNull();
    expect(JSON.parse(hookSettings("node", "cli", "linux", null)).statusLine).toBeUndefined();
    expect(JSON.parse(hookSettings("node", "cli", "linux", { type: "command", command: "x" })).statusLine.command).toBe("x");
  });

  it.skipIf(process.platform === "win32")("a linha da pessoa recebe a mesma entrada e aparece igual, mesmo com a nossa parte falando ou falhando", () => {
    const input = JSON.stringify({ texto: "a'b\"c$d`e\\n %s ção" });
    for (const ours of ["cat", "comando-que-nao-existe", "sleep 5"]) {
      const { command } = statusLineFor(ours, { type: "command", command: "cat; printf 'fim' # comentário" }, "/bin/sh")!;
      const started = Date.now();
      expect(execFileSync("/bin/sh", ["-c", command], { input, encoding: "utf8" })).toBe(`${input}\nfim`);
      expect(Date.now() - started, ours).toBeLessThan(2_000);
    }
  });

  it.skipIf(process.platform === "win32")("o sinal de cancelar chega ao comando da pessoa como chegaria sem nós", async () => {
    const done = join(dir, "terminou");
    const { command } = statusLineFor("cat", { type: "command", command: `exec ${process.execPath} -e 'setTimeout(() => require("fs").writeFileSync("${done}", ""), 1000)'` }, "/bin/sh")!;
    const child = spawn("/bin/sh", ["-c", command]);
    child.stdin.end("{}");
    setTimeout(() => child.kill("SIGTERM"), 400);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(existsSync(done)).toBe(false);
  });

  it.runIf(process.platform === "win32" && findGitBash(process.env) !== null)("no Git Bash: a linha da pessoa aparece igual, e cancelar encerra o comando dela", async () => {
    const bash = findGitBash(process.env)!;
    const ours = `'${process.execPath.replaceAll("\\", "/")}' '${join(import.meta.dirname, "..", "dist", "cli.js").replaceAll("\\", "/")}' statusline`;
    const line = (command: string) => statusLineFor(ours, { type: "command", command }, bash, "win32")!.command;
    const input = JSON.stringify({ texto: "a'b\"c$d`e ção", pasta: "/c/x" });
    expect(execFileSync(bash, ["-c", line("cat; printf '/c/fim' # comentário")], { input, encoding: "utf8" })).toBe(`${input}/c/fim`);

    const log = join(dir, "log").replaceAll("\\", "/");
    writeFileSync(join(dir, "lento.sh"), `echo inicio >> '${log}'\nsleep 2\necho fim >> '${log}'\n`);
    const child = spawn(bash, ["-c", line(`bash '${join(dir, "lento.sh").replaceAll("\\", "/")}'`)], { windowsHide: true });
    child.stdin.end("{}");
    await waitUntil(() => existsSync(log));
    // Sai com erro quando um processo da árvore termina antes da vez dele; o que vale é o comando ter parado.
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(readFileSync(log, "utf8").trim()).toBe("inicio");
  }, 15_000);

  it("Git Bash: pela variável do Claude, pelo git do PATH ou na pasta padrão", () => {
    const only = (...files: string[]) => (path: string) => files.includes(path);
    expect(findGitBash({ Path: "C:\\x;D:\\Git\\cmd" }, only("D:\\Git\\cmd\\git.exe", "D:\\Git\\bin\\bash.exe"))).toBe("D:\\Git\\bin\\bash.exe");
    expect(findGitBash({}, only("C:\\Program Files\\Git\\bin\\bash.exe"))).toBe("C:\\Program Files\\Git\\bin\\bash.exe");
    expect(findGitBash({ CLAUDE_CODE_GIT_BASH_PATH: "E:\\bash.exe" }, only("E:\\bash.exe"))).toBe("E:\\bash.exe");
    expect(findGitBash({ Path: "C:\\x" }, only())).toBeNull();
  });
});

describe("ler a cota pelo programa (#92)", () => {
  /** Um programa de mentira no lugar da IA: um script do Node, chamado por um .cmd no Windows, como o do npm. */
  const fake = (code: string): string => {
    const script = join(dir, "ia.mjs");
    writeFileSync(script, code);
    const file = join(dir, process.platform === "win32" ? "ia.cmd" : "ia");
    writeFileSync(file, process.platform === "win32" ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const read = (ai: "codex" | "gemini", code: string, timeoutMs = 10_000) => {
    const file = fake(code);
    return readQuota(ai, { env: { ...process.env, WORKFORCES_CODEX_BIN: file, WORKFORCES_GEMINI_BIN: file }, cwd: dir, platform: process.platform, timeoutMs });
  };
  const server = (answer: string) => `
    import { createInterface } from "node:readline";
    if (process.argv[2] !== "app-server") process.exit(1);
    createInterface({ input: process.stdin }).on("line", (line) => {
      const message = JSON.parse(line);
      if (message.method === "initialize") console.log(JSON.stringify({ id: message.id, result: {} }));
      if (message.method === "account/rateLimits/read") { console.log('{"method":"aviso"}'); console.log(JSON.stringify({ id: message.id, ${answer} })); }
    });
    setInterval(() => {}, 1000);`;

  it("Codex: a conversa com o app-server dá a cota, e o programa não fica rodando", async () => {
    expect((await read("codex", server(`result: ${JSON.stringify(CODEX)}`)))!.groups[0]!.windows[0]!.left).toBe(99);
  });

  it("Codex sem conta: o erro dele vira \"sem cota\"", async () => {
    expect(await read("codex", server('error: { message: "not logged in" }'))).toBeNull();
  });

  it("Antigravity: a saída do `usage --json`", async () => {
    const quota = await read("gemini", `if (process.argv.slice(2).join(" ") === "usage --json") console.log(${JSON.stringify(JSON.stringify(AGY))});`);
    expect(quota!.groups).toHaveLength(2);
  });

  it("o agente fechou no meio da leitura: o programa é encerrado na hora", async () => {
    const file = fake("setInterval(() => {}, 1000);");
    const over = new AbortController();
    const started = Date.now();
    const reading = readQuota("gemini", { env: { ...process.env, WORKFORCES_GEMINI_BIN: file }, cwd: dir, platform: process.platform, signal: over.signal });
    setTimeout(() => over.abort(), 300);
    expect(await reading).toBeNull();
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("saída vazia, lixo, programa que trava ou que não existe: sem cota, dentro do prazo", async () => {
    const started = Date.now();
    expect(await read("gemini", "")).toBeNull();
    expect(await read("gemini", 'console.log("Error: not signed in"); process.exit(1);')).toBeNull();
    for (const ai of ["codex", "gemini"] as const) {
      expect(await read(ai, "setInterval(() => {}, 1000);", 700), ai).toBeNull();
      expect(await readQuota(ai, { env: { WORKFORCES_CODEX_BIN: join(dir, "nada.exe"), WORKFORCES_GEMINI_BIN: join(dir, "nada.exe") }, cwd: dir, platform: process.platform }), ai).toBeNull();
    }
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});
