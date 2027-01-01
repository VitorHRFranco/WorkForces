import type { Focus } from "@workforces/protocol";
import { lang, t } from "../i18n";
import { formatTime } from "./history-format";

const MINUTE_MS = 60_000;

/** Os tempos que dá para escolher (#177), em minutos; null = sem limite. */
export const FOCUS_MINUTES = [25, 50, null] as const;

/** O foco que começa agora, pelo relógio deste computador. */
export function focusUntil(minutes: number | null, now: number): Focus {
  return { until: minutes === null ? null : now + minutes * MINUTE_MS };
}

/** O tempo acabou? Pela hora, e não por uma contagem: um computador que dormiu passa do fim sem contar. */
export function focusOver(focus: Focus | null, now: number): boolean {
  return focus !== null && focus.until !== null && now >= focus.until;
}

/** "faltam 18 min", para quem está em foco. */
export function focusLeft({ until }: Focus, now: number): string {
  if (until === null) return t("focus.leftNone");
  const minutes = Math.max(1, Math.ceil((until - now) / MINUTE_MS));
  return minutes === 1 ? t("focus.leftOne") : t("focus.leftMany", { count: minutes });
}

/** "15h10" em português; nos outros idiomas, a hora no formato local. */
export function focusClock(at: number): string {
  if (lang() !== "pt-BR") return formatTime(at);
  const date = new Date(at);
  return `${date.getHours()}h${String(date.getMinutes()).padStart(2, "0")}`;
}

/** A plaquinha no mapa: "em foco até 15h10". */
export function focusTag({ until }: Focus): string {
  return until === null ? t("focus.tag") : t("focus.tagUntil", { time: focusClock(until) });
}

/** O status por extenso, como em "N online": "Em foco até 15h10". */
export function focusStatus({ until }: Focus): string {
  return until === null ? t("status.focus") : t("status.focusUntil", { time: focusClock(until) });
}

/** A resposta a quem tentou chamar alguém Ocupado: em foco, diz até quando. */
export function unreachableText(kind: "nudge" | "meeting", name: string, focus: Focus | undefined): string {
  if (!focus) return t(`${kind}.busy`, { name });
  return focus.until === null ? t(`${kind}.focus`, { name }) : t(`${kind}.focusUntil`, { name, time: focusClock(focus.until) });
}

/** Onde fica anotado que a mesa está fechada só por causa do foco: a anotação sobrevive ao app fechado. */
export interface DeskNote {
  get(): boolean;
  set(on: boolean): void;
}

/** A anotação neste computador, uma por escritório. Sem onde guardar, a mesa só não volta sozinha depois de fechar o app. */
export function deskNote(office: string): DeskNote {
  const key = `wf-focus-desk:${office}`;
  return {
    get: () => {
      try {
        return localStorage.getItem(key) !== null;
      } catch {
        return false;
      }
    },
    set: (on) => {
      try {
        if (on) localStorage.setItem(key, "1");
        else localStorage.removeItem(key);
      } catch {
        // Armazenamento indisponível.
      }
    },
  };
}

/** A mesa durante o foco (#177): fecha no começo e volta a abrir no fim, se foi o foco que a fechou. */
export class FocusDesk {
  private closedByFocus = false;
  private note: DeskNote | null = null;

  /** `send` abre ou fecha a própria mesa; false = não saiu (reconectando). */
  constructor(private readonly send: (closed: boolean) => boolean) {}

  /** A anotação deste escritório, lida antes de entrar. */
  load(note: DeskNote): void {
    this.note = note;
    if (note.get()) this.closedByFocus = true;
  }

  /** Sem mesa, ou com ela já fechada, não há o que fechar. */
  start(desk: { closed: boolean } | undefined): void {
    if (!desk || desk.closed) return;
    this.mark(true);
    this.send(true);
  }

  /** A pessoa abriu ou fechou a mesa à mão: vale a escolha dela. */
  touched(): void {
    this.mark(false);
  }

  end(): void {
    if (this.closedByFocus && this.send(false)) this.mark(false);
  }

  /** Entrou, ou a conexão voltou: o que não chegou ao servidor vai agora. */
  welcome(focusing: boolean): void {
    if (!this.closedByFocus) return;
    if (focusing) this.send(true);
    else this.end();
  }

  private mark(on: boolean): void {
    this.closedByFocus = on;
    this.note?.set(on);
  }
}
