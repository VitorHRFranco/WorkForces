import { mergeStats, type OfficeStatsSent, type StatTotals } from "@workforces/protocol";
import { localDayKey, recentDays } from "./history-format";

const HOUR_MS = 3_600_000;

export const STATS_PERIODS = ["today", "week", "all"] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];

export interface StatsView extends Record<StatsPeriod, StatTotals> {
  /** Os 7 dias, do mais antigo até hoje, com o tempo de trabalho dos agentes em cada um. */
  days: { day: string; agentMs: number }[];
}

/** Os números que o servidor mandou (#176), somados nos dias do fuso de quem olha. */
export function statsView({ hours, older }: OfficeStatsSent, now: number): StatsView {
  const byDay = new Map<string, StatTotals>();
  let all = older;
  for (const { hour, values } of hours) {
    const day = localDayKey(hour * HOUR_MS);
    byDay.set(day, mergeStats(byDay.get(day) ?? {}, values));
    all = mergeStats(all, values);
  }
  const week = recentDays(now).reverse();
  return {
    today: byDay.get(localDayKey(now)) ?? {},
    week: week.reduce<StatTotals>((sum, day) => mergeStats(sum, byDay.get(day) ?? {}), {}),
    all,
    days: week.map((day) => ({ day, agentMs: byDay.get(day)?.agentMs ?? 0 })),
  };
}
