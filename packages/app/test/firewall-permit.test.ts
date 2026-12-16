import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ensureFirewall, firewallState, grantScript, runPowerShell, shouldAskFirewall, type RunPowerShell, type RunResult } from "../src/runtime/firewall-permit.js";

const NODE = "C:\\Users\\x\\AppData\\Local\\WorkForces\\runtime\\node-24.1.0\\node.exe";

/** Responde na ordem e guarda o que foi pedido. */
function fakeRun(...answers: RunResult[]): { run: RunPowerShell; calls: { script: string; env: Record<string, string> }[] } {
  const calls: { script: string; env: Record<string, string> }[] = [];
  return { calls, run: async (script, env) => (calls.push({ script, env }), answers.shift() ?? { code: null, stdout: "" }) };
}

describe("shouldAskFirewall (#50)", () => {
  it("só no Windows, no app instalado e sem WF_NO_FIREWALL_PROMPT", () => {
    const base = { platform: "win32" as NodeJS.Platform, packaged: true, env: {} };
    expect(shouldAskFirewall(base)).toBe(true);
    expect(shouldAskFirewall({ ...base, platform: "linux" })).toBe(false);
    expect(shouldAskFirewall({ ...base, packaged: false })).toBe(false);
    expect(shouldAskFirewall({ ...base, env: { WF_NO_FIREWALL_PROMPT: "1" } })).toBe(false);
  });
});

describe("ensureFirewall (#50)", () => {
  it("já liberado: não pede", async () => {
    const { run, calls } = fakeRun({ code: 0, stdout: "allowed\r\n" });
    expect(await ensureFirewall(NODE, undefined, run)).toBe("already");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.env.WF_FIREWALL_EXE).toBe(NODE);
  });

  it("não liberado: pede, e a resposta diz se liberou", async () => {
    const yes = fakeRun({ code: 0, stdout: "needed\r\n" }, { code: 0, stdout: "" }, { code: 0, stdout: "allowed" });
    let asked = 0;
    expect(await ensureFirewall(NODE, () => asked++, yes.run)).toBe("granted");
    expect(asked).toBe(1);
    expect(yes.calls[1]!.env.WF_FIREWALL_ARGS).toContain(NODE);
  });

  it("negado: diz que negou e, na vez seguinte, pede de novo", async () => {
    const { run, calls } = fakeRun({ code: 0, stdout: "needed" }, { code: 3, stdout: "" }, { code: 0, stdout: "needed" }, { code: 0, stdout: "" }, { code: 0, stdout: "allowed" });
    expect(await ensureFirewall(NODE, undefined, run)).toBe("denied");
    expect(await ensureFirewall(NODE, undefined, run)).toBe("granted");
    expect(calls).toHaveLength(5);
  });

  it("aceito mas sem efeito (política da empresa, erro no script): não diz que liberou nem que negaram", async () => {
    const { run } = fakeRun({ code: 0, stdout: "needed" }, { code: 1, stdout: "" }, { code: 0, stdout: "needed" });
    expect(await ensureFirewall(NODE, undefined, run)).toBe("failed");
  });

  it("sem conseguir ler as regras, não pede", async () => {
    const { run, calls } = fakeRun({ code: null, stdout: "" });
    expect(await ensureFirewall(NODE, undefined, run)).toBe("unknown");
    expect(calls).toHaveLength(1);
  });
});

describe("grantScript (#50)", () => {
  it("apóstrofo no caminho não sai do texto, e não há aspas duplas (o script vai entre elas)", () => {
    const script = grantScript("C:/Users/d'avila; x/node.exe");
    expect(script).toContain("$exe = 'C:\\Users\\d''avila; x\\node.exe'");
    expect(script).not.toContain('"');
  });

  it("aspas tipográficas também são dobradas: o PowerShell as aceita no lugar das simples", () => {
    expect(grantScript("C:\\Users\\d\u2019avila\\a\\node.exe")).toContain("$exe = 'C:\\Users\\d\u2019\u2019avila\\a\\node.exe'");
  });
});

describe.runIf(process.platform === "win32")("no Firewall do Windows de verdade (#50)", () => {
  it("lê as regras sem administrador: um programa sem regra nunca dá erro de leitura", async () => {
    expect(await firewallState(`C:\\wf-teste\\${randomUUID()}\\node.exe`)).not.toBe("unknown");
  }, 30_000);

  // Muda o firewall: só nas máquinas descartáveis do GitHub, que já rodam como administrador.
  it.runIf(process.env.GITHUB_ACTIONS === "true")("tira o bloqueio do programa, libera e não toca no de outro caminho", async () => {
    const root = `C:\\wf-teste d\u2019avila's\\${randomUUID()}`;
    const exe = `${root}\\node-2\\node.exe`;
    const old = `${root}\\node-1\\node.exe`;
    const other = `C:\\wf-teste\\${randomUUID()}\\node.exe`;
    const ps = (script: string): Promise<RunResult> => runPowerShell(`$ErrorActionPreference = 'Stop'; ${script}`, { EXE: exe, OLD: old, OTHER: other }, 60_000);
    const rules = async (): Promise<string[]> =>
      (await ps("$f = Get-NetFirewallApplicationFilter; foreach ($p in $env:EXE, $env:OLD, $env:OTHER) { $r = @($f | Where-Object { $_.Program -eq $p } | Get-NetFirewallRule); Write-Output ($r.Count.ToString() + ' ' + ($r | ForEach-Object { $_.Action })) }")).stdout.trim().split(/\r?\n/).map((line) => line.trim());

    // Sem regra nenhuma, com o caminho inteiro (-Verb RunAs): nessas máquinas o pedido de administrador não aparece.
    expect((await ps("Set-NetFirewallProfile -All -Enabled True")).code).toBe(0);
    expect(await firewallState(old)).toBe("needed");
    expect(await ensureFirewall(old)).toBe("granted");
    expect(await ensureFirewall(old)).toBe("already");

    // Com bloqueio: sai o deste programa e a regra da versão antiga; o bloqueio do outro programa fica.
    expect((await ps("foreach ($p in $env:EXE, $env:OTHER) { New-NetFirewallRule -DisplayName 'Node.js JavaScript Runtime' -Direction Inbound -Action Block -Protocol TCP -Program $p | Out-Null }")).code).toBe(0);
    expect(await firewallState(exe)).toBe("needed");
    expect(await ensureFirewall(exe)).toBe("granted");
    expect(await rules()).toEqual(["1 Allow", "0", "1 Block"]);
  }, 180_000);
});
