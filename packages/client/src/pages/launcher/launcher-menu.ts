import type { OfficeSummary } from "@workforces/protocol";

/** O menu da tela inicial (spec 9): o normal ou o da primeira vez, e qual escritório o "Continuar" abre. */
export interface LauncherMenu {
  mode: "normal" | "primeira";
  continueId: string | null;
  /** Quantos escritórios de fora estão salvos (o deste computador fica em "Meu escritório"). */
  savedCount: number;
}

/**
 * "Primeira vez" só quando não há nenhum escritório salvo nem configurado neste computador (`hasHost` vem do status do host,
 * não da lista: o host pode existir sem entrada salva). O "Continuar" abre o último usado de fora, ou o primeiro de fora;
 * nunca o deste computador, que tem o "Ligar e entrar" em Meu escritório.
 */
export function launcherMenu(offices: readonly OfficeSummary[], opts: { hasHost?: boolean } = {}): LauncherMenu {
  const outside = offices.filter((office) => !office.hosted);
  const mode = offices.length === 0 && opts.hasHost !== true ? "primeira" : "normal";
  const continueId = (outside.find((office) => office.lastUsed) ?? outside[0])?.id ?? null;
  return { mode, continueId, savedCount: outside.length };
}

/** Se um escritório de fora responde: conferindo, no ar ou fora do ar. */
export type Reach = "checking" | "up" | "down";

const reachText: Record<Reach, string> = { checking: "conferindo…", up: "no ar", down: "fora do ar" };

/** A dica de trocar o endereço só vale para escritório com pino: sem ele, o app não deixa trocar. */
export const reachLine = (reach: Reach, pinned: boolean): string =>
  reach === "down" && pinned ? `${reachText.down} · se o endereço mudou, use "Trocar endereço"` : reachText[reach];
