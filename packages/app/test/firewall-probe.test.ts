import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfileStore } from "../src/profile.js";
import { probeFirewall, shouldProbeFirewall } from "../src/runtime/firewall-probe.js";

const NODE = "C:/Users/x/AppData/Local/WorkForces/runtime/node-24.1.0/node.exe";
const base = { platform: "win32" as NodeJS.Platform, packaged: true, env: {}, askedFor: null, node: NODE };

describe("shouldProbeFirewall", () => {
  it("só pede no Windows, no app instalado, sem WF_NO_FIREWALL_PROMPT e uma vez por caminho do Node", () => {
    expect(shouldProbeFirewall(base)).toBe(true);
    expect(shouldProbeFirewall({ ...base, platform: "linux" })).toBe(false);
    expect(shouldProbeFirewall({ ...base, packaged: false })).toBe(false);
    expect(shouldProbeFirewall({ ...base, env: { WF_NO_FIREWALL_PROMPT: "1" } })).toBe(false);
    expect(shouldProbeFirewall({ ...base, askedFor: NODE })).toBe(false);
    expect(shouldProbeFirewall({ ...base, askedFor: "C:/Users/x/AppData/Local/WorkForces/runtime/node-22.0.0/node.exe" })).toBe(true);
  });
});

/** O filho de mentira: o teste decide se ele sai, dá erro ou trava. */
function fakeSpawn(behave: "exit0" | "exit1" | "error" | "hang") {
  const calls: { file: string; args: string[]; killed: boolean }[] = [];
  const spawnImpl = ((file: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      kill: () => {
        call.killed = true;
        return true;
      },
    });
    const call = { file, args, killed: false };
    calls.push(call);
    setTimeout(() => {
      if (behave === "exit0") child.emit("exit", 0, null);
      if (behave === "exit1") child.emit("exit", 1, null);
      if (behave === "error") child.emit("error", new Error("ENOENT"));
    }, 5);
    return child;
  }) as unknown as typeof import("node:child_process").spawn;
  return { spawnImpl, calls };
}

describe("probeFirewall", () => {
  it("roda o Node do app com um script que ouve em todas as redes; saída 0 é sucesso", async () => {
    const { spawnImpl, calls } = fakeSpawn("exit0");
    expect(await probeFirewall(NODE, spawnImpl)).toBe(true);
    expect(calls[0]!.file).toBe(NODE);
    expect(calls[0]!.args[0]).toBe("-e");
    expect(calls[0]!.args[1]).toContain("0.0.0.0");
  });

  it("erro ou saída diferente de 0 é falha", async () => {
    expect(await probeFirewall(NODE, fakeSpawn("error").spawnImpl)).toBe(false);
    expect(await probeFirewall(NODE, fakeSpawn("exit1").spawnImpl)).toBe(false);
  });

  it("o filho que trava é morto no prazo e conta como falha", async () => {
    const { spawnImpl, calls } = fakeSpawn("hang");
    expect(await probeFirewall(NODE, spawnImpl, 50)).toBe(false);
    expect(calls[0]!.killed).toBe(true);
  });
});

describe("ProfileStore e o Firewall", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "wf-fw-"));
    file = join(dir, "profile.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("sem pedido, firewallAskedFor é null; gravar não apaga o idioma", () => {
    const profile = new ProfileStore(file);
    expect(profile.firewallAskedFor()).toBeNull();
    profile.setLanguage("pt-BR");
    profile.setFirewallAskedFor(NODE);
    expect(new ProfileStore(file).firewallAskedFor()).toBe(NODE);
    expect(new ProfileStore(file).language()).toBe("pt-BR");
  });
});
