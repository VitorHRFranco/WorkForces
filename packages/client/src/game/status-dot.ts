import type { PlayerStatus } from "@workforces/protocol";

const STATUS_COLORS: Record<PlayerStatus, number> = {
  available: 0x38d973,
  busy: 0xe5484d,
  away: 0xf4b41b,
};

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
