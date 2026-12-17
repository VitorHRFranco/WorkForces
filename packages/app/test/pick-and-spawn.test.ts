import type { SpawnOutcome } from "@workforces/protocol";
import { describe, expect, it, vi } from "vitest";
import type { SpawnOffice } from "../src/agents/launcher.js";
import { makePickAndSpawn, type PickDeps } from "../src/agents/pick-and-spawn.js";

const office: SpawnOffice = { id: "o1", url: "https://escritorio.exemplo", userName: "ana", session: "s", bridgeToken: null, anchor: null };

function deps(overrides: Partial<PickDeps> = {}) {
  const calls = { pick: [] as (string | undefined)[], register: [] as string[], spawn: [] as string[] };
  const base: PickDeps = {
    office: () => office,
    pick: async (defaultPath) => {
      calls.pick.push(defaultPath);
      return "C:/projetos/api";
    },
    folders: {
      register: (path) => {
        calls.register.push(path);
        return { ok: true, alias: "api" };
      },
      lastUsedPath: () => "C:/projetos/ultima",
    },
    inUse: () => false,
    spawn: async (alias, ai): Promise<SpawnOutcome> => {
      calls.spawn.push(`${ai} ${alias}`);
      return { ok: true };
    },
    now: () => 1000,
    canSpawn: async () => null,
  };
  return { deps: { ...base, ...overrides }, calls };
}

describe("Chamar agente pelo seletor de pastas", () => {
  it("sem escritório aberto, nem abre o seletor", async () => {
    const { deps: d, calls } = deps({ office: () => null });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "error", error: "no-office" });
    expect(calls.pick).toHaveLength(0);
  });

  it("cancelar o seletor não faz nada", async () => {
    const { deps: d, calls } = deps({ pick: async () => null });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "cancelled" });
    expect(calls.register).toHaveLength(0);
  });

  it("a pasta escolhida é registrada e o agente abre pelo apelido", async () => {
    const { deps: d, calls } = deps();
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "opened", alias: "api" });
    expect(calls.pick).toEqual(["C:/projetos/ultima"]);
    expect(calls.register).toEqual(["C:/projetos/api"]);
    expect(calls.spawn).toEqual(["claude api"]);
  });

  it("a recusa da pasta volta como texto, sem abrir agente", async () => {
    const { deps: d, calls } = deps({ folders: { register: () => ({ ok: false, error: "x" }), lastUsedPath: () => undefined } });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "folder-error", message: "x" });
    expect(calls.spawn).toHaveLength(0);
  });

  it("o erro do agente volta como erro", async () => {
    const { deps: d } = deps({ spawn: async () => ({ ok: false, error: "too-many-agents" }) });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "error", error: "too-many-agents" });
  });

  it("uma chamada por vez: com o seletor aberto, a segunda é recusada e não abre outro", async () => {
    let release: (path: string | null) => void = () => {};
    const pick = vi.fn(() => new Promise<string | null>((resolve) => (release = resolve)));
    const { deps: d } = deps({ pick });
    const pickAndSpawn = makePickAndSpawn(d);
    const first = pickAndSpawn("claude");
    expect(await pickAndSpawn("claude")).toEqual({ status: "error", error: "rate-limited" });
    await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(1));
    release(null);
    expect(await first).toEqual({ status: "cancelled" });
    // Terminada a primeira, a próxima volta a abrir o seletor.
    const third = pickAndSpawn("claude");
    await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    release(null);
    expect(await third).toEqual({ status: "cancelled" });
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it("só as três IAs: um caminho, outro nome ou um objeto são recusados sem abrir nada", async () => {
    const { deps: d, calls } = deps();
    const pickAndSpawn = makePickAndSpawn(d);
    for (const bad of ["C:/Windows", "gpt", {}, undefined]) await expect(pickAndSpawn(bad)).rejects.toThrow("argumento inválido");
    expect(calls.pick).toHaveLength(0);
  });

  it("quem sai do escritório com o seletor aberto não abre agente", async () => {
    let reads = 0;
    const { deps: d, calls } = deps({ office: () => (++reads === 1 ? office : null) });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "error", error: "no-office" });
    expect(calls.register).toHaveLength(0);
  });

  it("o limite de 5 s e o \"só no Windows\" recusam antes de abrir o seletor", async () => {
    const { deps: d, calls } = deps({ canSpawn: async () => "rate-limited" });
    expect(await makePickAndSpawn(d)("claude")).toEqual({ status: "error", error: "rate-limited" });
    expect(calls.pick).toHaveLength(0);
    expect(calls.register).toHaveLength(0);
  });

  it.each(["codex", "gemini"] as const)("%s abre pela pasta escolhida; sem o programa, nem abre o seletor (#9)", async (ai) => {
    const ok = deps();
    expect(await makePickAndSpawn(ok.deps)(ai)).toEqual({ status: "opened", alias: "api" });
    expect(ok.calls.spawn).toEqual([`${ai} api`]);
    const missing = deps({ canSpawn: async (asked) => (asked === "codex" ? "no-codex" : "no-gemini") });
    expect(await makePickAndSpawn(missing.deps)(ai)).toEqual({ status: "error", error: `no-${ai}` });
    expect(missing.calls.pick).toHaveLength(0);
  });
});
