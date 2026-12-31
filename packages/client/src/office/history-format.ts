import type { AgentHistoryInterval, DayHistory, HistoryLines, HistoryPerson } from "@workforces/protocol";
import { lang, t } from "../i18n";

export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

export interface TimelineSegment {
  left: number;
  width: number;
  state: "working" | "idle";
}

export type HistoryEventKind = "called" | "worked" | "idle" | "closed";

export interface HistoryEvent {
  kind: HistoryEventKind;
  from: number;
  to?: number;
  /** Só no "Trabalhou" (#172). */
  lines?: HistoryLines | undefined;
  by?: HistoryPerson[] | undefined;
}

/** Soma o tempo em milissegundos em que um agente esteve `working`. */
export function agentWorking(intervals: readonly AgentHistoryInterval[]): number {
  let total = 0;
  for (const interval of intervals) {
    if (interval.state === "working" && interval.to > interval.from) {
      total += interval.to - interval.from;
    }
  }
  return total;
}

/** As linhas mudadas pelo agente no dia (#172); null: nenhum período tem número. */
export function agentLines(intervals: readonly AgentHistoryInterval[]): HistoryLines | null {
  const all = intervals.flatMap(({ lines }) => lines ?? []);
  if (all.length === 0) return null;
  return all.reduce((total, lines) => ({ added: total.added + lines.added, removed: total.removed + lines.removed }), { added: 0, removed: 0 });
}

/** "+1.234" e "−56", com o sinal de menos de verdade. */
export function linesText({ added, removed }: HistoryLines): { added: string; removed: string } {
  const number = new Intl.NumberFormat(lang());
  return { added: `+${number.format(added)}`, removed: `\u2212${number.format(removed)}` };
}

/** Soma o tempo trabalhando de todos os agentes no dia (ignora `idle`). */
export function totalWorking(day: DayHistory): number {
  let total = 0;
  for (const agent of day.agents) total += agentWorking(agent.intervals);
  return total;
}

/** Rótulo legível de duração no idioma atual ("4 h 20 min", "35 min", "menos de 1 min"). */
export function durationLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t("history.duration.minutes", { m: 0 });
  if (ms < MINUTE_MS) return t("history.duration.lessThanMin");
  const totalMinutes = Math.floor(ms / MINUTE_MS);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return t("history.duration.minutes", { m: minutes });
  if (minutes === 0) return t("history.duration.hours", { h: hours });
  return t("history.duration.hoursMinutes", { h: hours, m: minutes });
}

/** Segmentos da linha do tempo em porcentagem do dia (0 h a 24 h). */
export function timelineSegments(
  intervals: readonly AgentHistoryInterval[],
  dayStart: number,
  dayEnd: number = dayStart + DAY_MS,
): TimelineSegment[] {
  const span = dayEnd - dayStart;
  if (span <= 0) return [];
  const segments: TimelineSegment[] = [];
  for (const interval of intervals) {
    if (interval.to <= interval.from) continue;
    const start = Math.max(dayStart, interval.from);
    const end = Math.min(dayEnd, interval.to);
    if (end <= start) continue;
    segments.push({
      left: ((start - dayStart) / span) * 100,
      width: ((end - start) / span) * 100,
      state: interval.state,
    });
  }
  return segments;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Chave AAAA-MM-DD do dia local de `at`. */
export function localDayKey(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Meia-noite local (em ms) de um dia AAAA-MM-DD. */
export function parseDayStart(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!, 0, 0, 0, 0).getTime();
}

/** Meia-noite local do dia seguinte a `day`. */
export function parseDayEnd(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d! + 1, 0, 0, 0, 0).getTime();
}

/** Hoje e os `count - 1` dias anteriores no calendário local (padrão: 7 dias). */
export function recentDays(now: number = Date.now(), count = 7): string[] {
  const base = new Date(now);
  const days: string[] = [];
  for (let offset = 0; offset < count; offset++) {
    days.push(localDayKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset).getTime()));
  }
  return days;
}

/** Hora no formato local via `Intl.DateTimeFormat`. */
export function formatTime(at: number): string {
  return new Intl.DateTimeFormat(lang(), { hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

/** Rótulo de um dia no seletor ("Hoje", "Ontem" ou dia curto no formato local). */
export function formatDayLabel(day: string, today: string): string {
  if (day === today) return t("history.today");
  const start = parseDayStart(today);
  const yesterday = localDayKey(new Date(new Date(start).getFullYear(), new Date(start).getMonth(), new Date(start).getDate() - 1).getTime());
  if (day === yesterday) return t("history.yesterday");
  return new Intl.DateTimeFormat(lang(), { weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(parseDayStart(day)));
}

/**
 * Lista de eventos do agente no dia: chamado, trabalhou, parado e terminou (se não estiver aberto agora). Com `bounds`, um
 * período que começa à meia-noite ou termina na meia-noite seguinte veio do dia vizinho: ali não há chamado nem terminou.
 */
export function agentEvents(intervals: readonly AgentHistoryInterval[], isOpen: boolean, bounds?: { dayStart: number; dayEnd: number }): HistoryEvent[] {
  if (intervals.length === 0) return [];
  const events: HistoryEvent[] = bounds !== undefined && intervals[0]!.from <= bounds.dayStart ? [] : [{ kind: "called", from: intervals[0]!.from }];
  let previous: AgentHistoryInterval | null = null;
  for (const interval of intervals) {
    // Um buraco entre dois períodos: o agente fechou e foi chamado de novo no mesmo dia.
    if (previous !== null && interval.from > previous.to) events.push({ kind: "closed", from: previous.to }, { kind: "called", from: interval.from });
    previous = interval;
    if (interval.to > interval.from) {
      const { from, to, lines, by } = interval;
      events.push(interval.state === "working" ? { kind: "worked", from, to, lines, by } : { kind: "idle", from, to });
    }
  }
  const lastTo = intervals[intervals.length - 1]!.to;
  if (!isOpen && !(bounds !== undefined && lastTo >= bounds.dayEnd)) {
    events.push({ kind: "closed", from: lastTo });
  }
  return events;
}
