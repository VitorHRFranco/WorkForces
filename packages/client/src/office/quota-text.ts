import { liveQuota, type QuotaAnswer, type QuotaWindow } from "@workforces/protocol";
import { lang, t } from "../i18n";

const HOUR = 60;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

function windowName(minutes: number): string {
  if (minutes === WEEK) return t("quota.week");
  if (minutes === DAY) return t("quota.oneDay");
  if (minutes === HOUR) return t("quota.oneHour");
  if (minutes % DAY === 0) return t("quota.days", { n: minutes / DAY });
  if (minutes % HOUR === 0) return t("quota.hours", { n: minutes / HOUR });
  return t("quota.minutes", { n: minutes });
}

/** Hoje, só a hora; nos próximos dias, o dia da semana e a hora; depois disso, o dia e o mês. */
function resetTime(at: number, now: number): string {
  const date = new Date(at);
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang(), options).format(date);
  const time = format({ hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  // Até seis dias à frente: no sétimo, o dia da semana seria o de hoje.
  midnight.setDate(midnight.getDate() + 7);
  if (at < midnight.getTime()) return `${format({ weekday: "short" })} ${time}`;
  return format({ day: "2-digit", month: "2-digit" });
}

function windowLine({ minutes, left, resetsAt }: QuotaWindow, now: number): string {
  const text = t("quota.left", { window: windowName(minutes), left: Math.round(left) });
  return resetsAt === null ? text : `${text} · ${t("quota.resets", { when: resetTime(resetsAt, now) })}`;
}

/** Um grupo de janelas da cota; o nome só existe quando a IA tem mais de um. */
export interface QuotaRow {
  title: string | null;
  lines: string[];
}

/** O texto da cota (#92), na dica do robô e em "Meus agentes". */
export function quotaRows(answer: QuotaAnswer, now: number): QuotaRow[] {
  if (!answer.quota) return [{ title: null, lines: [t(answer.pending ? "quota.pending" : "quota.none")] }];
  const live = liveQuota(answer.quota, now);
  // Tudo renovou desde a leitura: o número novo está a caminho.
  if (!live) return [{ title: null, lines: [t("quota.reading")] }];
  return live.groups.map((group) => ({
    title: group.name === null ? null : t(group.name === "gemini" ? "quota.geminiModels" : "quota.otherModels"),
    lines: group.windows.map((window) => windowLine(window, now)),
  }));
}

/** Quanto falta para a próxima janela renovar; null se nenhuma diz quando. */
export function nextReset(answer: QuotaAnswer, now: number): number | null {
  const times = answer.quota?.groups.flatMap((group) => group.windows.flatMap(({ resetsAt }) => (resetsAt !== null && resetsAt > now ? [resetsAt - now] : []))) ?? [];
  return times.length === 0 ? null : Math.min(...times);
}

/** Uma resposta mais rápida que isto aparece direto, sem piscar "Lendo a cota…". */
const SHOW_READING_MS = 500;
/** De quanto em quanto tempo perguntar de novo com o mouse parado no robô; o app decide se lê mesmo. */
const ASK_AGAIN_MS = 10_000;

/** A dica do robô: pergunta ao app ao passar o mouse e devolve o que já se sabe, a cada quadro. */
export class QuotaTip {
  private readonly known = new Map<string, { answer: QuotaAnswer | null | undefined; askedAt: number; firstAt: number }>();

  constructor(
    private readonly ask: (agentId: string) => Promise<QuotaAnswer | null>,
    private readonly now: () => number = Date.now,
  ) {}

  /** null: este agente não tem como dizer a cota (está em outro computador ou é de uma versão anterior). */
  text(agentId: string): string | null {
    const now = this.now();
    let entry = this.known.get(agentId);
    if (!entry || now - entry.askedAt >= ASK_AGAIN_MS) {
      const asked = { answer: entry?.answer, askedAt: now, firstAt: entry?.firstAt ?? now };
      entry = asked;
      this.known.set(agentId, asked);
      this.ask(agentId).then(
        (answer) => (asked.answer = answer),
        () => (asked.answer = null),
      );
    }
    if (entry.answer === undefined) return now - entry.firstAt >= SHOW_READING_MS ? t("quota.reading") : null;
    return entry.answer && quotaRows(entry.answer, now).flatMap(({ title, lines }) => (title === null ? lines : [title, ...lines])).join("\n");
  }
}
