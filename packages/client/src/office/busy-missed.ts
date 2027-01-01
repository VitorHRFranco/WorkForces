import { t } from "../i18n";

/** O que chegou durante o modo Ocupado (#106) ou o foco (#177), contado em silêncio e mostrado na volta. */
export class BusyMissed {
  private mentions = 0;
  private privates = 0;

  mention(): void {
    this.mentions++;
  }

  privateMessage(): void {
    this.privates++;
  }

  /** Devolve a conta e recomeça do zero. */
  take(): { mentions: number; privates: number } {
    const taken = { mentions: this.mentions, privates: this.privates };
    this.mentions = 0;
    this.privates = 0;
    return taken;
  }
}

/**
 * "Enquanto você estava ocupado: 2 menções e 1 mensagem privada"; null se não chegou nada. No fim do tempo do foco (`timeUp`),
 * o aviso existe mesmo assim, para a pessoa saber que acabou.
 */
export function missedText({ mentions, privates }: { mentions: number; privates: number }, after: "busy" | "focus" | "timeUp" = "busy"): string | null {
  const items: string[] = [];
  if (mentions > 0) items.push(mentions === 1 ? t("busy.mentionsOne") : t("busy.mentionsMany", { count: mentions }));
  if (privates > 0) items.push(privates === 1 ? t("busy.privatesOne") : t("busy.privatesMany", { count: privates }));
  if (items.length === 0) return after === "timeUp" ? t("focus.over") : null;
  return t(after === "busy" ? "busy.missed" : after === "focus" ? "focus.missed" : "focus.overMissed", { items: items.length === 2 ? t("busy.and", { a: items[0]!, b: items[1]! }) : items[0]! });
}
