import { translate, type Lang } from "@workforces/protocol";
import { lang } from "../i18n";

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;
const MINUTE_MS = 60_000;
const HALF_HOUR_MS = 30 * MINUTE_MS;
const HOUR_MS = 60 * MINUTE_MS;

interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface DstNotice {
  kind: "gap" | "ambiguous";
  time: string;
  zone: string;
}

/** O fuso horário configurado no computador da pessoa. */
export function localTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function wallParts(ms: number, timeZone: string): WallParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: num("year"),
    month: num("month"),
    day: num("day"),
    hour: num("hour") % 24,
    minute: num("minute"),
  };
}

function sameWall(a: WallParts, b: WallParts): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
}

function offsetAt(utcMs: number, timeZone: string): number {
  const rounded = utcMs - (utcMs % MINUTE_MS);
  const w = wallParts(rounded, timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - rounded;
}

function parseWall(day: string, time: string): WallParts | null {
  const dayMatch = DAY_RE.exec(day);
  const timeMatch = TIME_RE.exec(time);
  if (!dayMatch || !timeMatch) return null;
  const year = Number(dayMatch[1]);
  const month = Number(dayMatch[2]);
  const dayNum = Number(dayMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (month < 1 || month > 12 || dayNum < 1 || dayNum > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  // Confere se o dia existe no calendário (ex.: 2026-02-29 e 2026-04-31 viram outra data no Date.UTC).
  const check = new Date(Date.UTC(year, month - 1, dayNum));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== dayNum) return null;
  return { year, month, day: dayNum, hour, minute };
}

/**
 * Converte dia (`AAAA-MM-DD`) e hora (`HH:MM`) no fuso da pessoa para ms UTC (#124).
 * Devolve `null` para data ou hora inválida. Na troca do horário de verão: se a hora acontece duas vezes, escolhe a
 * primeira ocorrência; se a hora não existe (salto para frente), avança para depois do salto (e `dstNotice` avisa a tela).
 */
export function toInstant(day: string, time: string, timeZone: string = localTimeZone()): number | null {
  const wanted = parseWall(day, time);
  if (!wanted) return null;
  const target = Date.UTC(wanted.year, wanted.month - 1, wanted.day, wanted.hour, wanted.minute);
  const c1 = target - offsetAt(target, timeZone);
  const c2 = target - offsetAt(c1, timeZone);
  const candidates = [c1, c2, target - offsetAt(c2 - HOUR_MS, timeZone), target - offsetAt(c2 + HOUR_MS, timeZone)];
  const matches = candidates.filter((ms) => sameWall(wallParts(ms, timeZone), wanted));
  if (matches.length > 0) return Math.min(...matches);
  // Hora inexistente na troca do horário de verão: escolhe o instante após o salto, nunca volta no relógio.
  return Math.max(c1, c2);
}

/** Deslocamento curto do fuso naquele instante (ex.: "GMT-3", "GMT-4"). */
export function zoneShortOffset(at: number, language: Lang = lang(), timeZone: string = localTimeZone()): string {
  const parts = new Intl.DateTimeFormat(language, { timeZone, timeZoneName: "shortOffset" }).formatToParts(new Date(at));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}

/** Rótulo do fuso para exibir ao lado do campo de hora (ex.: "America/Sao_Paulo (GMT-3)"). */
export function timeZoneLabel(at: number, language: Lang = lang(), timeZone: string = localTimeZone()): string {
  const offset = zoneShortOffset(at, language, timeZone);
  return offset === timeZone ? timeZone : `${timeZone} (${offset})`;
}

/** Formata a hora de um instante no idioma e fuso pedidos (ex.: "15:00" em pt-BR, "3:00 PM" em en). */
export function formatClock(at: number, language: Lang = lang(), timeZone: string = localTimeZone()): string {
  return new Intl.DateTimeFormat(language, {
    timeZone,
    hour: language === "pt-BR" ? "2-digit" : "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}

/**
 * Confere se o instante calculado por `toInstant` caiu numa troca do horário de verão (#124):
 * - `"gap"`: a hora digitada não existe e virou outra (mostramos a hora que será gravada);
 * - `"ambiguous"`: a hora acontece duas vezes no dia (mostramos a hora com o deslocamento do fuso).
 */
export function dstNotice(day: string, time: string, instant: number, language: Lang = lang(), timeZone: string = localTimeZone()): DstNotice | null {
  const wanted = parseWall(day, time);
  if (!wanted) return null;
  const actual = wallParts(instant, timeZone);
  const formatted = formatClock(instant, language, timeZone);
  const zone = zoneShortOffset(instant, language, timeZone);
  if (!sameWall(actual, wanted)) return { kind: "gap", time: formatted, zone };
  for (const delta of [-HOUR_MS, HOUR_MS, -HALF_HOUR_MS, HALF_HOUR_MS]) {
    if (sameWall(wallParts(instant + delta, timeZone), wanted)) return { kind: "ambiguous", time: formatted, zone };
  }
  return null;
}

/** Texto curto de quando é a reunião no fuso e idioma de quem vê ("hoje às 15:00", "amanhã às 09:30", "sex., 02/01, às 14:00"). */
export function whenText(startsAt: number, now: number, language: Lang = lang(), timeZone: string = localTimeZone()): string {
  const start = wallParts(startsAt, timeZone);
  const today = wallParts(now, timeZone);
  const time = formatClock(startsAt, language, timeZone);
  const dayKey = (w: Pick<WallParts, "year" | "month" | "day">) => `${w.year}-${pad2(w.month)}-${pad2(w.day)}`;
  const startDay = dayKey(start);
  if (startDay === dayKey(today)) return translate(language, "schedule.whenToday", { time });
  const tomorrowUtc = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  const tomorrowDay = `${tomorrowUtc.getUTCFullYear()}-${pad2(tomorrowUtc.getUTCMonth() + 1)}-${pad2(tomorrowUtc.getUTCDate())}`;
  if (startDay === tomorrowDay) return translate(language, "schedule.whenTomorrow", { time });
  const date = new Intl.DateTimeFormat(language, { timeZone, weekday: "short", day: "numeric", month: "numeric" }).format(new Date(startsAt));
  return translate(language, "schedule.whenOther", { date, time });
}

/** Quantos minutos faltam para a reunião começar (sempre pelo menos 1, para o lembrete `soon`). */
export function minutesUntil(startsAt: number, now: number): number {
  return Math.max(1, Math.ceil((startsAt - now) / MINUTE_MS));
}

/** Valores iniciais úteis para o formulário: próxima meia hora cheia com ao menos 5 min de folga. */
export function defaultDraft(now: number, timeZone: string = localTimeZone()): { day: string; time: string } {
  const next = Math.ceil((now + 5 * MINUTE_MS) / HALF_HOUR_MS) * HALF_HOUR_MS;
  const w = wallParts(next, timeZone);
  return {
    day: `${w.year}-${pad2(w.month)}-${pad2(w.day)}`,
    time: `${pad2(w.hour)}:${pad2(w.minute)}`,
  };
}
