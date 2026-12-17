import { describe, expect, it } from "vitest";
import type { LocalStart } from "@workforces/protocol";
import { AgentLauncher, MAX_OPEN_AGENTS, SPAWN_INTERVAL_MS, type AgentLauncherDeps, type SpawnOffice } from "../src/agents/launcher.js";
import { SpawnFailure, type AgentWindow } from "../src/agents/spawner.js";
import type { AgentKey } from "../src/agents/agent-ids.js";

const OFFICE: SpawnOffice = { id: "of-1", url: "https://escritorio.exemplo", userName: "ana", session: "sessao", bridgeToken: null, anchor: null };

function setup(overrides: Partial<AgentLauncherDeps> = {}) {
  const opened: AgentWindow[] = [];
  const minimized: string[] = [];
  const restored: string[] = [];
  const delivered: Array<{ channelId: string; start: LocalStart; owner: { user: string; folder: string } }> = [];
  const logs: string[] = [];
  const clock = { now: 0 };
  const ids = new Map<string, string>();
  const keyOf = (key: AgentKey) => JSON.stringify([key.ai ?? "claude", key.office, key.user, key.folder, key.label]);
  const base: AgentLauncherDeps = {
    platform: "win32",
    folders: {
      find: (alias) => (alias === "loja" ? { alias, path: "C:\\proj\\loja" } : alias === "velha" ? { alias, path: "C:\\proj\\apagada" } : null),
      secretPatterns: () => ["segredo-\\d+"],
    },
    isDirectory: (path) => path !== "C:\\proj\\apagada",
    countOpenAgents: async () => 0,
    openAgents: async () => [],
    recordedAgentIds: () => [],
    agentIds: { get: (key) => ids.get(keyOf(key)) ?? null, set: (key, agentId) => void ids.set(keyOf(key), agentId), nameOf: () => null },
    hasConversation: () => true,
    hasProgram: async () => true,
    findNode: async () => "C:\\node\\node.exe",
    ensureToken: async () => ({ ok: true, token: "tok", created: false }),
    spawner: { open: async (window) => void opened.push(window) },
    minimize: async (title) => void minimized.push(title),
    onNoAnswer: async (title) => void restored.push(title),
    deliver: async (channelId, start, owner) => {
      delivered.push({ channelId, start, owner });
      return true;
    },
    now: () => clock.now,
    log: (message) => logs.push(message),
  };
  return { deps: { ...base, ...overrides }, opened, minimized, restored, delivered, logs, clock, ids, keyOf };
}

describe("AgentLauncher", () => {
  it("abre a pasta do apelido, minimiza pelo título e entrega o start", async () => {
    const { deps, opened, minimized, restored, delivered } = setup();
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened).toHaveLength(1);
    const window = opened[0]!;
    expect(window.folder).toBe("C:\\proj\\loja");
    expect(window.node).toBe("C:\\node\\node.exe");
    expect(window.agentId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(window.channelId).toMatch(/^[0-9a-f]{32}$/);
    expect(minimized).toEqual([window.title]);
    expect(restored).toEqual([]);
    expect(delivered).toEqual([
      {
        channelId: window.channelId,
        start: { type: "start", server: OFFICE.url, token: "tok", label: "loja", secretPatterns: ["segredo-\\d+"], anchor: null },
        owner: { user: OFFICE.userName, folder: "C:\\proj\\loja", slot: "loja" },
      },
    ]);
  });

  it("primeira chamada da pasta: nome do apelido, volta à conversa e guarda a identidade", async () => {
    const { deps, opened, delivered, ids, keyOf } = setup();
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened[0]!.resume).toBe(true);
    expect(delivered[0]!.start.label).toBe("loja");
    expect(ids.get(keyOf({ office: OFFICE.url, user: "ana", folder: "C:\\proj\\loja", label: "loja" }))).toBe(opened[0]!.agentId);
  });

  it("primeira chamada numa pasta sem conversa do Claude: abre sem --continue (#44)", async () => {
    const asked: string[] = [];
    const { deps, opened } = setup({ hasConversation: (ai, folder) => (asked.push(`${ai} ${folder}`), false) });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened[0]!.resume).toBe(false);
    expect(asked).toEqual([`claude ${deps.folders.find("loja")!.path}`]);
  });

  it("com um agente aberto na pasta: loja 2, conversa nova", async () => {
    const { deps, opened, delivered } = setup({ openAgents: async () => [{ ai: "claude", agentId: "x", label: "loja", folder: "C:\\proj\\loja" }] });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened[0]!.resume).toBe(false);
    expect(delivered[0]!.start.label).toBe("loja 2");
    expect(opened[0]!.title).toContain("loja 2");
  });

  it.each(["codex", "gemini"] as const)("%s: leva a IA à janela, e a identidade do Claude da mesma pasta não é dela (#9)", async (ai) => {
    const { deps, opened, clock, ids } = setup();
    const launcher = new AgentLauncher(deps);
    for (const which of ["claude", ai, ai] as const) {
      expect(await launcher.spawn("loja", which, OFFICE)).toEqual({ ok: true });
      clock.now += SPAWN_INTERVAL_MS;
    }
    expect(opened.map((window) => window.ai)).toEqual(["claude", ai, ai]);
    expect(opened[1]!.agentId).not.toBe(opened[0]!.agentId);
    expect(opened[2]!.agentId).toBe(opened[1]!.agentId);
    expect(ids.size).toBe(2);
  });

  it("IA que não está instalada é dita antes de tudo, e sem Node quem fala é o no-node (#9)", async () => {
    const launcher = new AgentLauncher(setup({ hasProgram: async () => false }).deps);
    expect(await launcher.canSpawn("codex")).toBe("no-codex");
    expect(await launcher.canSpawn("gemini")).toBe("no-gemini");
    expect(await launcher.canSpawn("claude")).toBe("no-claude");
    expect(await new AgentLauncher(setup().deps).canSpawn("codex")).toBeNull();
    const noNode = setup({ findNode: async () => null, hasProgram: async () => Promise.reject(new Error("não devia perguntar")) });
    expect(await new AgentLauncher(noNode.deps).canSpawn("codex")).toBe("no-node");
  });

  it("com a identidade guardada do agente fechado, reaproveita", async () => {
    const kept = "5b1f6c1e-2a4d-4c3b-9e8f-0a1b2c3d4e5f";
    const { deps, opened, ids, keyOf } = setup();
    ids.set(keyOf({ office: OFFICE.url, user: "ana", folder: "C:\\proj\\loja", label: "loja" }), kept);
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened[0]!.agentId).toBe(kept);
  });

  it("o agente que o dono renomeou volta com o nome dele, e o lugar na pasta continua o da chamada (#83)", async () => {
    const kept = "5b1f6c1e-2a4d-4c3b-9e8f-0a1b2c3d4e5f";
    const { deps, delivered } = setup({ agentIds: { get: () => kept, set: () => {}, nameOf: (id) => (id === kept ? "Vitrine" : null) } });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(delivered[0]!.start.label).toBe("Vitrine");
    expect(delivered[0]!.owner).toMatchObject({ slot: "loja" });
  });

  it("a identidade guardada de um agente que ainda está nos registros (talvez vivo, não adotado) não é reaproveitada", async () => {
    const kept = "5b1f6c1e-2a4d-4c3b-9e8f-0a1b2c3d4e5f";
    const { deps, opened, ids, keyOf } = setup({ recordedAgentIds: () => [kept] });
    ids.set(keyOf({ office: OFFICE.url, user: "ana", folder: "C:\\proj\\loja", label: "loja" }), kept);
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(opened[0]!.agentId).not.toBe(kept);
  });

  it("procura os agentes vivos antes de escolher o nome", async () => {
    let scanned = false;
    const { deps, delivered } = setup({
      openAgents: async () => {
        scanned = true;
        return [{ ai: "claude", agentId: "x", label: "loja", folder: "C:\\proj\\loja" }];
      },
    });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(scanned).toBe(true);
    expect(delivered[0]!.start.label).toBe("loja 2");
  });

  it("a chamada sem resposta não guarda a identidade", async () => {
    const { deps, ids } = setup({ deliver: async () => false });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-answer" });
    expect(ids.size).toBe(0);
  });

  it("leva a âncora do escritório no start", async () => {
    const { deps, delivered } = setup();
    const anchor = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    await new AgentLauncher(deps).spawn("loja", "claude", { ...OFFICE, anchor });
    expect(delivered[0]!.start.anchor).toBe(anchor);
  });

  it("recusa apelido desconhecido, pasta apagada, pedido cedo demais e sem escritório, sem abrir nada", async () => {
    const { deps, opened, clock } = setup();
    const launcher = new AgentLauncher(deps);
    expect(await launcher.spawn("site", "claude", OFFICE)).toEqual({ ok: false, error: "unknown-alias" });
    clock.now += SPAWN_INTERVAL_MS;
    expect(await launcher.spawn("velha", "claude", OFFICE)).toEqual({ ok: false, error: "folder-missing" });
    expect(await launcher.spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "rate-limited" });
    clock.now += SPAWN_INTERVAL_MS;
    expect(await launcher.spawn("loja", "claude", null)).toEqual({ ok: false, error: "no-office" });
    expect(opened).toEqual([]);
  });

  it("com 5 agentes abertos, ou sem conseguir contar, não abre", async () => {
    const full = setup({ countOpenAgents: async () => MAX_OPEN_AGENTS });
    expect(await new AgentLauncher(full.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "too-many-agents" });
    const broken = setup({ countOpenAgents: async () => Promise.reject(new Error("powershell sumiu")) });
    expect(await new AgentLauncher(broken.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "spawn-failed" });
    expect(broken.logs.join("\n")).toContain("powershell sumiu");
    expect(full.opened).toEqual([]);
    expect(broken.opened).toEqual([]);
  });

  it("sem Node responde no-node; sem Windows Terminal, no-terminal; outra falha, spawn-failed", async () => {
    const noNode = setup({ findNode: async () => null });
    expect(await new AgentLauncher(noNode.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-node" });
    expect(noNode.opened).toEqual([]);
    const noTerminal = setup({ spawner: { open: async () => Promise.reject(new SpawnFailure("no-terminal", "sem wt.exe")) } });
    expect(await new AgentLauncher(noTerminal.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-terminal" });
    const other = setup({ spawner: { open: async () => Promise.reject(new Error("EPERM")) } });
    expect(await new AgentLauncher(other.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "spawn-failed" });
    expect(other.minimized).toEqual([]);
  });

  it("token recusado ou escritório fora do ar não abre a janela", async () => {
    const down = setup({ ensureToken: async () => ({ ok: false, error: "office-down" }) });
    expect(await new AgentLauncher(down.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "office-down" });
    expect(down.opened).toEqual([]);
  });

  it("agente que não responde no canal dá no-answer", async () => {
    const silent = setup({ deliver: async () => false });
    expect(await new AgentLauncher(silent.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-answer" });
    expect(silent.opened).toHaveLength(1);
  });

  it("sem resposta, a janela do agente volta à tela pelo título, depois de a minimização terminar", async () => {
    const steps: string[] = [];
    let finishMinimize: () => void = () => {};
    const silent = setup({
      minimize: (title) =>
        new Promise<void>((resolve) => {
          finishMinimize = () => {
            steps.push(`minimizou ${title}`);
            resolve();
          };
        }),
      deliver: async () => {
        // O canal desiste antes de a minimização acabar: a restauração espera por ela.
        setTimeout(() => finishMinimize(), 0);
        return false;
      },
      onNoAnswer: async (title) => void steps.push(`restaurou ${title}`),
    });
    expect(await new AgentLauncher(silent.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-answer" });
    const { title } = silent.opened[0]!;
    expect(steps).toEqual([`minimizou ${title}`, `restaurou ${title}`]);
  });

  it("sem resposta por pasta de canais insegura ou app saindo: a janela não volta, e o motivo é outro (#19)", async () => {
    const restored: string[] = [];
    const unsafe = setup({ deliver: async () => false, deliveryBlocker: async () => "unsafe", onNoAnswer: async (title) => void restored.push(title) });
    expect(await new AgentLauncher(unsafe.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "channel-unsafe" });
    const closing = setup({ deliver: async () => false, deliveryBlocker: async () => "closing", onNoAnswer: async (title) => void restored.push(title) });
    expect(await new AgentLauncher(closing.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-answer" });
    expect(restored).toEqual([]);
  });

  it("uma restauração que falha não muda a resposta", async () => {
    const silent = setup({ deliver: async () => false, onNoAnswer: async () => Promise.reject(new Error("koffi sumiu")) });
    expect(await new AgentLauncher(silent.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-answer" });
  });

  it("com um pedido em andamento, outro é recusado sem gastar a vez", async () => {
    let release: (count: number) => void = () => {};
    const slow = setup({ countOpenAgents: () => new Promise<number>((resolve) => (release = resolve)) });
    const launcher = new AgentLauncher(slow.deps);
    slow.clock.now = 10_000;
    const first = launcher.spawn("loja", "claude", OFFICE);
    slow.clock.now = 10_001;
    expect(await launcher.spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "rate-limited" });
    release(4);
    expect(await first).toEqual({ ok: true });
    // 10002 ms: passou menos de 5 s desde a primeira (10000), mas só ela gastou a vez; a recusada não.
    slow.clock.now = 10_002;
    expect(await launcher.spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "rate-limited" });
    slow.clock.now = 10_000 + SPAWN_INTERVAL_MS;
    const third = launcher.spawn("loja", "claude", OFFICE);
    release(0);
    expect(await third).toEqual({ ok: true });
  });

  it("o token vem do mesmo escritório do pedido", async () => {
    const asked: SpawnOffice[] = [];
    const office: SpawnOffice = { id: "of-a", url: "https://a.exemplo", userName: "bia", session: "sessao-a", bridgeToken: "tok-a", anchor: null };
    const { deps, delivered } = setup({
      ensureToken: async (received) => {
        asked.push(received);
        return { ok: true, token: "tok-a", created: false };
      },
    });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", office)).toEqual({ ok: true });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toBe(office);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.start.server).toBe(office.url);
    expect(delivered[0]!.start.token).toBe("tok-a");
    expect(delivered[0]!.owner).toEqual({ user: "bia", folder: "C:\\proj\\loja", slot: "loja" });
  });

  it("no Linux abre como no Windows; sem terminal, no-linux-terminal (#16)", async () => {
    const linux = setup({ platform: "linux" });
    const launcher = new AgentLauncher(linux.deps);
    expect(await launcher.canSpawn("claude")).toBeNull();
    expect(await launcher.spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    expect(linux.opened).toHaveLength(1);
    const noTerminal = setup({ platform: "linux", spawner: { open: async () => Promise.reject(new SpawnFailure("no-linux-terminal", "sem terminal")) } });
    expect(await new AgentLauncher(noTerminal.deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "no-linux-terminal" });
  });

  it("fora do Windows e do Linux: unsupported", async () => {
    const { deps, opened } = setup({ platform: "darwin" });
    expect(await new AgentLauncher(deps).spawn("loja", "claude", OFFICE)).toEqual({ ok: false, error: "unsupported" });
    expect(opened).toEqual([]);
  });

  it("canSpawn diz antes de abrir o seletor se dá para abrir agora, sem mudar o estado", async () => {
    const off = setup({ platform: "darwin" });
    expect(await new AgentLauncher(off.deps).canSpawn("claude")).toBe("unsupported");
    const on = setup();
    const launcher = new AgentLauncher(on.deps);
    expect(await launcher.canSpawn("claude")).toBeNull();
    expect(await launcher.canSpawn("claude")).toBeNull(); // perguntar não conta como tentativa
    expect(await launcher.spawn("loja", "claude", OFFICE)).toEqual({ ok: true });
    on.clock.now = 1_000;
    expect(await launcher.canSpawn("claude")).toBe("rate-limited");
    on.clock.now = 10_000;
    expect(await launcher.canSpawn("claude")).toBeNull();
  });
});
