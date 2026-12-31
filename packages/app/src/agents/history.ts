import { copyFileSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import type { AgentDayHistory, AgentHistoryInterval, DayHistory, HistoryPerson } from "@workforces/protocol";
import { z } from "zod";
import { writeFileAtomic } from "../atomic-write.js";

export type { AgentDayHistory, AgentHistoryInterval, DayHistory };

export type HistoryRecordState = "working" | "idle" | "closed";

/** De qual escritório e conta é o agente: a página só vê os da conta aberta (como em `LocalAgents.list`). */
export interface HistoryOwner {
  office: string;
  user: string;
  /** null: escritório com certificado comum; ausente nos registros de antes do pino. */
  pin?: string | null;
}

/** As linhas de um período que terminou em `at` (#172). */
interface LineMark {
  at: number;
  added: number;
  removed: number;
  together?: true;
}

/** Um colega digitou ou clicou em `at` (#172). */
interface UseMark {
  at: number;
  userId: number;
}

/**
 * O que fica guardado de cada agente: o que a página vê, mais a conta (que não sai do processo principal). As linhas e o
 * uso têm só a hora: a que período pertencem se decide na leitura, e juntar ou cortar períodos não perde nada.
 */
interface StoredAgent extends AgentDayHistory {
  owner?: HistoryOwner;
  lines?: LineMark[];
  uses?: UseMark[];
  /** Por id: o nome e a aparência mais novos do dia. */
  people?: Record<string, Omit<HistoryPerson, "userId">>;
}

interface StoredDay {
  day: string;
  agents: StoredAgent[];
}

interface Meta {
  alias: string;
  folder: string;
  owner?: HistoryOwner;
}

export interface AgentHistoryOptions {
  /** Chamado quando o histórico muda (registro ou limpeza de dias antigos). */
  onChange?: () => void;
  log?: (message: string) => void;
  /** Só para os testes: lê o arquivo (padrão: `readFileSync`). */
  readFile?: (path: string) => string;
}

/** A conta aberta como o `agents.list` a vê: os endereços do escritório (também os de antes de trocar), o nome e o pino. */
export interface AccountView {
  urls: readonly string[];
  userName: string | null;
  pin?: string | null;
}

/**
 * O agente é da conta aberta? A mesma regra do `LocalAgents.list`: escritório (qualquer endereço dele), mesmo nome, e o
 * pino só barra quando os dois lados o têm e diferem. Sem dono, fica escondido.
 */
export function ownerMatches(owner: HistoryOwner | undefined, office: AccountView | null): boolean {
  if (office === null || owner === undefined) return false;
  if (!office.urls.includes(owner.office) || owner.user !== office.userName) return false;
  return !(office.pin !== undefined && owner.pin !== undefined && owner.pin !== office.pin);
}

/** Hoje e os 6 dias anteriores. */
const KEEP_DAYS = 7;
/** Períodos menores que 2 s se juntam ao vizinho para evitar ruído de alternâncias rápidas. */
const MIN_INTERVAL_MS = 2_000;
/** Limite de períodos por agente por dia; o excesso é somado ao último. */
const MAX_INTERVALS_PER_DAY = 2_000;
/** Quem digita com o agente parado o põe para trabalhar: o uso vale para o período que começa até 10 s depois. */
const USE_BEFORE_MS = 10_000;
/** No máximo uma gravação em disco a cada 10 s (além do flush ao fechar o app). */
const WRITE_THROTTLE_MS = 10_000;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

const IntervalSchema = z.object({
  state: z.enum(["working", "idle"]),
  from: z.number(),
  to: z.number(),
});

const Count = z.number().int().min(0);

const AgentDaySchema = z.object({
  agentId: z.string().min(1),
  alias: z.string(),
  folder: z.string(),
  owner: z.object({ office: z.string(), user: z.string(), pin: z.string().nullable().optional() }).optional(),
  intervals: z.array(IntervalSchema),
  // Estragados, saem só eles: o resto do histórico fica.
  lines: z.array(z.object({ at: z.number(), added: Count, removed: Count, together: z.literal(true).optional() })).optional().catch(undefined),
  uses: z.array(z.object({ at: z.number(), userId: z.number().int().min(1) })).optional().catch(undefined),
  people: z.record(z.string(), z.object({ name: z.string().max(64), appearance: z.unknown().optional() })).optional().catch(undefined),
});

const DayHistorySchema = z.object({
  day: z.string().regex(DAY_KEY),
  agents: z.array(AgentDaySchema),
});

const HistoryFileSchema = z.object({
  version: z.literal(1),
  days: z.record(z.string(), DayHistorySchema).refine(
    (days) => Object.keys(days).every((key) => DAY_KEY.test(key)),
    "chave de dia inválida",
  ),
});

interface OpenEntry extends Meta {
  agentId: string;
  state: "working" | "idle";
  from: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Formata um timestamp como AAAA-MM-DD no fuso local. */
export function formatLocalDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Meia-noite local do dia seguinte a `at` (respeita mudanças de horário de verão). */
function nextLocalMidnight(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

function dayBefore(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return formatLocalDay(new Date(year, month - 1, date - 1, 12).getTime());
}

/** Dia mais antigo mantido: 6 dias antes de hoje (hoje + 6 anteriores = 7 dias). */
function cutoffDay(now: number): string {
  const date = new Date(now);
  return formatLocalDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - (KEEP_DAYS - 1)).getTime());
}

/**
 * Junta um novo período à lista do agente naquele dia:
 * - descarta `to < from` (relógio que voltou no tempo);
 * - funde contíguos do mesmo estado e períodos menores que 2 s com o vizinho;
 * - limita a 2000 períodos por dia, somando o excesso ao último.
 */
function appendInterval(intervals: AgentHistoryInterval[], next: AgentHistoryInterval, dayEnd: number): void {
  if (next.to < next.from) return;
  const duration = next.to - next.from;
  if (intervals.length === 0) {
    intervals.push({ state: next.state, from: next.from, to: next.to });
    return;
  }
  const last = intervals[intervals.length - 1]!;
  const contiguous = next.from === last.to;
  if (contiguous) {
    if (last.state === next.state) {
      last.to = next.to;
      return;
    }
    if (duration < MIN_INTERVAL_MS) {
      last.to = next.to;
      return;
    }
    if (last.to - last.from < MIN_INTERVAL_MS) {
      last.state = next.state;
      last.to = next.to;
      if (intervals.length >= 2) {
        const prev = intervals[intervals.length - 2]!;
        if (prev.to === last.from && prev.state === last.state) {
          prev.to = last.to;
          intervals.pop();
        }
      }
      return;
    }
  }
  if (intervals.length >= MAX_INTERVALS_PER_DAY) {
    last.to = Math.min(dayEnd, last.to + duration);
    return;
  }
  intervals.push({ state: next.state, from: next.from, to: next.to });
}

/** O agente naquele dia; criado se ainda não há nada dele. */
function agentOfDay(store: Map<string, StoredDay>, dayKey: string, agentId: string, meta: Meta): StoredAgent {
  const { alias, folder, owner } = meta;
  let day = store.get(dayKey);
  if (!day) {
    day = { day: dayKey, agents: [] };
    store.set(dayKey, day);
  }
  let agent = day.agents.find((entry) => entry.agentId === agentId);
  if (!agent) {
    agent = { agentId, alias, folder, ...(owner ? { owner } : {}), intervals: [] };
    day.agents.push(agent);
  } else {
    if (alias !== "") agent.alias = alias;
    if (folder !== "") agent.folder = folder;
    if (owner) agent.owner = owner;
  }
  return agent;
}

function addIntervalToDay(store: Map<string, StoredDay>, dayKey: string, agentId: string, meta: Meta, interval: AgentHistoryInterval, dayEnd: number): void {
  appendInterval(agentOfDay(store, dayKey, agentId, meta).intervals, interval, dayEnd);
}

/** Corta um período [from, to] nas meias-noites locais e grava cada pedaço no dia certo. */
function addSpan(
  store: Map<string, StoredDay>,
  agentId: string,
  meta: Meta,
  state: "working" | "idle",
  from: number,
  to: number,
  allowZero: boolean,
): void {
  if (to < from) return;
  if (to === from) {
    if (!allowZero) return;
    const dayKey = formatLocalDay(from);
    addIntervalToDay(store, dayKey, agentId, meta, { state, from, to }, nextLocalMidnight(from));
    return;
  }
  let cursor = from;
  while (cursor < to) {
    const midnight = nextLocalMidnight(cursor);
    const end = Math.min(to, midnight);
    addIntervalToDay(store, formatLocalDay(cursor), agentId, meta, { state, from: cursor, to: end }, midnight);
    cursor = end;
  }
}

function cloneDay(day: StoredDay): StoredDay {
  return {
    day: day.day,
    agents: day.agents.map((agent) => ({
      agentId: agent.agentId,
      alias: agent.alias,
      folder: agent.folder,
      ...(agent.owner ? { owner: { ...agent.owner } } : {}),
      intervals: agent.intervals.map((interval) => ({ ...interval })),
      ...marksOf(agent),
    })),
  };
}

/** As linhas e o uso, que a cópia só lê. */
function marksOf({ lines, uses, people }: Pick<StoredAgent, "lines" | "uses" | "people">): Pick<StoredAgent, "lines" | "uses" | "people"> {
  return { ...(lines ? { lines } : {}), ...(uses ? { uses } : {}), ...(people ? { people } : {}) };
}

/** Os períodos como a página os vê, cada um com as linhas e as pessoas dele (#172); `before` é o mesmo agente no dia anterior. */
function markedIntervals(agent: StoredAgent, before?: StoredAgent): AgentHistoryInterval[] {
  const intervals: AgentHistoryInterval[] = agent.intervals.map(({ state, from, to }) => ({ state, from, to }));
  const working = intervals.filter((interval) => interval.state === "working");
  for (const { at, added, removed, together } of agent.lines ?? []) {
    // O período que terminou ali; se ele se juntou a outro ou sumiu no limite do dia, o mais perto.
    const interval = working.findLast((other) => other.from < at) ?? working[0];
    if (!interval) continue;
    const sum = interval.lines ?? { added: 0, removed: 0 };
    interval.lines = { added: sum.added + added, removed: sum.removed + removed, ...(together || sum.together ? { together: true } : {}) };
  }
  // Quem digitou segundos antes da meia-noite aparece no trabalho que começou depois dela.
  const late = (before?.uses ?? []).filter(({ at }) => nextLocalMidnight(at) - at <= USE_BEFORE_MS);
  for (const { at, userId } of [...late, ...(agent.uses ?? [])]) {
    const interval = working.find((other) => other.from <= at && at <= other.to) ?? working.find((other) => other.from > at && other.from - at <= USE_BEFORE_MS);
    const person = agent.people?.[userId] ?? before?.people?.[userId];
    if (!interval || !person || interval.by?.some((other) => other.userId === userId)) continue;
    (interval.by ??= []).push({ userId, ...person });
  }
  return intervals;
}

/** Quem a página pode ver: sem filtro, todos. */
export type OwnerFilter = (owner: HistoryOwner | undefined) => boolean;

/** O dia como a página vê: só os agentes que passam no filtro, sem a conta; `before` é o dia anterior. */
function forPage(day: StoredDay, include?: OwnerFilter, before?: StoredDay): DayHistory {
  return {
    day: day.day,
    agents: day.agents
      .filter((agent) => agent.intervals.length > 0 && (!include || include(agent.owner)))
      .map((agent) => ({ agentId: agent.agentId, alias: agent.alias, folder: agent.folder, intervals: markedIntervals(agent, before?.agents.find((other) => other.agentId === agent.agentId && (!include || include(other.owner)))) })),
  };
}

/**
 * Histórico local dos agentes deste computador (#74): só horários, apelido, pasta, quantas linhas mudaram e quem usou
 * (#172), nunca conteúdo do terminal nem dos arquivos.
 * Fica em `agent-history.json`, com 7 dias (hoje e os 6 anteriores), gravado de forma atômica no máximo a cada 10 s.
 */
export class AgentHistory {
  private readonly store = new Map<string, StoredDay>();
  private readonly open = new Map<string, OpenEntry>();
  private lastDay: string;
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** O arquivo existe mas não deu para ler (EBUSY, EPERM…): antes de gravar por cima, guarda uma cópia. */
  private unreadable = false;
  /** Contas renomeadas (#49): o que ainda chega com o nome antigo é guardado com o novo. */
  private readonly renames: { urls: readonly string[]; from: string; to: string }[] = [];

  constructor(
    private readonly file: string,
    private readonly now: () => number = () => Date.now(),
    private readonly options: AgentHistoryOptions = {},
  ) {
    this.lastDay = formatLocalDay(this.now());
    this.load();
    this.prune();
  }

  /** Registra a mudança de estado de um agente local ("working", "idle" ou "closed"). */
  record(agentId: string, alias: string, folder: string, state: HistoryRecordState, givenOwner?: HistoryOwner): void {
    const at = this.now();
    const owner = givenOwner ? this.renamed(givenOwner) : undefined;
    this.checkDayRollover(at);
    const current = this.open.get(agentId);

    if (state === "closed") {
      if (!current) return;
      this.open.delete(agentId);
      const effectiveAlias = alias || current.alias;
      const effectiveFolder = folder || current.folder;
      if (at > current.from) {
        addSpan(this.store, agentId, { alias: effectiveAlias, folder: effectiveFolder, owner: owner ?? current.owner }, current.state, current.from, at, false);
      }
      this.markDirty(at);
      this.options.onChange?.();
      return;
    }

    const normalized: "working" | "idle" = state === "working" ? "working" : "idle";
    if (!current) {
      this.open.set(agentId, { agentId, alias, folder, ...(owner ? { owner } : {}), state: normalized, from: at });
      this.markDirty(at);
      this.options.onChange?.();
      return;
    }

    const effectiveAlias = alias || current.alias;
    const effectiveFolder = folder || current.folder;
    if (owner) current.owner = owner;
    if (current.state === normalized) {
      if (effectiveAlias === current.alias && effectiveFolder === current.folder) return;
      current.alias = effectiveAlias;
      current.folder = effectiveFolder;
      this.updateStoredMeta(agentId, effectiveAlias, effectiveFolder);
      this.markDirty(at);
      this.options.onChange?.();
      return;
    }

    // Troca de estado: fecha o período anterior (se o relógio não voltou) e abre o novo.
    const meta: Meta = { alias: effectiveAlias, folder: effectiveFolder, ...(current.owner ? { owner: current.owner } : {}) };
    if (at >= current.from) addSpan(this.store, agentId, meta, current.state, current.from, at, false);
    this.open.set(agentId, { agentId, ...meta, state: normalized, from: at });
    this.markDirty(at);
    this.options.onChange?.();
  }

  /** As linhas que mudaram num período que terminou em `at` (#172); a conta sai depois, com o agente já em outra coisa. */
  addLines(agentId: string, at: number, { added, removed, together }: { added: number; removed: number; together: boolean }): void {
    const agent = this.store.get(formatLocalDay(at))?.agents.find((entry) => entry.agentId === agentId);
    if (!agent || (added === 0 && removed === 0)) return;
    const lines = (agent.lines ??= []);
    const last = lines.at(-1);
    if (last && lines.length >= MAX_INTERVALS_PER_DAY) {
      last.added += added;
      last.removed += removed;
      if (together) last.together = true;
    } else lines.push({ at, added, removed, ...(together ? { together: true } : {}) });
    this.changed();
  }

  /** Um colega digitou ou clicou agora (#172). Uma vez por período basta. */
  addUse(agentId: string, { userId, ...person }: HistoryPerson): void {
    const open = this.open.get(agentId);
    if (!open) return;
    const at = this.now();
    this.checkDayRollover(at);
    const agent = agentOfDay(this.store, formatLocalDay(at), agentId, open);
    const uses = (agent.uses ??= []);
    const last = uses.findLast((use) => use.userId === userId);
    if (last && open.state === "working" && last.at >= open.from) return;
    if (uses.length >= MAX_INTERVALS_PER_DAY) return;
    uses.push({ at, userId });
    agent.people = { ...agent.people, [userId]: person };
    this.changed();
  }

  private changed(): void {
    this.markDirty(this.now());
    this.options.onChange?.();
  }

  /** A conta trocou de nome (#49): o histórico dela nesses endereços passa para o nome novo. */
  renameUser(urls: readonly string[], from: string, to: string): void {
    if (from === to) return;
    this.renames.push({ urls: [...urls], from, to });
    let changed = false;
    const apply = (owner: HistoryOwner | undefined) => {
      if (owner && owner.user === from && urls.includes(owner.office)) {
        owner.user = to;
        changed = true;
      }
    };
    for (const day of this.store.values()) for (const agent of day.agents) apply(agent.owner);
    for (const entry of this.open.values()) apply(entry.owner);
    if (!changed) return;
    this.markDirty(this.now());
    this.options.onChange?.();
  }

  /** O dia local pedido (AAAA-MM-DD), com os períodos ainda abertos até `now()`; `include` escolhe as contas. */
  day(day: string, include?: OwnerFilter): DayHistory {
    const at = this.now();
    this.checkDayRollover(at);
    if (day < cutoffDay(at)) return { day, agents: [] };
    // Só o dia pedido é copiado (a página pede a cada mudança de estado).
    const copy = new Map<string, StoredDay>();
    const stored = this.store.get(day);
    if (stored) copy.set(day, cloneDay(stored));
    for (const entry of this.open.values()) addSpan(copy, entry.agentId, entry, entry.state, entry.from, at, true);
    const found = copy.get(day);
    return found && found.agents.length > 0 ? forPage(found, include, this.store.get(dayBefore(day))) : { day, agents: [] };
  }

  /** Os dias com algum agente (das contas de `include`), do mais recente para o mais antigo. */
  days(include?: OwnerFilter): string[] {
    const at = this.now();
    this.checkDayRollover(at);
    return [...this.snapshot(at).values()]
      .filter((day) => forPage(day, include).agents.length > 0)
      .map((day) => day.day)
      .sort()
      .reverse();
  }

  /** Remove dias anteriores aos 7 mantidos (hoje e os 6 anteriores). */
  prune(): void {
    const at = this.now();
    this.lastDay = formatLocalDay(at);
    const cutoff = cutoffDay(at);
    let removed = false;
    for (const [key, entry] of this.store) {
      if (key < cutoff || entry.agents.length === 0) {
        this.store.delete(key);
        removed = true;
      }
    }
    if (removed) {
      this.markDirty(at);
      this.options.onChange?.();
    }
  }

  /** O timer do app: apaga dias velhos e grava só se algo mudou (os períodos abertos vão no `flush` ao fechar). */
  tick(): void {
    this.prune();
    if (!this.dirty) return;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.writeNow(this.now());
  }

  /** Grava imediatamente em disco (usado ao fechar o app) e cancela qualquer gravação adiada. */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty && this.open.size === 0) return;
    this.writeNow(this.now());
  }

  private checkDayRollover(at: number): void {
    const today = formatLocalDay(at);
    if (today !== this.lastDay) this.prune();
  }

  private updateStoredMeta(agentId: string, alias: string, folder: string): void {
    for (const day of this.store.values()) {
      for (const agent of day.agents) {
        if (agent.agentId !== agentId) continue;
        if (alias !== "") agent.alias = alias;
        if (folder !== "") agent.folder = folder;
      }
    }
  }

  /** Fotografia completa dos dias com os períodos abertos fechados em `at` (sem alterar o estado aberto em memória). */
  private snapshot(at: number): Map<string, StoredDay> {
    const copy = new Map<string, StoredDay>();
    for (const [key, day] of this.store) copy.set(key, cloneDay(day));
    for (const entry of this.open.values()) {
      addSpan(copy, entry.agentId, entry, entry.state, entry.from, at, true);
    }
    const cutoff = cutoffDay(at);
    for (const [key, day] of copy) {
      if (key < cutoff || day.agents.length === 0) copy.delete(key);
    }
    return copy;
  }

  private markDirty(at: number): void {
    this.dirty = true;
    const elapsed = at - this.lastWriteAt;
    if (elapsed >= WRITE_THROTTLE_MS || elapsed < 0) {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.writeNow(at);
      return;
    }
    if (this.timer === null) {
      const wait = Math.max(1, WRITE_THROTTLE_MS - elapsed);
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.dirty) this.writeNow(this.now());
      }, wait);
      this.timer.unref?.();
    }
  }

  private renamed(owner: HistoryOwner): HistoryOwner {
    let user = owner.user;
    for (const rename of this.renames) if (user === rename.from && rename.urls.includes(owner.office)) user = rename.to;
    return user === owner.user ? owner : { ...owner, user };
  }

  private writeNow(at: number): void {
    if (this.unreadable) {
      // Não deu para ler ao abrir: o arquivo bom não pode ser trocado por um quase vazio sem cópia.
      try {
        copyFileSync(this.file, `${this.file}.bak`);
        this.options.log?.(`${basename(this.file)} não pôde ser lido ao abrir; copiado para ${this.file}.bak antes de gravar`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          this.options.log?.(`não consegui copiar o ${basename(this.file)} (${error instanceof Error ? error.message : String(error)}); gravo depois`);
          return;
        }
      }
      this.unreadable = false;
    }
    const snapshot = this.snapshot(at);
    const days: Record<string, StoredDay> = {};
    for (const key of [...snapshot.keys()].sort()) {
      days[key] = snapshot.get(key)!;
    }
    try {
      writeFileAtomic(this.file, JSON.stringify({ version: 1, days }));
      this.lastWriteAt = at;
      this.dirty = false;
    } catch (error) {
      this.options.log?.(`não consegui gravar o ${basename(this.file)} (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  /** Lê o arquivo salvo; corrompido ou versão desconhecida começa vazio e guarda uma cópia `.bak`. */
  private load(): void {
    let raw: string;
    try {
      raw = this.options.readFile ? this.options.readFile(this.file) : readFileSync(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      this.unreadable = true;
      this.options.log?.(`não consegui ler o ${basename(this.file)} (${error instanceof Error ? error.message : String(error)}); começando histórico vazio`);
      return;
    }
    try {
      const parsed = HistoryFileSchema.parse(JSON.parse(raw));
      for (const [key, day] of Object.entries(parsed.days)) {
        const agents: StoredAgent[] = [];
        for (const agent of day.agents) {
          const valid = agent.intervals.filter((interval) => interval.to >= interval.from);
          if (valid.length > 0) {
            const owner = agent.owner ? { office: agent.owner.office, user: agent.owner.user, ...(agent.owner.pin !== undefined ? { pin: agent.owner.pin } : {}) } : undefined;
            agents.push({ agentId: agent.agentId, alias: agent.alias, folder: agent.folder, ...(owner ? { owner } : {}), intervals: valid, ...marksOf(agent) });
          }
        }
        if (agents.length > 0) this.store.set(key, { day: key, agents });
      }
    } catch (error) {
      this.keepBackup(error instanceof Error ? error.message : String(error));
      this.store.clear();
    }
  }

  private keepBackup(reason: string): void {
    const backup = `${this.file}.bak`;
    try {
      copyFileSync(this.file, backup);
      this.options.log?.(`${basename(this.file)} ilegível (${reason}); copiado para ${backup} e recomeçando vazio`);
    } catch {
      this.options.log?.(`${basename(this.file)} ilegível (${reason}); recomeçando vazio`);
    }
  }
}
