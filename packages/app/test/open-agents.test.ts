import { spawn } from "node:child_process";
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
  it.skipIf(process.platform !== "win32")(
    "conta só os node.exe com este cli.js e o comando claude, com acento no caminho",
    async () => {
      const cli = "C:\\Pasta Ação\\cli.js";
      const child = spawn(process.execPath, ["-e", "setTimeout(()=>{}, 30000)", cli, "claude"], { stdio: "ignore", windowsHide: true });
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

describe("contagem de agentes abertos no Linux, pelo /proc (#16)", () => {
  const gone = () => Promise.reject(Object.assign(new Error("sumiu"), { code: "ENOENT" }));
  const procs: Record<string, { comm: string; cmdline: string[] | null }> = {
    "10": { comm: "node", cmdline: ["/r/node/node", "/r/bridge/cli.js", "claude", "--agent-id", "a", "--channel", "c"] },
    "11": { comm: "sh", cmdline: ["/bin/sh", "-c", "script", "workforces-agent", "/tmp", "/r/node/node", "/r/bridge/cli.js", "claude"] },
    "12": { comm: "xterm", cmdline: ["xterm", "-T", "t", "-e", "/bin/sh", "-c", "script", "/r/bridge/cli.js", "claude"] },
    "13": { comm: "node", cmdline: ["/r/node/node", "/r/server/cli.js"] },
    "14": { comm: "node", cmdline: null },
    "15": { comm: "node", cmdline: ["/outro/node", "/outro/bridge/cli.js", "claude"] },
  };
  const proc: ProcReader = {
    pids: async () => Object.keys(procs),
    comm: async (pid) => `${procs[pid]!.comm}\n`,
    cmdline: async (pid) => procs[pid]!.cmdline ?? gone(),
  };

  it("conta só o node com o cli.js deste app e o claude; o sh e o terminal ficam de fora", async () => {
    expect(await countOpenAgentsLinux("/r", proc)).toBe(1);
  });

  it("não conseguir listar o /proc rejeita", async () => {
    const denied: ProcReader = { ...proc, pids: () => Promise.reject(Object.assign(new Error("negado"), { code: "EACCES" })) };
    await expect(countOpenAgentsLinux("/r", denied)).rejects.toThrow(/negado/);
  });

  it("um processo que não dá para ler (EACCES, EPERM) é pulado, sem recusar a contagem inteira", async () => {
    for (const code of ["EACCES", "EPERM"]) {
      const locked: ProcReader = { ...proc, cmdline: async (pid) => (pid === "13" ? Promise.reject(Object.assign(new Error(code), { code })) : (procs[pid]!.cmdline ?? gone())) };
      expect(await countOpenAgentsLinux("/r", locked)).toBe(1);
    }
  });

  it("outro erro ao ler um processo rejeita", async () => {
    const broken: ProcReader = { ...proc, comm: () => Promise.reject(Object.assign(new Error("EIO"), { code: "EIO" })) };
    await expect(countOpenAgentsLinux("/r", broken)).rejects.toThrow(/EIO/);
  });
});
