import type { HostStatus, MapVia, Occupancy, OfficeSummary } from "@workforces/protocol";
import { hostOf } from "../../address";
import { t } from "../../i18n";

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

const reachKey = { checking: "launcher.reach.checking", up: "launcher.reach.up", down: "launcher.reach.down" } as const;

/** A dica de trocar o endereço só vale para escritório com pino: sem ele, o app não deixa trocar. */
export const reachLine = (reach: Reach, pinned: boolean): string =>
  reach === "down" && pinned ? t("launcher.reach.downChange") : t(reachKey[reach]);

/** "2 online · 6/8 mesas" (#70). */
/** Sem o número de pessoas online (quem não tem conta no escritório, #70), só as mesas. */
export const occupancyLine = (o: Occupancy): string =>
  o.online === undefined
    ? t("launcher.occupancyDesks", { taken: o.desksTaken, total: o.desksTotal })
    : t("launcher.occupancy", { online: o.online, taken: o.desksTaken, total: o.desksTotal });

/** O post-it do escritório deste computador no menu: "Criar escritório", "Meu escritório" com o estado, ou nenhum. */
export type MineNote = { kind: "criar" } | { kind: "meu"; line: string };

const HOST_LINE = { on: "launcher.mine.on", off: "launcher.mine.off", starting: "launcher.mine.starting", stopping: "launcher.mine.stopping" } as const;

/**
 * Enquanto o status do host não chega, nenhum dos dois (para quem hospeda não ver "Criar escritório" por um instante). Se a
 * leitura falhou, "Meu escritório" com o aviso: oferecer "Criar escritório" ali levaria a criar um segundo por engano.
 */
export function mineNote(host: HostStatus | null, failed: boolean): MineNote | null {
  if (host === null) return failed ? { kind: "meu", line: t("launcher.mine.unreadable") } : null;
  if (!host.created) return { kind: "criar" };
  // O que pede atenção vem antes do estado: quem não abre "Meu escritório" ficaria sem saber.
  if (host.error) return { kind: "meu", line: t("launcher.mine.error") };
  if (host.addressChanged) return { kind: "meu", line: t("launcher.mine.addressChanged") };
  return { kind: "meu", line: t(HOST_LINE[host.state]) };
}

/** O nome embaixo da personagem: o do último escritório usado; se ele foi esquecido, o do escritório do "Continuar". */
export function stageName(offices: readonly OfficeSummary[], continueId: string | null): string | null {
  const office = offices.find((entry) => entry.lastUsed) ?? offices.find((entry) => entry.id === continueId);
  return office?.userName ?? null;
}

/** Os protocolos têm o mesmo nome nos dois idiomas. */
const VIA_NAMES: Record<MapVia, string> = { upnp: "UPnP", pcp: "PCP", "nat-pmp": "NAT-PMP" };

/**
 * A faixa de informações de Meu escritório com ele ligado (#40): por onde os convidados entram e, na WAN, o que o roteador
 * fez. Uma linha cada, sem ensinar nada de rede. Desligado, nenhuma.
 */
export function mineInfo(host: HostStatus): string[] {
  if (host.state !== "on" || !host.settings || !host.inviteOrigin) return [];
  const port = host.settings.port;
  const wan = host.wan;
  const password = host.settings.hasOfficePassword ? [t("host.passwordOn")] : [];
  if (host.settings.mode === "lan" || !wan) return [t("host.guestsJoinAt", { address: hostOf(host.inviteOrigin) }), ...password];
  // Atrás de CGNAT o roteador informa um IP, só que não público: a linha diz isso, e não que ele não informou (#43).
  const first =
    wan.externalIp === null ? t("host.wan.noIp", { port }) : wan.notPublic ? t("host.wan.notPublic", { ip: wan.externalIp, port }) : t("host.guestsJoinAt", { address: hostOf(host.inviteOrigin) });
  const lines = [first];
  if (wan.mapping === "port-taken") lines.push(t("host.wan.portTaken", { port }));
  else if (wan.mapping !== "mapped") lines.push(t("host.wan.notMapped", { port }));
  else if (wan.via) lines.push(t("host.wan.mappedBy", { port, via: VIA_NAMES[wan.via] }));
  return [...lines, ...password];
}
