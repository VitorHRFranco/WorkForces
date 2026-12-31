import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalChannel, channelDir, type LocalChannelHandlers } from "@workforces/bridge/channel";
import type { AiId, LocalAgentEvent, LocalQuota, LocalStart, TerminalMouse } from "@workforces/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentChannelClient, MAX_AGENT_LINE_BYTES, ProtocolRefused } from "../src/agents/channel-client.js";
import type { PrRead, ReadPullRequest } from "../src/agents/gh.js";
import { LocalAgents } from "../src/agents/local-agents.js";
import { AgentRecordStore } from "../src/agents/records.js";

const windows = process.platform === "win32";
// Prefixo e escritório próprios: o teste nunca toca em pipes de outros processos.
const PREFIX = `wf-test-${randomBytes(6).toString("hex")}-`;
const OFFICE = `https://escritorio-${randomBytes(6).toString("hex")}.exemplo`;
const USER = "ana";
const OWNER = { user: USER };

let dir: string;
let tempDir: string | null;
/** O `local-agents.json` de cada teste fica numa pasta própria (no Windows, os canais não ficam numa pasta de verdade). */
let recordsDir: string;
const channels: LocalChannel[] = [];
const apps: LocalAgents[] = [];

beforeEach(() => {
  tempDir = windows ? null : mkdtempSync(join(tmpdir(), "wf-local-agents-"));
  dir = tempDir ?? channelDir();
  recordsDir = mkdtempSync(join(tmpdir(), "wf-local-records-"));
});
afterEach(async () => {
  for (const app of apps.splice(0)) app.closeAll();
  for (const channel of channels.splice(0)) await channel.close();
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  rmSync(recordsDir, { recursive: true, force: true, maxRetries: 5 });
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function waitUntil(check: () => boolean, what: string, timeoutMs = 5000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error(`tempo esgotado esperando: ${what}`);
    await sleep(20);
  }
}

const START: LocalStart = { type: "start", server: OFFICE, token: "tok", label: "Claude do teste", secretPatterns: [] };

function newId(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Um invólucro de mentira no prefixo do teste. Com `office`, responde como se já tivesse recebido o start; com
 * `confirm: false`, recebe o start e nunca confirma o escritório.
 */
async function openChannel(id = newId(), options: { office?: string; confirm?: boolean; attention?: boolean; canShare?: boolean; canMouse?: boolean; canManage?: boolean; sharedWith?: () => number | null; ai?: AiId; quota?: LocalQuota } = {}) {
  const calls = { starts: [] as LocalStart[], inputs: [] as string[], watch: [] as boolean[], mice: [] as TerminalMouse[], infos: 0, quotas: 0, seen: 0, stops: 0, shares: [] as [number | null, string | undefined][] };
  const agentId = randomUUID();
  let office: string | null = options.office ?? null;
  let label: string | null = options.office === undefined ? null : "agente";
  const handlers: LocalChannelHandlers = {
    onStart: (start) => {
      calls.starts.push(start);
      if (options.confirm === false) return;
      office = start.server;
      label = start.label;
    },
    onInput: (data) => calls.inputs.push(data),
    onWatch: (on) => calls.watch.push(on),
    onMouse: (mouse) => calls.mice.push(mouse),
    onSeen: () => calls.seen++,
    onReadQuota: () => {
      calls.quotas++;
      if (options.quota) channel.send(options.quota);
    },
    onRename: (next) => void (label = next),
    onStop: () => calls.stops++,
    onShare: (userId, name) => calls.shares.push([userId, name]),
    info: () => {
      calls.infos++;
      // `attention` no info: uma ponte que entende o `seen` (#72).
      return { agentId, label, office, cols: 80, rows: 24, state: "idle", ...(options.attention ? { attention: null } : {}), ...(options.canShare ? { canShare: true } : {}), ...(options.canMouse ? { canMouse: true } : {}), ...(options.quota ? { canQuota: true } : {}), ...(options.canManage ? { canManage: true } : {}), ...(options.ai ? { ai: options.ai } : {}), ...(options.sharedWith ? { sharedWith: options.sharedWith() } : {}) };
    },
  };
  const channel = new LocalChannel(join(dir, PREFIX + id), handlers, () => {});
  channels.push(channel);
  await channel.listen();
  return { channel, id, calls, agentId };
}

/** Um canal com o nome certo que derruba toda conexão, como um agente que não consegue responder. */
async function refusingChannel(id: string) {
  const path = join(dir, PREFIX + id);
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve) => server.listen(path, resolve));
  return {
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!windows) rmSync(path, { force: true });
    },
  };
}

/** Um canal de uma ponte de outra versão: responde ao hello com `refused` e fecha. */
async function otherVersionChannel(id: string) {
  const path = join(dir, PREFIX + id);
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => socket.end(`${JSON.stringify({ type: "refused", reason: "protocol", protocol: 2 })}
`));
  });
  await new Promise<void>((resolve) => server.listen(path, resolve));
  return {
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (!windows) rmSync(path, { force: true });
    },
  };
}

function newRecords(): AgentRecordStore {
  return new AgentRecordStore(join(recordsDir, `local-agents-${newId()}.json`));
}

function newApp(records = newRecords()) {
  const events: LocalAgentEvent[] = [];
  const logs: string[] = [];
  const app = new LocalAgents({ dir, prefix: PREFIX, records, emit: (event) => events.push(event), log: (message) => logs.push(message) });
  apps.push(app);
  return { app, events, logs, records };
}

describe("LocalAgents: renomear e encerrar (#83)", () => {
  it("o nome novo aparece na lista, o lugar na pasta continua o da chamada, e o stop chega à ponte", async () => {
    const { id, calls, agentId } = await openChannel(newId(), { canManage: true });
    const { app } = newApp();
    expect(await app.deliver(id, START, { ...OWNER, folder: "C:\\loja", slot: START.label })).toBe(true);
    expect(app.rename(agentId, "Vitrine")).toBe(true);
    await waitUntil(() => app.list(OFFICE, USER)[0]?.label === "Vitrine", "nome novo");
    expect(app.openAgents()[0]?.label).toBe(START.label);
    expect(app.stop(agentId)).toBe(true);
    await waitUntil(() => calls.stops === 1, "stop");
  });

  it("uma ponte antiga não recebe mensagem que não conhece", async () => {
    const { id, calls, agentId } = await openChannel();
    const { app } = newApp();
    await app.deliver(id, START, OWNER);
    expect([app.rename(agentId, "Vitrine"), app.stop(agentId)]).toEqual([false, false]);
    expect(calls.stops).toBe(0);
    expect(app.list(OFFICE, USER)).toHaveLength(1);
  });
});

describe("LocalAgents: quem usou o agente (#172)", () => {
  it("leva ao histórico o colega que a ponte viu, com a aparência de quando foi liberado, sem recarregar a lista", async () => {
    const { id, channel, agentId } = await openChannel(newId(), { canShare: true });
    const events: LocalAgentEvent[] = [];
    const uses: unknown[] = [];
    const app = new LocalAgents({ dir, prefix: PREFIX, records: newRecords(), emit: (event) => events.push(event), log: () => {}, onState: (_id, _alias, _folder, state) => uses.push(state), onUse: (agent, person) => uses.push([agent, person]) });
    apps.push(app);
    await app.deliver(id, START, OWNER);
    const info = { type: "info", agentId, label: "agente", office: OFFICE, cols: 80, rows: 24, state: "idle", canShare: true, sharedWith: 7 } as const;
    app.share(agentId, 7, "Bia", { v: 1 });
    channel.send(info);
    await waitUntil(() => app.list(OFFICE, USER)[0]?.sharedWith === 7, "liberada");
    // Só liberar não é usar.
    expect(uses).toEqual(["idle", "idle"]);
    const changed = events.filter((event) => event.type === "changed").length;

    channel.send({ ...info, state: "working", usedBy: { userId: 7, name: "Bia" } });
    // Uma ponte que ficou com outra pessoa liberada (o app reabriu): o nome dela, sem aparência.
    channel.send({ ...info, state: "working", usedBy: { userId: 8, name: "Caio" } });
    await waitUntil(() => uses.length >= 6, "uso");
    expect(uses.slice(2)).toEqual(["working", [agentId, { userId: 7, name: "Bia", appearance: { v: 1 } }], "working", [agentId, { userId: 8, name: "Caio" }]]);
    expect(events.filter((event) => event.type === "changed")).toHaveLength(changed);
  });
});

describe("LocalAgents: o PR do agente (#120)", () => {
  it("lê na pasta do registro, avisa a página, entra na lista e olha de novo quando o agente termina", async () => {
    const { id, channel, agentId } = await openChannel();
    const events: LocalAgentEvent[] = [];
    const folders: string[] = [];
    const ends: string[] = [];
    const pr: ReadPullRequest = { number: 12, url: "https://github.com/ana/loja/pull/12", title: "Vitrine", head: "a".repeat(40), draft: false, ci: "running", end: null };
    let read: PrRead = "none";
    const app = new LocalAgents({ dir, prefix: PREFIX, records: newRecords(), emit: (event) => events.push(event), log: () => {}, readPr: async (folder) => (folders.push(folder), read), onCiEnd: (ids, { number }, end) => ends.push(`${ids.join()} ${number} ${end}`), prWaits: { soon: 10, open: 60_000, none: 60_000, confirm: 10 } });
    apps.push(app);
    await app.deliver(id, START, { ...OWNER, folder: "/loja" });
    await waitUntil(() => events.some((event) => event.type === "pr" && event.pr === null), "sem PR");
    read = pr;
    channel.send({ type: "status", state: "working" });
    channel.send({ type: "status", state: "idle" });
    await waitUntil(() => events.some((event) => event.type === "pr" && event.agentId === agentId && event.pr?.number === 12), "o PR");
    expect(app.list(OFFICE, USER)[0]?.pr).toEqual(pr);
    read = { ...pr, ci: "passed", end: "passed" };
    await waitUntil(() => ends.length > 0, "o fim do CI");
    expect(ends).toEqual([`${agentId} 12 passed`]);
    expect(new Set(folders)).toEqual(new Set(["/loja"]));
  });

  it("um agente sem pasta no registro não mostra PR", async () => {
    const { id } = await openChannel();
    const app = new LocalAgents({ dir, prefix: PREFIX, records: newRecords(), emit: () => {}, log: () => {}, readPr: () => Promise.reject(new Error("não devia ler")) });
    apps.push(app);
    await app.deliver(id, START, OWNER);
    expect(app.list(OFFICE, USER)[0]).not.toHaveProperty("pr");
  });
});

describe("LocalAgents", () => {
  it("entrega o start, e o agente aparece no escritório certo", async () => {
    const { id, calls, agentId } = await openChannel();
    const { app, events } = newApp();

    expect(await app.deliver(id, START, OWNER)).toBe(true);

    expect(calls.starts).toEqual([START]);
    expect(app.list(START.server, USER)).toEqual([
      { agentId, label: START.label, office: OFFICE, state: "idle", cols: 80, rows: 24, attention: null, ai: "claude", canManage: false },
    ]);
    expect(app.list("https://outro.exemplo", USER)).toEqual([]);
    expect(events).toContainEqual({ type: "changed" });
  });

  it("o agente segue na lista pelo endereço de antes de uma troca, e um agente com outro pino fica de fora (#17)", async () => {
    const { id, agentId } = await openChannel();
    const { app } = newApp();
    expect(await app.deliver(id, START, { ...OWNER, pin: "P".repeat(43) })).toBe(true);
    // O escritório passou para outro endereço: o de antes vem junto na lista.
    expect(app.list(["https://novo.exemplo", OFFICE], USER, "P".repeat(43)).map((agent) => agent.agentId)).toEqual([agentId]);
    // Mesmo endereço, outro pino: é outro escritório.
    expect(app.list(OFFICE, USER, "Q".repeat(43))).toEqual([]);
  });

  it("o deliver registra, e um app novo encontra pelo registro", async () => {
    const { id, agentId } = await openChannel();
    const first = newApp();
    const before = Date.now();
    expect(await first.app.deliver(id, START, OWNER)).toBe(true);
    expect(first.records.list()).toEqual([{ channelId: id, agentId, office: OFFICE, user: USER, at: expect.any(Number) }]);
    expect(first.records.list()[0]!.at).toBeGreaterThanOrEqual(before);
    first.app.closeAll();

    const second = newApp(first.records);
    await second.app.scan();

    expect(second.app.list(OFFICE, USER).map((agent) => agent.agentId)).toEqual([agentId]);
  });

  it("duas buscas ao mesmo tempo: a segunda também volta já com o agente (#92)", async () => {
    const { id, agentId } = await openChannel();
    const first = newApp();
    expect(await first.app.deliver(id, START, OWNER)).toBe(true);
    first.app.closeAll();

    const owner = async () => {
      await sleep(100);
      return "mine" as const;
    };
    const app = new LocalAgents({ dir, prefix: PREFIX, records: first.records, emit: () => {}, log: () => {}, owner });
    apps.push(app);
    const searching = app.scan();
    await sleep(30);
    await app.scan();
    expect(app.list(OFFICE, USER).map((agent) => agent.agentId)).toEqual([agentId]);
    await searching;
  });

  it("canal sem registro nunca é tocado", async () => {
    // O agente falso: outro usuário do Windows serve um canal com o nome certo e responde com o escritório da vítima.
    const fake = await openChannel(newId(), { office: OFFICE });
    // Um agente de verdade, registrado, no mesmo scan: prova que a pasta foi listada e que o scan conectou a quem devia.
    const real = await openChannel();
    const first = newApp();
    expect(await first.app.deliver(real.id, START, OWNER)).toBe(true);
    first.app.closeAll();

    const { app } = newApp(first.records);
    await app.scan();

    expect(app.list(OFFICE, USER).map((agent) => agent.agentId)).toEqual([real.agentId]);
    // Nenhum cliente mandou `hello`: o canal responde ao `hello` com o `info`.
    expect(fake.calls.infos).toBe(0);
    expect(fake.calls.starts).toEqual([]);
    expect(app.input(fake.agentId, "o que o dono digitou")).toBe(false);
    await sleep(100);
    expect(fake.calls.inputs).toEqual([]);
  });

  it("canal registrado mas servido por outro usuário do Windows: não é adotado, nem recebe o start, e o registro sai (#18)", async () => {
    const { id, calls } = await openChannel();
    const first = newApp();
    expect(await first.app.deliver(id, START, OWNER)).toBe(true);
    first.app.closeAll();

    // O mesmo nome, agora de outro dono: o app não conecta.
    const records = first.records;
    const logs: string[] = [];
    const app = new LocalAgents({ dir, prefix: PREFIX, records, emit: () => {}, log: (message) => logs.push(message), owner: async () => "other" });
    apps.push(app);
    const hellosBefore = calls.infos;
    await app.scan();
    expect(app.list(OFFICE, USER)).toEqual([]);
    expect(calls.infos).toBe(hellosBefore);
    expect(records.list()).toEqual([]);
    expect(logs.some((line) => line.includes("outro usuário do Windows"))).toBe(true);

    // Entregar o start a um canal de outro dono nunca dá certo.
    const { id: otherId, calls: otherCalls } = await openChannel();
    expect(await app.deliver(otherId, START, OWNER, 300)).toBe(false);
    expect(otherCalls.starts).toEqual([]);
  });

  it("duas contas no mesmo escritório não veem os agentes uma da outra", async () => {
    const { id, agentId } = await openChannel();
    const first = newApp();
    expect(await first.app.deliver(id, START, { user: "ana" })).toBe(true);

    expect(first.app.list(OFFICE, "ana").map((agent) => agent.agentId)).toEqual([agentId]);
    expect(first.app.list(OFFICE, "bia")).toEqual([]);

    // Vale também para quem acha o agente pelo registro.
    first.app.closeAll();
    const second = newApp(first.records);
    await second.app.scan();
    expect(second.app.list(OFFICE, "ana").map((agent) => agent.agentId)).toEqual([agentId]);
    expect(second.app.list(OFFICE, "bia")).toEqual([]);
  });

  it("o deliver guarda a pasta, e openAgents lista os abertos com ela até o canal fechar", async () => {
    const { id, channel, agentId } = await openChannel();
    const { app, events, records } = newApp();
    expect(await app.deliver(id, START, { user: USER, folder: "C:\\proj\\teste" })).toBe(true);
    expect(records.list()[0]!.folder).toBe("C:\\proj\\teste");
    expect(app.openAgents()).toEqual([{ agentId, label: START.label, folder: "C:\\proj\\teste", ai: "claude" }]);
    events.length = 0;

    await channel.close();
    await waitUntil(() => events.some((event) => event.type === "changed"), "aviso de mudança");
    expect(app.openAgents()).toEqual([]);
  });

  it("canal registrado que fecha com o app ligado perde o registro na hora", async () => {
    const { id, channel } = await openChannel();
    const { app, events, records } = newApp();
    expect(await app.deliver(id, START, OWNER)).toBe(true);
    expect(records.list().map((record) => record.channelId)).toEqual([id]);
    events.length = 0;

    await channel.close();
    await waitUntil(() => events.some((event) => event.type === "changed"), "aviso de mudança");

    // Sem scan: o nome do canal ficou livre, e o registro não pode esperar alguém abrir "Meus agentes".
    expect(records.list()).toEqual([]);

    // Sair do app (closeAll) só solta os canais: os registros ficam para o próximo início, mesmo que o canal feche depois.
    const kept = await openChannel();
    const quitting = newApp();
    expect(await quitting.app.deliver(kept.id, START, OWNER)).toBe(true);
    quitting.app.closeAll();
    await kept.channel.close();
    await sleep(100);
    expect(quitting.records.list().map((record) => record.agentId)).toEqual([kept.agentId]);
  });

  it("registro de agente que terminou com o app fechado sai na segunda busca sem o canal", async () => {
    const { app, records } = newApp();
    const id = newId();
    records.add({ channelId: id, agentId: randomUUID(), office: OFFICE, user: USER, at: Date.now() });

    await app.scan();
    // Uma busca só não basta: uma listagem da pasta que deixasse passar um agente vivo o perderia para sempre.
    expect(records.list().map((record) => record.channelId)).toEqual([id]);

    await app.scan();
    expect(records.list()).toEqual([]);
  });

  it("duas buscas ao mesmo tempo contam uma falta só", async () => {
    const { app, records } = newApp();
    const id = newId();
    records.add({ channelId: id, agentId: randomUUID(), office: OFFICE, user: USER, at: Date.now() });

    // Buscas simultâneas (o painel pede a lista a cada mudança) veem quase a mesma listagem: não valem por duas.
    await Promise.all([app.scan(), app.scan()]);
    expect(records.list().map((record) => record.channelId)).toEqual([id]);

    await app.scan();
    expect(records.list()).toEqual([]);
  });

  it("o canal que volta a aparecer zera a contagem de buscas sem ele", async () => {
    const { app, records } = newApp();
    const id = newId();
    records.add({ channelId: id, agentId: randomUUID(), office: OFFICE, user: USER, at: Date.now() });
    await app.scan();

    // O canal aparece na pasta, mas derruba a conexão: o registro fica, e a contagem recomeça.
    const busy = await refusingChannel(id);
    try {
      await app.scan();
    } finally {
      await busy.close();
    }

    await app.scan();
    expect(records.list().map((record) => record.channelId)).toEqual([id]);
    await app.scan();
    expect(records.list()).toEqual([]);
  });

  it("deliver sem confirmação do escritório não registra", async () => {
    const { id, calls } = await openChannel(newId(), { confirm: false });
    const { app, records } = newApp();

    expect(await app.deliver(id, START, OWNER, 300)).toBe(false);

    expect(calls.starts).not.toEqual([]);
    expect(records.list()).toEqual([]);
    expect(app.list(OFFICE, USER)).toEqual([]);
  });

  it("adopt com escritório diferente do registro não lista e apaga o registro", async () => {
    const other = "https://outro.exemplo";
    const { id, agentId, calls } = await openChannel(newId(), { office: other });
    const { app, records, logs } = newApp();
    records.add({ channelId: id, agentId, office: OFFICE, user: USER, at: Date.now() });

    await app.scan();

    expect(app.list(OFFICE, USER)).toEqual([]);
    expect(app.list(other, USER)).toEqual([]);
    expect(app.input(agentId, "oi")).toBe(false);
    await sleep(100);
    expect(calls.inputs).toEqual([]);
    expect(records.list()).toEqual([]);
    expect(logs.some((message) => message.includes(id))).toBe(true);
  });

  it("agente de outra versão: o registro sai, vai um aviso, e o app não tenta de novo", async () => {
    const id = newId();
    const agentId = randomUUID();
    const old = await otherVersionChannel(id);
    try {
      const { app, records, logs } = newApp();
      records.add({ channelId: id, agentId, office: OFFICE, user: USER, at: Date.now() });
      await app.scan();
      expect(records.list()).toEqual([]);
      expect(logs.some((message) => message.includes(agentId) && message.includes("outra versão"))).toBe(true);
    } finally {
      await old.close();
    }
  });

  it("canal que só fecha (ponte de hoje, sem refused) continua registrado para a próxima busca", async () => {
    const id = newId();
    const refusing = await refusingChannel(id);
    try {
      const { app, records } = newApp();
      records.add({ channelId: id, agentId: randomUUID(), office: OFFICE, user: USER, at: Date.now() });
      await app.scan();
      expect(records.list().map((record) => record.channelId)).toEqual([id]);
    } finally {
      await refusing.close();
    }
  });

  it("registro que não bate com o info é ignorado", async () => {
    const { id, calls, agentId } = await openChannel(newId(), { office: OFFICE });
    const { app, records, logs } = newApp();
    records.add({ channelId: id, agentId: randomUUID(), office: OFFICE, user: USER, at: Date.now() });

    await app.scan();

    expect(app.list(OFFICE, USER)).toEqual([]);
    expect(app.input(agentId, "oi")).toBe(false);
    expect(logs.some((message) => message.includes(id))).toBe(true);
    // Não é o agente que este app abriu: o registro sai, e o próximo scan nem conecta.
    expect(records.list()).toEqual([]);
    const infos = calls.infos;
    await app.scan();
    expect(calls.infos).toBe(infos);
    expect(calls.starts).toEqual([]);
  });

  it("assistir traz quadros; digitar chega ao agente; sair do painel desliga", async () => {
    const { id, channel, calls, agentId } = await openChannel();
    const { app, events } = newApp();
    await app.deliver(id, START, OWNER);

    app.watch(agentId);
    await waitUntil(() => calls.watch.includes(true), "watch");

    const frame = { seq: 1, key: true, cols: 80, rows: 24, cursor: { x: 0, y: 0, visible: true }, lines: [[0, "oi"]] as [number, string][] };
    channel.send({ type: "frame", ...frame });
    await waitUntil(() => events.some((event) => event.type === "frame"), "quadro");
    expect(events.find((event) => event.type === "frame")).toEqual({ type: "frame", agentId, frame });

    expect(app.input(agentId, "oi")).toBe(true);
    await waitUntil(() => calls.inputs.length === 1, "input");
    expect(calls.inputs).toEqual(["oi"]);

    app.unwatch(agentId);
    await waitUntil(() => calls.watch.at(-1) === false, "unwatch");
  });

  it("agente que fecha sai da lista com aviso", async () => {
    const { id, channel } = await openChannel();
    const { app, events } = newApp();
    await app.deliver(id, START, OWNER);
    events.length = 0;

    await channel.close();
    await waitUntil(() => app.list(OFFICE, USER).length === 0, "saída da lista");

    expect(events).toContainEqual({ type: "changed" });
  });

  it("sem canal no prazo, deliver dá false", async () => {
    const { app } = newApp();
    expect(await app.deliver(newId(), START, OWNER, 300)).toBe(false);
  });

  it("o mouse só vai à ponte que o entende (#170)", async () => {
    const click = { kind: "click", col: 1, row: 2 } as const;
    const current = await openChannel(undefined, { canMouse: true });
    const old = await openChannel();
    const { app } = newApp();
    await app.deliver(current.id, START, OWNER);
    await app.deliver(old.id, START, OWNER);
    expect(app.mouse(current.agentId, click)).toBe(true);
    // A antiga fecharia o canal com uma mensagem que não conhece.
    expect(app.mouse(old.agentId, click)).toBe(false);
    expect(app.input(old.agentId, "oi")).toBe(true);
    await waitUntil(() => current.calls.mice.length === 1 && old.calls.inputs.length === 1, "mouse e digitação");
    expect(current.calls.mice).toEqual([click]);
    expect(old.calls.mice).toEqual([]);
  });

  it("digitação grande demais não é mandada", async () => {
    const { id, calls, agentId } = await openChannel();
    const { app } = newApp();
    await app.deliver(id, START, OWNER);

    expect(app.input(agentId, "x".repeat(4097))).toBe(false);
    await sleep(100);
    expect(calls.inputs).toEqual([]);
  });

  it("frame de agente que ninguém assiste não é repassado", async () => {
    const { id, channel, agentId } = await openChannel();
    const { app, events } = newApp();
    await app.deliver(id, START, OWNER);
    const frame = { seq: 1, key: true, cols: 80, rows: 24, cursor: { x: 0, y: 0, visible: true }, lines: [] as [number, string][] };
    channel.send({ type: "frame", ...frame });
    channel.send({ type: "status", state: "working" });
    await waitUntil(() => events.some((event) => event.type === "status"), "status");
    expect(events.some((event) => event.type === "frame")).toBe(false);
    expect(app.list(OFFICE, USER)[0]?.state).toBe("working");
    expect(agentId).toBeTruthy();
  });

  it("o aviso do agente vai à página uma vez por mudança e fica na lista (#72)", async () => {
    const { id, channel, agentId } = await openChannel();
    const { app, events } = newApp();
    await app.deliver(id, START, OWNER);
    channel.send({ type: "attention", kind: "done" });
    channel.send({ type: "attention", kind: "done" });
    await waitUntil(() => events.some((event) => event.type === "attention"), "aviso");
    await sleep(50);
    expect(events.filter((event) => event.type === "attention")).toEqual([{ type: "attention", agentId, kind: "done" }]);
    expect(app.list(OFFICE, USER)[0]?.attention).toBe("done");
    channel.send({ type: "attention", kind: null });
    await waitUntil(() => app.list(OFFICE, USER)[0]?.attention === null, "aviso apagado");
  });

  it("seen apaga o aviso no app e avisa a ponte que entende; a ponte antiga não recebe a mensagem (#72)", async () => {
    for (const modern of [true, false]) {
      const { id, channel, agentId, calls } = await openChannel(newId(), { attention: modern });
      const { app, events } = newApp();
      await app.deliver(id, START, OWNER);
      channel.send({ type: "attention", kind: "done" });
      await waitUntil(() => app.list(OFFICE, USER)[0]?.attention === "done", "aviso");
      app.seen(agentId);
      expect(app.list(OFFICE, USER)[0]?.attention).toBeNull();
      expect(events.at(-1)).toEqual({ type: "attention", agentId, kind: null });
      await sleep(100);
      expect(calls.seen).toBe(modern ? 1 : 0);
      app.closeAll();
    }
  });

  it("share vai só à ponte que anuncia canShare; agente desconhecido dá false (#73)", async () => {
    for (const modern of [true, false]) {
      const { id, agentId, calls } = await openChannel(newId(), { canShare: modern });
      const { app } = newApp();
      await app.deliver(id, START, OWNER);
      expect(app.share(agentId, 7, "bia")).toBe(modern);
      expect(app.share(agentId, null)).toBe(modern);
      expect(app.share(randomUUID(), 7, "bia")).toBe(false);
      await sleep(100);
      expect(calls.shares).toEqual(modern ? [[7, "bia"], [null, undefined]] : []);
      app.closeAll();
    }
  });

  it("a cota (#92): lida ao conectar, guardada para os outros agentes da mesma IA, e nunca pedida a uma ponte antiga", async () => {
    const quota: LocalQuota = { type: "quota", pending: false, quota: { readAt: Date.now(), groups: [{ name: null, windows: [{ minutes: 300, left: 40, resetsAt: null }] }] } };
    const first = await openChannel(newId(), { ai: "codex", quota });
    const second = await openChannel(newId(), { ai: "codex", quota });
    const old = await openChannel(newId(), { ai: "codex" });
    const { app } = newApp();
    await app.deliver(first.id, START, OWNER);
    await waitUntil(() => first.calls.quotas === 1, "a leitura ao conectar");
    await app.deliver(second.id, START, OWNER);
    await app.deliver(old.id, START, OWNER);
    expect(await app.quota(second.agentId)).toEqual({ quota: quota.quota, pending: false });
    expect(await app.quota(old.agentId)).toBeNull();
    expect(await app.quota(randomUUID())).toBeNull();
    await sleep(100);
    expect([first.calls.quotas, second.calls.quotas, old.calls.quotas]).toEqual([1, 0, 0]);
    app.closeAll();
  });

  it("no Claude vale a sessão que soube por último, seja qual for o robô; e o agente que fecha lendo passa a vez (#92)", async () => {
    const told = (left: number, readAt: number): LocalQuota => ({ type: "quota", pending: false, quota: { readAt, groups: [{ name: null, windows: [{ minutes: 300, left, resetsAt: null }] }] } });
    const old = await openChannel(newId(), { ai: "claude", quota: told(80, 1_000) });
    const recent = await openChannel(newId(), { ai: "claude", quota: told(5, 2_000) });
    const { app } = newApp();
    await app.deliver(old.id, START, OWNER);
    await app.deliver(recent.id, START, OWNER);
    for (const { agentId } of [old, recent]) expect((await app.quota(agentId))?.quota?.groups[0]?.windows[0]?.left).toBe(5);

    const closing = await openChannel(newId(), { ai: "gemini", quota: told(1, 1) });
    closing.channel.send = ((send) => (message: Parameters<typeof send>[0]) => message.type !== "quota" && send.call(closing.channel, message))(closing.channel.send);
    const healthy = await openChannel(newId(), { ai: "gemini", quota: told(33, 1) });
    await app.deliver(closing.id, START, OWNER);
    await app.deliver(healthy.id, START, OWNER);
    const reading = app.quota(healthy.agentId);
    await closing.channel.close();
    await reading;
    expect((await app.quota(healthy.agentId))?.quota?.groups[0]?.windows[0]?.left).toBe(33);
    app.closeAll();
  });

  it("um agente que fecha no meio da leitura da cota não deixa o pedido preso (#92)", async () => {
    const { id, channel, agentId } = await openChannel(newId(), { ai: "codex", quota: { type: "quota", pending: false, quota: null } });
    const { app } = newApp();
    channel.send = ((send) => (message: Parameters<typeof send>[0]) => message.type !== "quota" && send.call(channel, message))(channel.send);
    await app.deliver(id, START, OWNER);
    const reading = app.quota(agentId);
    await channel.close();
    expect(await reading).toEqual({ quota: null, pending: false });
    app.closeAll();
  });

  it("a lista mostra quem a ponte aceita digitando; um info novo atualiza (#73)", async () => {
    let shared: number | null = null;
    const { id, channel, agentId } = await openChannel(newId(), { canShare: true, sharedWith: () => shared });
    const { app } = newApp();
    await app.deliver(id, START, OWNER);
    expect(app.list(OFFICE, USER)[0]?.sharedWith).toBeNull();
    shared = 7;
    channel.send({ type: "info", agentId, label: "agente", office: OFFICE, cols: 80, rows: 24, state: "idle", canShare: true, sharedWith: 7 });
    await waitUntil(() => app.list(OFFICE, USER)[0]?.sharedWith === 7, "trava armada na lista");
    app.closeAll();
  });

  it("a lista e os abertos dizem qual IA é; ponte antiga é Claude (#9)", async () => {
    const codex = await openChannel(newId(), { ai: "codex" });
    const old = await openChannel();
    const { app } = newApp();
    await app.deliver(codex.id, START, OWNER);
    await app.deliver(old.id, START, OWNER);
    const ais = (agents: { agentId: string; ai: string }[]) => Object.fromEntries(agents.map((agent) => [agent.agentId, agent.ai]));
    expect(ais(app.list(OFFICE, USER))).toEqual({ [codex.agentId]: "codex", [old.agentId]: "claude" });
    expect(ais(app.openAgents())).toEqual({ [codex.agentId]: "codex", [old.agentId]: "claude" });
    app.closeAll();
  });

  it("input para agente desconhecido dá false", async () => {
    const { app } = newApp();
    expect(app.input(randomUUID(), "oi")).toBe(false);
  });

  it("um scan concorrente não atrapalha a entrega do start", async () => {
    const { id, calls, agentId } = await openChannel();
    const { app } = newApp();
    let done = false;
    // O próprio app busca sem parar enquanto entrega (o painel aberto pede a lista a cada mudança): o canal que recebe o
    // start fica fora da busca. Um segundo app do mesmo usuário não tem essa garantia, e o app é de instância única;
    // com um segundo app buscando a cada 1 ms, a entrega dependia da sorte e passava do prazo no Windows do CI.
    const scanning = (async () => {
      while (!done) {
        await app.scan();
        await sleep(1);
      }
    })();
    const delivered = await app.deliver(id, START, OWNER, 5000);
    done = true;
    await scanning;

    expect(delivered).toBe(true);
    expect(calls.starts).toHaveLength(1);
    expect(app.list(OFFICE, USER).map((agent) => agent.agentId)).toEqual([agentId]);
  });

  it.skipIf(windows)("pasta de canais criada depois do deliver começar é esperada", async () => {
    const late = join(tempDir!, "tarde");
    const app = new LocalAgents({ dir: late, prefix: PREFIX, records: newRecords(), emit: () => {}, log: () => {} });
    apps.push(app);
    const id = newId();
    const delivering = app.deliver(id, START, OWNER, 5000);
    await sleep(300);
    mkdirSync(late, { mode: 0o700 });
    const channel = new LocalChannel(join(late, PREFIX + id), {
      onStart: () => {},
      onInput: () => {},
      onWatch: () => {},
      info: () => ({ agentId: randomUUID(), label: "x", office: OFFICE, cols: 80, rows: 24, state: "idle" }),
    }, () => {});
    channels.push(channel);
    await channel.listen();
    expect(await delivering).toBe(true);
  });

  it.skipIf(windows)("pasta de canais que outros escrevem não serve", async () => {
    const open = join(tempDir!, "aberta");
    mkdirSync(open, { mode: 0o700 });
    // Um canal de verdade escutando ali: sem a checagem do 0o022, o deliver o acharia e mandaria o start (#22).
    const id = newId();
    const starts: LocalStart[] = [];
    const channel = new LocalChannel(join(open, PREFIX + id), {
      onStart: (start) => starts.push(start),
      onInput: () => {},
      onWatch: () => {},
      info: () => ({ agentId: randomUUID(), label: null, office: null, cols: 80, rows: 24, state: "idle" }),
    }, () => {});
    channels.push(channel);
    await channel.listen();
    chmodSync(open, 0o777);
    const app = new LocalAgents({ dir: open, prefix: PREFIX, records: newRecords(), emit: () => {}, log: () => {} });
    apps.push(app);
    expect(await app.deliver(id, START, OWNER, 300)).toBe(false);
    expect(starts).toEqual([]);
  });

  it.skipIf(windows)("pasta de canais que é link simbólico: deliver dá false", async () => {
    const real = join(tempDir!, "real");
    mkdirSync(real, { mode: 0o700 });
    const link = join(tempDir!, "link");
    symlinkSync(real, link);
    const id = newId();
    const calls = { starts: 0 };
    const channel = new LocalChannel(join(real, PREFIX + id), {
      onStart: () => calls.starts++,
      onInput: () => {},
      onWatch: () => {},
      info: () => ({ agentId: randomUUID(), label: null, office: null, cols: 80, rows: 24, state: "idle" }),
    }, () => {});
    channels.push(channel);
    await channel.listen();

    const events: LocalAgentEvent[] = [];
    const app = new LocalAgents({ dir: link, prefix: PREFIX, records: newRecords(), emit: (event) => events.push(event), log: () => {} });
    apps.push(app);

    expect(await app.deliver(id, START, OWNER, 300)).toBe(false);
    await app.scan();
    expect(calls.starts).toBe(0);
    expect(app.list(OFFICE, USER)).toEqual([]);
  });
});

describe("AgentChannelClient", () => {
  const INFO = { type: "info", agentId: randomUUID(), label: null, office: null, cols: 80, rows: 24, state: "idle" };

  async function junkServer(junk: string | Buffer) {
    const path = windows ? `\\\\.\\pipe\\${PREFIX}${newId()}` : join(tempDir!, `junk-${newId()}`);
    const server = createServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", () => {
        socket.write(`${JSON.stringify(INFO)}\n`);
        setTimeout(() => socket.write(junk), 20);
      });
    });
    await new Promise<void>((resolve) => server.listen(path, resolve));
    return { path, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
  }

  it.each([
    ["JSON válido fora do esquema", `${JSON.stringify({ type: "bogus" })}\n`],
    ["info sem agentId", `${JSON.stringify({ type: "info", label: null, office: null, cols: 80, rows: 24, state: "idle" })}\n`],
    ["linha inválida", "isto não é json\n"],
    ["linha acima do limite", Buffer.alloc(MAX_AGENT_LINE_BYTES + 10, 0x61)],
  ])("%s fecha a conexão", async (_name, junk) => {
    const server = await junkServer(junk);
    try {
      const client = await AgentChannelClient.connect(server.path);
      let closed = false;
      client.onClose = () => {
        closed = true;
      };
      await waitUntil(() => closed, "fechamento");
    } finally {
      await server.close();
    }
  });

  it("agente que recusa o hello por outra versão: connect rejeita com a versão dele (#22)", async () => {
    const path = windows ? `\\\\.\\pipe\\${PREFIX}${newId()}` : join(tempDir!, `refused-${newId()}`);
    const server = createServer((socket) => {
      socket.on("error", () => {});
      socket.once("data", () => socket.end(`${JSON.stringify({ type: "refused", reason: "protocol", protocol: 99 })}\n`));
    });
    await new Promise<void>((resolve) => server.listen(path, resolve));
    try {
      const failure = await AgentChannelClient.connect(path).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ProtocolRefused);
      expect((failure as ProtocolRefused).protocol).toBe(99);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
