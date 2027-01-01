import type { Focus, PlayerStatus } from "@workforces/protocol";

const STATUS_COLORS: Record<PlayerStatus, number> = {
  available: 0x38d973,
  busy: 0xe5484d,
  away: 0xf4b41b,
};

/** Em foco (#177): o roxo da plaquinha, e não o vermelho do Ocupado. */
export const FOCUS_COLOR = 0xa970ff;

/** Quem está ausente aparece meio transparente no mapa, para os outros saberem que a pessoa está fora (#60). */
export const AWAY_ALPHA = 0.5;

/** Transparência do personagem conforme o status: só o ausente fica esmaecido. */
export function statusAlpha(status: PlayerStatus | undefined): number {
  return status === "away" ? AWAY_ALPHA : 1;
}

/** Cor da bolinha de status no mapa (#60); null quando não há status. */
export function statusColor(status: PlayerStatus | undefined, focus?: Focus): number | null {
  if (!status) return null;
  return focus ? FOCUS_COLOR : STATUS_COLORS[status];
}
