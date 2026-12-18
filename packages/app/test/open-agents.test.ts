import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COUNT_SCRIPT, countOpenAgents, countOpenAgentsLinux, runPowerShell, type PowerShellRunner, type ProcReader } from "../src/agents/open-agents.js";

const fake = (result: { code: number | null; stdout: string; stderr?: string }): PowerShellRunner => async () => ({ stderr: "", ...result });

describe("contagem de agentes abertos: falha fechada", () => {
  it("aceita só um número com código 0", async () => {
    expect(await countOpenAgents("C:\\cli.js", 1000, fake({ code: 0, stdout: "3" }))).toBe(3);
    expect(await countOpenAgents("C:\\cli.js", 1000, fake({ code: 0, stdout: "0\r\n" }))).toBe(0);
  });

  it("saída vazia, não numérica ou com código diferente de 0 rejeita", async () => {
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: 0, stdout: "" }))).rejects.toThrow();
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: 0, stdout: "dois" }))).rejects.toThrow();
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: 0, stdout: "1 2" }))).rejects.toThrow();
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: 1, stdout: "", stderr: "falhou" }))).rejects.toThrow(/falhou/);
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: 1, stdout: "0" }))).rejects.toThrow();
    await expect(countOpenAgents("C:\\cli.js", 1000, fake({ code: null, stdout: "0" }))).rejects.toThrow();
  });

  it("erro ou prazo estourado do processo rejeita", async () => {
    await expect(countOpenAgents("C:\\cli.js", 1000, async () => Promise.reject(new Error("passou do prazo")))).rejects.toThrow(/prazo/);
  });

  it.skipIf(process.platform !== "win32")("o script sai com 1 no catch, de verdade no PowerShell (#22)", async () => {
    // Só o que está dentro do try muda: um valor nulo onde ele chama um método faz o try falhar e o catch rodar.
    const failing = COUNT_SCRIPT.replace("$env:WF_CLI", "$null");
    expect(failing).not.toBe(COUNT_SCRIPT);
    const result = await runPowerShell(failing, "C:\\x\\cli.js", 20_000);
    expect(result.code).toBe(1);
    expect(result.stderr.trim()).not.toBe("");
  }, 30_000);
});

describe("contagem de agentes abertos", () => {
  it.skipIf(process.platform !== "win32").each(["claude", "codex", "gemini"])(
    "conta só os node.exe com este cli.js e o comando %s, com acento no caminho",
    async (ai) => {
      const cli = "C:\\Pasta Ação\\cli.js";
      const child = spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)", cli, ai], { stdio: "ignore", windowsHide: true });
      try {
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(await countOpenAgents(cli, 50_000)).toBeGreaterThanOrEqual(1);
        expect(await countOpenAgents("C:\\Outra Pasta\\cli.js", 50_000)).toBe(0);
      } finally {
        child.kill();
      }
    },
    60_000,
  );
});

describe("a pergunta \"esta IA está instalada?\" (#56)", () => {
  it.skipIf(process.platform !== "win32")("não conta como agente aberto no Windows", async () => {
    const cli = "C:\\Pasta which\\cli.js";
    const open = (...args: string[]) => spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)", cli, ...args], { stdio: "ignore", windowsHide: true });
    const children = [open("which", "claude"), open("which", "codex"), open("claude", "--agent-id", "a")];
    try {
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(await countOpenAgents(cli, 50_000)).toBe(1);
    } finally {
      for (const child of children) child.kill();
    }
  }, 60_000);
});

describe("contagem de agentes abertos no Linux, pelo /proc (#16)", () => {
  const gone = () => Promise.reject(Object.assign(new Error("sumiu"), { code: "ENOENT" }));
  // O `exe` é o link /proc/<pid>/exe. O `comm` não serve: o Node 24 chama a thread principal de "MainThread" (#16).
  const procs: Record<string, { exe: string; cmdline: string[] | null }> = {
    "10": { exe: "/r/node-24/node", cmdline: ["/r/node-24/node", "/r/bridge/cli.js", "codex", "--agent-id", "a", "--channel", "c"] },
    "11": { exe: "/usr/bin/dash", cmdline: ["/bin/sh", "-c", "script", "workforces-agent", "/tmp", "/r/node-24/node", "/r/bridge/cli.js", "claude"] },
    "12": { exe: "/usr/bin/xterm", cmdline: ["xterm", "-T", "t", "-e", "/bin/sh", "-c", "script", "/r/bridge/cli.js", "claude"] },
    "13": { exe: "/r/node-24/node", cmdline: ["/r/node-24/node", "/r/server/cli.js"] },
    "14": { exe: "/r/node-24/node", cmdline: null },
    "15": { exe: "/outro/node", cmdline: ["/outro/node", "/outro/bridge/cli.js", "claude"] },
    // O runtime foi atualizado com o agente aberto: a pasta do Node antigo foi apagada, e o link ganha " (deleted)".
    "16": { exe: "/r/node-22/node (deleted)", cmdline: ["/r/node-22/node", "/r/bridge/cli.js", "claude"] },
    // A pergunta "esta IA está instalada?" que o menu faz para as três ao abrir: não é um agente (#56).
    "17": { exe: "/r/node-24/node", cmdline: ["/r/node-24/node", "/r/bridge/cli.js", "which", "claude"] },
  };
  const proc: ProcReader = {
    pids: async () => Object.keys(procs),
    exe: async (pid) => procs[pid]!.exe,
    cmdline: async (pid) => procs[pid]!.cmdline ?? gone(),
  };

  it("conta só o node com o cli.js deste app e uma das IAs, mesmo com o Node antigo apagado; o sh e o terminal ficam de fora", async () => {
    expect(await countOpenAgentsLinux("/r", proc)).toBe(2);
  });

  // A contagem pelo /proc de verdade, com o Node que roda o teste (o mesmo caso do app: um node com o cli.js e o claude).
  it.skipIf(process.platform !== "linux")("conta um node de verdade pelo /proc", async () => {
    const root = mkdtempSync(join(tmpdir(), "wf-contagem-"));
    const cli = join(root, "bridge", "cli.js");
    const agent = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", cli, "claude"], { stdio: "ignore" });
    try {
      await new Promise((resolve) => agent.once("spawn", resolve));
      await expect.poll(() => countOpenAgentsLinux(root)).toBe(1);
    } finally {
      agent.kill();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("não conseguir listar o /proc rejeita", async () => {
    const denied: ProcReader = { ...proc, pids: () => Promise.reject(Object.assign(new Error("negado"), { code: "EACCES" })) };
    await expect(countOpenAgentsLinux("/r", denied)).rejects.toThrow(/negado/);
  });

  it("um processo que não dá para ler (EACCES, EPERM) é pulado, sem recusar a contagem inteira", async () => {
    for (const code of ["EACCES", "EPERM"]) {
      const locked: ProcReader = { ...proc, cmdline: async (pid) => (pid === "13" ? Promise.reject(Object.assign(new Error(code), { code })) : (procs[pid]!.cmdline ?? gone())) };
      expect(await countOpenAgentsLinux("/r", locked)).toBe(2);
    }
  });

  it("outro erro ao ler um processo rejeita", async () => {
    const broken: ProcReader = { ...proc, exe: () => Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" })) };
    await expect(countOpenAgentsLinux("/r", broken)).rejects.toThrow(/EIO/);
  });
});
