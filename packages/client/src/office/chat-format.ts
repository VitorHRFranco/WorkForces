import { CHAT_FORBIDDEN, CHAT_VISIBLE, LIMITS } from "@workforces/protocol";
import { lang } from "../i18n";

// O que o servidor recusa (controle, separadores de linha, controles bidi) e surrogates soltos viram espaço.
const FORBIDDEN = new RegExp(CHAT_FORBIDDEN.source, "g");
const LONE_SURROGATE = /\p{Cs}/gu;

/** O texto que vai para o servidor: o que ele recusa vira espaço, sem espaços nas pontas, até 1000 caracteres. null = nada a mandar. Só invisíveis também é nada. */
export function chatDraft(text: string): string | null {
  const clean = text
    .replace(FORBIDDEN, " ")
    .replace(LONE_SURROGATE, " ")
    .trim()
    .slice(0, LIMITS.maxChatLength)
    .replace(LONE_SURROGATE, " ") // o corte pode partir um par de surrogates ao meio
    .trim();
  return clean === "" || !CHAT_VISIBLE.test(clean) ? null : clean;
}

/** Hora da mensagem no fuso de quem lê; se for de outro dia, traz também a data curta (#61). */
export function formatChatTime(at: number, now: number = Date.now()): string {
  const date = new Date(at);
  const locale = lang();
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" })} ${time}`;
}

/** Quantas mensagens chegaram depois da última vista (o `id` cresce no servidor). `seenId` null = nenhuma vista ainda: conta todas. */
export function countUnread(messages: readonly { id: number }[], seenId: number | null): number {
  return seenId === null ? messages.length : messages.filter((message) => message.id > seenId).length;
}

/** O número do selo de não lidas, que para em "99+". */
export function unreadLabel(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** Quanto falta até a próxima meia-noite local: o chat parado redesenha as datas na virada do dia (#64). */
export function msUntilNextDay(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() - now;
}
