import type { PlayerStatus } from "@workforces/protocol";

const STATUS_COLORS: Record<PlayerStatus, number> = {
  available: 0x38d973,
  busy: 0xe5484d,
  away: 0xf4b41b,
};

/** Quem está ausente aparece meio transparente no mapa, para os outros saberem que a pessoa está fora (#60). */
export const AWAY_ALPHA = 0.5;

/** Transparência do personagem conforme o status: só o ausente fica esmaecido. */
export function statusAlpha(status: PlayerStatus | undefined): number {
  return status === "away" ? AWAY_ALPHA : 1;
}

/** Cor da bolinha de status no mapa (#60); null quando não há status. */
export function statusColor(status: PlayerStatus | undefined): number | null {
  return status ? STATUS_COLORS[status] : null;
}

/** Próximo status no ciclo do menu Escritório: Disponível → Ocupado → Ausente → Disponível (#60). */
export function nextStatus(status: PlayerStatus): PlayerStatus {
  if (status === "available") return "busy";
  if (status === "busy") return "away";
  return "available";
}
