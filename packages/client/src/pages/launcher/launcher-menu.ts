import type { HostStatus, OfficeSummary } from "@workforces/protocol";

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

/** O post-it do escritório deste computador no menu: "Criar escritório", "Meu escritório" com o estado, ou nenhum. */
export type MineNote = { kind: "criar" } | { kind: "meu"; line: string };

const HOST_LINE: Record<HostStatus["state"], string> = { on: "● ligado", off: "desligado", starting: "ligando…", stopping: "desligando…" };

/**
 * Enquanto o status do host não chega, nenhum dos dois (para quem hospeda não ver "Criar escritório" por um instante). Se a
 * leitura falhou, "Meu escritório" com o aviso: oferecer "Criar escritório" ali levaria a criar um segundo por engano.
 */
export function mineNote(host: HostStatus | null, failed: boolean): MineNote | null {
  if (host === null) return failed ? { kind: "meu", line: "não consegui ler" } : null;
  return host.created ? { kind: "meu", line: HOST_LINE[host.state] } : { kind: "criar" };
}
