import { SCHEDULE_TITLE_MAX } from "@workforces/protocol";
import { tr } from "./i18n.js";

/** Limpa texto vindo de outra pessoa antes de pôr numa notificação do sistema: uma linha curta, sem controles nem bidi. */
export function cleanNotificationText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "")).slice(0, max).join("");
}

/**
 * Monta o título da notificação do sistema para um aviso de reunião marcada (#124).
 * Valida o payload vindo da página e limpa o assunto e o nome antes de formatar.
 */
export function formatScheduleNotification(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { kind, title, name, minutes } = payload as Record<string, unknown>;
  if ((kind !== "soon" && kind !== "now" && kind !== "cancelled") || typeof title !== "string") return null;
  const cleanTitle = cleanNotificationText(title, SCHEDULE_TITLE_MAX);
  if (kind === "now") return tr("schedule.now", { title: cleanTitle });
  if (kind === "cancelled") {
    const cleanName = cleanNotificationText(name, 40);
    return tr("schedule.cancelled", { name: cleanName, title: cleanTitle });
  }
  const mins = typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 1 && minutes <= 60 ? minutes : 5;
  return mins === 1 ? tr("schedule.soonOne", { title: cleanTitle }) : tr("schedule.soonMany", { title: cleanTitle, minutes: mins });
}
