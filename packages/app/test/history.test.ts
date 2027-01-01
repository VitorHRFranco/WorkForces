import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AgentHistory, ownerMatches } from "../src/agents/history.js";

/** Constrói um timestamp local em AAAA-MM-DD HH:MM:SS para não depender do fuso da máquina. */
function localAt(year: number, month: number, day: number, hour: number, minute = 0, second = 0): number {
  return new Date(year, month - 1, day, hour, minute, second, 0).getTime();
}

let dir: string;
let file: string;
const created: AgentHistory[] = [];

function createHistory(now: () => number): AgentHistory {
  const history = new AgentHistory(file, now);
  created.push(history);
  return history;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wf-history-"));
  file = join(dir, "agent-history.json");
});

afterEach(() => {
  for (const history of created.splice(0)) history.flush();
  rmSync(dir, { recursive: true, force: true });
});

describe("quem usou, na virada do dia (#172)", () => {
  it("o colega que digitou segundos antes da meia-noite aparece no trabalho que começou logo depois", () => {
    let clock = localAt(2026, 12, 11, 23, 0);
    const history = createHistory(() => clock);
    history.record("a1", "loja", "/projetos/loja", "idle");
    clock = localAt(2026, 12, 11, 23, 59, 58);
    history.addUse("a1", { userId: 7, name: "Bia" });
    clock = localAt(2026, 12, 12, 0, 0, 1);
    history.record("a1", "loja", "/projetos/loja", "working");
    clock = localAt(2026, 12, 12, 0, 5);
    history.record("a1", "loja", "/projetos/loja", "idle");
    const working = history.day("2026-12-12").agents[0]?.intervals.find((interval) => interval.state === "working");
    expect(working?.by).toEqual([{ userId: 7, name: "Bia" }]);
  });

  it("quem usou bem antes da meia-noite, ou noutro agente, não aparece no dia seguinte", () => {
    let clock = localAt(2026, 12, 11, 23, 0);
    const history = createHistory(() => clock);
    history.record("a1", "loja", "/projetos/loja", "idle");
    history.record("a2", "site", "/projetos/site", "idle");
    clock = localAt(2026, 12, 11, 23, 59, 30);
    history.addUse("a1", { userId: 7, name: "Bia" });
    clock = localAt(2026, 12, 11, 23, 59, 58);
    history.addUse("a2", { userId: 8, name: "Caio" });
    clock = localAt(2026, 12, 12, 0, 0, 1);
    history.record("a1", "loja", "/projetos/loja", "working");
    clock = localAt(2026, 12, 12, 0, 5);
    history.record("a1", "loja", "/projetos/loja", "idle");
    const agent = history.day("2026-12-12").agents.find((entry) => entry.agentId === "a1");
    expect(agent?.intervals.flatMap((interval) => interval.by ?? [])).toEqual([]);
  });
});

describe("AgentHistory (#74)", () => {
  it("working 9:00 a 9:30, idle até 9:40, closed gera dois períodos e 30 min trabalhando", () => {
    let clock = localAt(2026, 12, 11, 9, 0);
    const history = createHistory(() => clock);

    history.record("a1", "loja", "/projetos/loja", "working");
    clock = localAt(2026, 12, 11, 9, 30);
    history.record("a1", "loja", "/projetos/loja", "idle");
    clock = localAt(2026, 12, 11, 9, 40);
    history.record("a1", "loja", "/projetos/loja", "closed");
    history.flush();

    const day = history.day("2026-12-11");
    expect(day.agents).toHaveLength(1);
    const agent = day.agents[0]!;
    expect(agent.agentId).toBe("a1");
    expect(agent.alias).toBe("loja");
    expect(agent.folder).toBe("/projetos/loja");
    expect(agent.intervals).toEqual([
      { state: "working", from: localAt(2026, 12, 11, 9, 0), to: localAt(2026, 12, 11, 9, 30) },
      { state: "idle", from: localAt(2026, 12, 11, 9, 30), to: localAt(2026, 12, 11, 9, 40) },
    ]);
    const workingMs = agent.intervals
      .filter((interval) => interval.state === "working")
      .reduce((sum, interval) => sum + (interval.to - interval.from), 0);
    expect(workingMs).toBe(30 * 60_000);
  });

  it("período de 23:50 a 0:10 é cortado em 10 min em cada dia", () => {
    let clock = localAt(2026, 12, 10, 23, 50);
    const history = createHistory(() => clock);

    history.record("a1", "loja", "/projetos/loja", "working");
    clock = localAt(2026, 12, 11, 0, 10);
    history.record("a1", "loja", "/projetos/loja", "closed");

    const day1 = history.day("2026-12-10");
    const day2 = history.day("2026-12-11");
    expect(day1.agents).toHaveLength(1);
    expect(day2.agents).toHaveLength(1);
    expect(day1.agents[0]!.intervals).toEqual([
      { state: "working", from: localAt(2026, 12, 10, 23, 50), to: localAt(2026, 12, 11, 0, 0) },
    ]);
    expect(day2.agents[0]!.intervals).toEqual([
      { state: "working", from: localAt(2026, 12, 11, 0, 0), to: localAt(2026, 12, 11, 0, 10) },
    ]);
    expect(day1.agents[0]!.intervals[0]!.to - day1.agents[0]!.intervals[0]!.from).toBe(10 * 60_000);
    expect(day2.agents[0]!.intervals[0]!.to - day2.agents[0]!.intervals[0]!.from).toBe(10 * 60_000);
  });

  it("períodos de 1 s alternando 100 vezes são juntados ao vizinho", () => {
    let clock = localAt(2026, 12, 11, 10, 0, 0);
    const history = createHistory(() => clock);

    for (let i = 0; i < 100; i++) {
      history.record("a1", "loja", "/projetos/loja", i % 2 === 0 ? "working" : "idle");
      clock += 1_000;
    }
    history.record("a1", "loja", "/projetos/loja", "closed");

    const intervals = history.day("2026-12-11").agents[0]!.intervals;
    expect(intervals).toHaveLength(1);
    expect(intervals[0]).toEqual({
      state: "working",
      from: localAt(2026, 12, 11, 10, 0, 0),
      to: localAt(2026, 12, 11, 10, 0, 0) + 100_000,
    });
  });

  it("ao reabrir com período aberto, fecha no último horário gravado e nunca até agora", () => {
    let clock = localAt(2026, 12, 11, 9, 0);
    const first = createHistory(() => clock);

    first.record("a1", "loja", "/projetos/loja", "working");
    clock = localAt(2026, 12, 11, 9, 15);
    first.flush();

    // App reabre horas depois sem o agente ter enviado "closed".
    clock = localAt(2026, 12, 11, 14, 0);
    const reopened = createHistory(() => clock);
    const day = reopened.day("2026-12-11");
    expect(day.agents).toHaveLength(1);
    expect(day.agents[0]!.intervals).toEqual([
      { state: "working", from: localAt(2026, 12, 11, 9, 0), to: localAt(2026, 12, 11, 9, 15) },
    ]);
  });

  it("descarta período com to < from quando o relógio volta no tempo", () => {
    let clock = localAt(2026, 12, 11, 10, 0);
    const history = createHistory(() => clock);

    history.record("a1", "loja", "/projetos/loja", "working");
    // Relógio volta 30 min.
    clock = localAt(2026, 12, 11, 9, 30);
    history.record("a1", "loja", "/projetos/loja", "closed");

    expect(history.day("2026-12-11").agents).toEqual([]);
  });

  it("com 8 dias gravados, prune deixa apenas hoje e os 6 anteriores", () => {
    let clock = localAt(2026, 12, 4, 9, 0);
    const history = createHistory(() => clock);

    for (let day = 4; day <= 11; day++) {
      clock = localAt(2026, 12, day, 9, 0);
      history.record("a1", "loja", "/projetos/loja", "working");
      clock = localAt(2026, 12, day, 9, 5);
      history.record("a1", "loja", "/projetos/loja", "closed");
    }

    history.prune();
    expect(history.days()).toHaveLength(7);
    expect(history.days()).not.toContain("2026-12-04");
    expect(history.days()).toContain("2026-12-05");
    expect(history.days()).toContain("2026-12-11");
  });

  it("arquivo com lixo começa vazio e guarda cópia .bak", () => {
    writeFileSync(file, "{lixo não é json", "utf8");
    const clock = localAt(2026, 12, 11, 9, 0);
    const history = createHistory(() => clock);

    expect(history.days()).toEqual([]);
    expect(history.day("2026-12-11")).toEqual({ day: "2026-12-11", agents: [] });
    expect(existsSync(`${file}.bak`)).toBe(true);
    expect(readFileSync(`${file}.bak`, "utf8")).toBe("{lixo não é json");
  });

  it("arquivo de versão desconhecida começa vazio e guarda cópia .bak", () => {
    const raw = JSON.stringify({ version: 99, days: {} });
    writeFileSync(file, raw, "utf8");
    const history = createHistory(() => localAt(2026, 12, 11, 9, 0));

    expect(history.days()).toEqual([]);
    expect(existsSync(`${file}.bak`)).toBe(true);
    expect(readFileSync(`${file}.bak`, "utf8")).toBe(raw);
  });

  it("limita a 2000 períodos por agente por dia, somando o excesso ao último", () => {
    let clock = localAt(2026, 12, 11, 0, 0, 0);
    const history = createHistory(() => clock);

    for (let i = 0; i < 2005; i++) {
      history.record("a1", "loja", "/projetos/loja", i % 2 === 0 ? "working" : "idle");
      clock += 3_000;
    }
    history.record("a1", "loja", "/projetos/loja", "closed");

    const intervals = history.day("2026-12-11").agents[0]!.intervals;
    expect(intervals).toHaveLength(2000);
    expect(intervals[intervals.length - 1]!.to).toBe(localAt(2026, 12, 11, 0, 0, 0) + 2005 * 3_000);
  });

  it("grava no máximo uma vez a cada 10 s e sempre grava no flush", () => {
    let clock = localAt(2026, 12, 11, 9, 0, 0);
    const history = createHistory(() => clock);

    history.record("a1", "loja", "/projetos/loja", "working");
    expect(existsSync(file)).toBe(true);
    const firstContent = readFileSync(file, "utf8");

    // 5 s depois: ainda dentro da janela de 10 s, não regrava o arquivo.
    clock += 5_000;
    history.record("a1", "loja", "/projetos/loja", "idle");
    expect(readFileSync(file, "utf8")).toBe(firstContent);

    // flush grava imediatamente.
    history.flush();
    const afterFlush = readFileSync(file, "utf8");
    expect(afterFlush).not.toBe(firstContent);
    expect(statSync(file).isFile()).toBe(true);
  });
});

describe("AgentHistory: conta de cada agente (#74)", () => {
  it("guarda o escritório e a conta; day e days filtram, e a página não recebe esses campos", () => {
    let t = localAt(2026, 12, 11, 9);
    const history = createHistory(() => t);
    history.record("a1", "loja", "/loja", "working", { office: "http://a", user: "ana" });
    history.record("b1", "blog", "/blog", "working", { office: "http://a", user: "bia" });
    t += 60_000;
    history.record("a1", "loja", "/loja", "closed");
    history.record("b1", "blog", "/blog", "closed");
    const anaOnly = (owner: { office: string; user: string } | undefined) => owner?.user === "ana";
    const day = history.day("2026-12-11", anaOnly);
    expect(day.agents.map((agent) => agent.agentId)).toEqual(["a1"]);
    expect(Object.keys(day.agents[0]!)).toEqual(["agentId", "alias", "folder", "intervals"]);
    expect(history.days((owner) => owner?.user === "carla")).toEqual([]);
    expect(history.days(anaOnly)).toEqual(["2026-12-11"]);
    // A conta sobrevive ao arquivo.
    history.flush();
    const reopened = createHistory(() => t);
    expect(reopened.day("2026-12-11", anaOnly).agents.map((agent) => agent.agentId)).toEqual(["a1"]);
  });
});

describe("AgentHistory: achados da revisão (#74)", () => {
  const OWNER = { office: "https://escritorio.exemplo", user: "ana", pin: "p1" };

  it("ownerMatches: a mesma regra do agents.list (escritório, endereços antigos, nome e pino)", () => {
    const office = { urls: ["https://escritorio.exemplo", "https://antigo.exemplo"], userName: "ana", pin: "p1" as string | null | undefined };
    expect(ownerMatches(OWNER, office)).toBe(true);
    expect(ownerMatches({ ...OWNER, office: "https://antigo.exemplo" }, office)).toBe(true);
    expect(ownerMatches({ ...OWNER, office: "https://outro.exemplo" }, office)).toBe(false);
    expect(ownerMatches({ ...OWNER, user: "bia" }, office)).toBe(false);
    expect(ownerMatches({ ...OWNER, pin: "p2" }, office)).toBe(false);
    expect(ownerMatches({ office: OWNER.office, user: "ana" }, office)).toBe(true); // registro de antes do pino
    expect(ownerMatches(OWNER, { ...office, pin: undefined })).toBe(true);
    expect(ownerMatches(undefined, office)).toBe(false);
    expect(ownerMatches(OWNER, null)).toBe(false);
  });

  it("trocar o nome da conta (#49) leva o histórico junto, também o que ainda chega com o nome antigo", () => {
    let clock = localAt(2026, 12, 11, 9, 0);
    const history = createHistory(() => clock);
    history.record("a1", "loja", "/p", "working", OWNER);
    clock = localAt(2026, 12, 11, 9, 30);
    history.record("a1", "loja", "/p", "idle", OWNER);
    history.renameUser([OWNER.office], "ana", "ana.s");
    clock = localAt(2026, 12, 11, 9, 40);
    history.record("a1", "loja", "/p", "working", OWNER); // o registro em memória do LocalAgents ainda diz "ana"
    clock = localAt(2026, 12, 11, 9, 50);
    const renamed = { urls: [OWNER.office], userName: "ana.s", pin: "p1" };
    const day = history.day("2026-12-11", (owner) => ownerMatches(owner, renamed));
    expect(day.agents[0]?.intervals.map((interval) => interval.state)).toEqual(["working", "idle", "working"]);
    expect(history.day("2026-12-11", (owner) => ownerMatches(owner, { ...renamed, userName: "ana" })).agents).toEqual([]);
  });

  it("arquivo que não deu para ler (EBUSY): antes de gravar por cima, guarda a cópia .bak", () => {
    const original = JSON.stringify({ version: 1, days: { "2026-12-10": { day: "2026-12-10", agents: [{ agentId: "a0", alias: "x", folder: "/x", intervals: [{ state: "working", from: 1, to: 2 }] }] } } });
    writeFileSync(file, original);
    let first = true;
    const history = new AgentHistory(file, () => localAt(2026, 12, 11, 9, 0), {
      readFile: (path) => {
        if (first) {
          first = false;
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        }
        return readFileSync(path, "utf8");
      },
    });
    created.push(history);
    history.record("a1", "loja", "/p", "working", OWNER);
    history.flush();
    expect(readFileSync(`${file}.bak`, "utf8")).toBe(original);
  });

  it("grava sem indentação; o tick do timer só grava se algo mudou", () => {
    let clock = localAt(2026, 12, 11, 9, 0);
    const history = createHistory(() => clock);
    history.record("a1", "loja", "/p", "working", OWNER);
    history.flush();
    const written = readFileSync(file, "utf8");
    expect(written).not.toContain("\n");
    clock = localAt(2026, 12, 11, 9, 5);
    history.tick();
    expect(readFileSync(file, "utf8")).toBe(written);
  });

  it("intervalo com to < from no arquivo é descartado; dia no futuro (relógio voltou) não é podado", () => {
    writeFileSync(file, JSON.stringify({ version: 1, days: {
      "2026-12-11": { day: "2026-12-11", agents: [{ agentId: "a0", alias: "x", folder: "/x", owner: OWNER, intervals: [{ state: "working", from: localAt(2026, 12, 11, 8, 0), to: localAt(2026, 12, 11, 7, 0) }, { state: "idle", from: localAt(2026, 12, 11, 8, 0), to: localAt(2026, 12, 11, 8, 30) }] }] },
      "2026-12-12": { day: "2026-12-12", agents: [{ agentId: "a0", alias: "x", folder: "/x", owner: OWNER, intervals: [{ state: "idle", from: localAt(2026, 12, 12, 8, 0), to: localAt(2026, 12, 12, 8, 30) }] }] },
    } }));
    const history = createHistory(() => localAt(2026, 12, 11, 9, 0));
    expect(history.day("2026-12-11").agents[0]?.intervals.map((interval) => interval.state)).toEqual(["idle"]);
    expect(history.days()).toContain("2026-12-12");
  });
});

describe("linhas mudadas e quem usou (#172)", () => {
  const FOLDER = "/projetos/loja";
  const BIA = { userId: 7, name: "Bia", appearance: { v: 1 } };
  const at = (hour: number, minute = 0, second = 0) => localAt(2026, 12, 30, hour, minute, second);
  let clock: number;
  let history: AgentHistory;

  const go = (time: number, state?: "working" | "idle" | "closed") => {
    clock = time;
    if (state) history.record("a1", "loja", FOLDER, state);
  };
  const intervals = (day = "2026-12-30") => history.day(day).agents[0]?.intervals ?? [];
  const working = (day?: string) => intervals(day).filter((interval) => interval.state === "working");

  beforeEach(() => {
    clock = at(9);
    history = createHistory(() => clock);
  });

  it("cada período de trabalho leva o seu número, mesmo que a conta chegue depois; parado não leva", () => {
    go(at(9), "working");
    go(at(9, 10), "idle");
    go(at(9, 20), "working");
    history.addLines("a1", at(9, 10), { added: 120, removed: 34, together: false });
    go(at(9, 30), "closed");
    history.addLines("a1", at(9, 30), { added: 5, removed: 0, together: true });
    expect(intervals().map((interval) => [interval.state, interval.lines])).toEqual([
      ["working", { added: 120, removed: 34 }],
      ["idle", undefined],
      ["working", { added: 5, removed: 0, together: true }],
    ]);
  });

  it("nada mudou: o período não ganha número", () => {
    go(at(9), "working");
    go(at(9, 10), "idle");
    history.addLines("a1", at(9, 10), { added: 0, removed: 0, together: false });
    expect(working()[0]).not.toHaveProperty("lines");
  });

  it("períodos que se juntam somam as linhas e não perdem quem usou", () => {
    go(at(9), "working");
    history.addUse("a1", BIA);
    go(at(9, 10), "idle");
    history.addLines("a1", clock, { added: 3, removed: 1, together: false });
    go(at(9, 10, 1), "working");
    history.addUse("a1", { userId: 8, name: "Caio" });
    go(at(9, 20), "idle");
    history.addLines("a1", clock, { added: 4, removed: 0, together: true });
    expect(working()).toEqual([{ state: "working", from: at(9), to: at(9, 20), lines: { added: 7, removed: 1, together: true }, by: [BIA, { userId: 8, name: "Caio" }] }]);
  });

  it("quem digita com o agente parado marca o período que começa logo depois, e não o anterior nem um distante", () => {
    go(at(9), "working");
    go(at(9, 10), "idle");
    go(at(9, 20));
    history.addUse("a1", BIA);
    go(at(9, 20, 1), "working");
    go(at(9, 30), "idle");
    go(at(9, 40));
    history.addUse("a1", { userId: 8, name: "Caio" });
    go(at(9, 45), "working");
    go(at(9, 50), "closed");
    expect(working().map((interval) => interval.by)).toEqual([undefined, [BIA], undefined]);
  });

  it("no período ainda aberto já aparece quem usou, uma vez só, e o arquivo não cresce a cada tecla", () => {
    go(at(9), "working");
    for (let i = 0; i < 100; i++) {
      go(at(9, 0, i % 60) + Math.floor(i / 60) * 60_000);
      history.addUse("a1", BIA);
    }
    expect(working()[0]?.by).toEqual([BIA]);
    history.flush();
    expect(readFileSync(file, "utf8").match(/"at":/g)).toHaveLength(1);
  });

  it("um período que passa da meia-noite: o número fica onde ele terminou", () => {
    go(localAt(2026, 12, 29, 23, 50), "working");
    history.addUse("a1", BIA);
    go(at(0, 10), "idle");
    history.addLines("a1", clock, { added: 9, removed: 2, together: false });
    expect(working("2026-12-29")[0]).toMatchObject({ by: [BIA] });
    expect(working("2026-12-29")[0]).not.toHaveProperty("lines");
    expect(working()[0]).toMatchObject({ lines: { added: 9, removed: 2 } });
  });

  it("no limite de 2.000 períodos nada se perde", () => {
    for (let i = 0; i < 2_010; i++) {
      go(at(1) + i * 20_000, "working");
      go(at(1) + i * 20_000 + 10_000, "idle");
      history.addLines("a1", clock, { added: 1, removed: 0, together: false });
    }
    expect(working().reduce((sum, interval) => sum + (interval.lines?.added ?? 0), 0)).toBe(2_010);
  }, 60_000); // grava o arquivo milhares de vezes: 10 s num computador livre

  it("fechar e abrir o app mantém tudo; a aparência é a do dia", () => {
    go(at(9), "working");
    history.addUse("a1", BIA);
    go(at(9, 10), "closed");
    history.addLines("a1", clock, { added: 2, removed: 1, together: false });
    history.flush();
    const again = createHistory(() => clock);
    expect(again.day("2026-12-30").agents[0]!.intervals).toEqual([{ state: "working", from: at(9), to: at(9, 10), lines: { added: 2, removed: 1 }, by: [BIA] }]);
  });

  it("um arquivo de antes abre igual, e um campo novo estragado não leva o histórico junto", () => {
    const day = (extra: object) => JSON.stringify({ version: 1, days: { "2026-12-30": { day: "2026-12-30", agents: [{ agentId: "a1", alias: "loja", folder: FOLDER, intervals: [{ state: "working", from: at(8), to: at(9) }], ...extra }] } } });
    writeFileSync(file, day({}));
    expect(createHistory(() => clock).day("2026-12-30").agents[0]!.intervals).toEqual([{ state: "working", from: at(8), to: at(9) }]);
    writeFileSync(file, day({ lines: [{ at: "x" }], uses: 3, people: { 7: { name: "n".repeat(65) } } }));
    expect(createHistory(() => clock).day("2026-12-30").agents[0]!.intervals).toEqual([{ state: "working", from: at(8), to: at(9) }]);
    expect(existsSync(`${file}.bak`)).toBe(false);
  });

  it("agente que não está aberto não ganha uso, e o de outra conta continua escondido", () => {
    history.addUse("a1", BIA);
    history.addLines("a1", clock, { added: 1, removed: 0, together: false });
    expect(history.day("2026-12-30").agents).toEqual([]);
    go(at(9), "working");
    history.addUse("a1", BIA);
    expect(history.day("2026-12-30", () => false).agents).toEqual([]);
    expect(JSON.stringify(history.day("2026-12-30"))).not.toContain("people");
  });
});
