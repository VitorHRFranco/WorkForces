import { z } from "zod";
import { itemOf } from "./decor-catalog.js";

// Os números do escritório (#176), que o painel da parede mostra: só totais por hora, nunca de quem nem em que lugar.

/** O servidor conta os números e responde ao `getStats`. */
export const FEATURE_STATS = "stats";

/** É um painel de números, de qualquer moldura? É ele que mostra os números ao clicar. */
export function isStatsPiece(sprite: string): boolean {
  return itemOf(sprite)?.item.id === "dashboard";
}

/** Os que se somam: tempos em milissegundos e contagens. */
export const STAT_SUMS = ["agentMs", "talkMs", "meetingMs", "meetings", "messages", "react:thumbs", "react:heart", "react:laugh", "react:party", "react:coffee"] as const;
/** Os recordes: fica o maior. */
export const STAT_PEAKS = ["people", "agentsAtOnce"] as const;
export type StatKind = (typeof STAT_SUMS)[number] | (typeof STAT_PEAKS)[number];
export const STAT_KINDS: readonly StatKind[] = [...STAT_SUMS, ...STAT_PEAKS];

const Count = z.number().int().min(0);
/** Um número que falta vale zero. */
export const StatTotals = z.object(Object.fromEntries(STAT_KINDS.map((kind) => [kind, Count.optional()])) as Record<StatKind, z.ZodOptional<typeof Count>>);
export type StatTotals = z.infer<typeof StatTotals>;

/** `hour`: horas inteiras desde 1970. Quem olha as junta nos dias do próprio fuso. */
export const StatHour = z.object({ hour: Count, values: StatTotals });
export type StatHour = z.infer<typeof StatHour>;

/** Pede os números. Só vai a um servidor que anunciou `FEATURE_STATS`. */
export const GetStats = z.object({ type: z.literal("getStats") });
/** `since`: quando a conta começou. `hours`: as dos últimos dias; `older`: tudo o que veio antes delas. */
export const OfficeStatsSent = z.object({ type: z.literal("stats"), since: Count, hours: z.array(StatHour), older: StatTotals });
export type OfficeStatsSent = z.infer<typeof OfficeStatsSent>;

const PEAKS: ReadonlySet<string> = new Set(STAT_PEAKS);

/** Um valor novo num número: soma, ou fica o maior quando é um recorde. */
export function addStat(into: StatTotals, kind: StatKind, value: number): void {
  const current = into[kind] ?? 0;
  into[kind] = PEAKS.has(kind) ? Math.max(current, value) : current + value;
}

/** Os dois períodos juntos. */
export function mergeStats(a: StatTotals, b: StatTotals): StatTotals {
  const out: StatTotals = { ...a };
  for (const kind of STAT_KINDS) if (b[kind] !== undefined) addStat(out, kind, b[kind]);
  return out;
}
