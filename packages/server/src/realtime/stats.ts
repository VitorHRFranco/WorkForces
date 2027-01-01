import { addStat, STAT_KINDS, VOICE, type OfficeStatsSent, type Reaction, type StatKind, type StatTotals } from "@workforces/protocol";
import type { Db } from "../db.js";

const HOUR_MS = 3_600_000;
/** Mais que isto entre duas contas: o computador dormiu ou o relógio pulou, e o tempo no meio não vale. */
const MAX_GAP_MS = 120_000;
/** Uma pausa até aqui ainda é a mesma conversa. */
const TALK_PAUSE_MS = 10_000;
/** As horas guardadas uma a uma: os 7 dias do painel, em qualquer fuso. As de antes viram um total só. */
export const STATS_KEEP_HOURS = 8 * 24;
/** No banco, a "hora" do total de antes e do começo da conta. */
const OLDER = 0;
const SINCE = "since";

const KINDS: ReadonlySet<string> = new Set(STAT_KINDS);

/**
 * Os números do escritório (#176): quanto os agentes trabalharam, quanto se conversou e outros, somados por hora. Nada diz de
 * quem é nem em que sala ou mesa foi. `tick` é chamado a cada poucos segundos, e é ele que grava.
 */
export class OfficeStats {
  private readonly hours = new Map<number, StatTotals>();
  private readonly older: StatTotals = {};
  private readonly since: number;
  private readonly dirty = new Set<number>();
  private working = 0;
  private online = 0;
  private open = 0;
  /** Até quando o tempo já foi somado. */
  private at: number;
  private lastSpoke: number | null = null;
  /** O disco que falha várias vezes seguidas aparece uma vez no log. */
  private saveFailed = false;

  constructor(
    private readonly db: Db,
    private readonly now: () => number,
    private readonly log: (message: string) => void,
  ) {
    this.at = now();
    let since: number | null = null;
    for (const { hour, kind, value } of db.prepare("select hour, kind, value from office_stats order by hour").all() as { hour: number; kind: string; value: number }[]) {
      if (hour === OLDER && kind === SINCE) since = value;
      else if (KINDS.has(kind)) addStat(hour === OLDER ? this.older : this.hour(hour), kind as StatKind, value);
    }
    this.since = since ?? this.at;
    if (since === null) db.prepare("insert into office_stats (hour, kind, value) values (?, ?, ?)").run(OLDER, SINCE, this.since);
  }

  /** Quantos agentes estão trabalhando agora. */
  agents(working: number): void {
    this.advance();
    this.working = working;
    if (working > 0) this.add("agentsAtOnce", working);
  }

  /** Quantas pessoas estão no escritório agora. */
  people(online: number): void {
    this.advance();
    this.online = online;
    if (online > 0) this.add("people", online);
  }

  /** Quantas reuniões estão abertas agora. */
  meetings(open: number): void {
    this.advance();
    if (open > this.open) this.add("meetings", open - this.open);
    this.open = open;
  }

  /** Um pacote de voz que alguém ouviu. Conversas ao mesmo tempo contam uma vez só. */
  spoke(): void {
    const now = this.now();
    const gap = this.lastSpoke === null ? Infinity : now - this.lastSpoke;
    this.lastSpoke = now;
    if (gap >= 0 && gap <= TALK_PAUSE_MS) this.spread(now - gap, now, (ms) => [["talkMs", ms]]);
    else this.add("talkMs", VOICE.frameMs);
  }

  message(): void {
    this.add("messages", 1);
  }

  reacted(reaction: Reaction): void {
    this.add(`react:${reaction}`, 1);
  }

  /** Soma o tempo desde a última conta e grava o que mudou. */
  tick(): void {
    this.advance();
    this.retire();
    this.save();
  }

  read(): Omit<OfficeStatsSent, "type"> {
    this.advance();
    const hours = [...this.hours].sort(([a], [b]) => a - b).map(([hour, values]) => ({ hour, values: { ...values } }));
    return { since: this.since, hours, older: { ...this.older } };
  }

  private hour(hour: number): StatTotals {
    let values = this.hours.get(hour);
    if (!values) this.hours.set(hour, (values = {}));
    return values;
  }

  private add(kind: StatKind, value: number, at = this.now()): void {
    if (value <= 0) return;
    const hour = Math.floor(at / HOUR_MS);
    const values = this.hour(hour);
    const before = values[kind];
    addStat(values, kind, value);
    if (values[kind] !== before) this.dirty.add(hour);
  }

  /** Divide o intervalo pelas horas em que ele cai. */
  private spread(from: number, to: number, values: (ms: number) => [StatKind, number][]): void {
    for (let start = from; start < to; ) {
      const end = Math.min(to, (Math.floor(start / HOUR_MS) + 1) * HOUR_MS);
      for (const [kind, value] of values(end - start)) this.add(kind, value, start);
      start = end;
    }
  }

  private advance(): void {
    const from = this.at;
    const to = this.now();
    this.at = to;
    if (to <= from || to - from > MAX_GAP_MS) return;
    this.spread(from, to, (ms) => [
      ["agentMs", this.working * ms],
      ["meetingMs", this.open * ms],
      // Quem continua de uma hora para a outra vale nas duas.
      ["agentsAtOnce", this.working],
      ["people", this.online],
    ]);
  }

  /** As horas que passaram do prazo entram no total de antes. */
  private retire(): void {
    const first = Math.floor(this.now() / HOUR_MS) - STATS_KEEP_HOURS;
    for (const [hour, values] of [...this.hours]) {
      if (hour >= first) continue;
      for (const kind of STAT_KINDS) if (values[kind] !== undefined) addStat(this.older, kind, values[kind]);
      this.hours.delete(hour);
      this.dirty.add(hour).add(OLDER);
    }
  }

  private save(): void {
    if (this.dirty.size === 0) return;
    try {
      const put = this.db.prepare("insert into office_stats (hour, kind, value) values (?, ?, ?) on conflict (hour, kind) do update set value = excluded.value");
      const drop = this.db.prepare("delete from office_stats where hour = ?");
      this.db.transaction(() => {
        for (const hour of this.dirty) {
          const values = hour === OLDER ? this.older : this.hours.get(hour);
          if (!values) drop.run(hour);
          else for (const kind of STAT_KINDS) if (values[kind] !== undefined) put.run(hour, kind, values[kind]);
        }
      })();
      this.dirty.clear();
      this.saveFailed = false;
    } catch (error) {
      if (!this.saveFailed) this.log(`could not save the office numbers: ${error instanceof Error ? error.message : String(error)}`);
      this.saveFailed = true;
    }
  }
}
