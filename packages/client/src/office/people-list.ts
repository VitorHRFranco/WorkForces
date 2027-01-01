import { FEATURE_NUDGE, roomAt, type Focus, type OfficeMap, type PlayerRole, type PlayerStatus } from "@workforces/protocol";
import { lang } from "../i18n";
import type { OfficeState } from "./office-state";

/** Uma linha do painel "Quem está aqui" (#62). */
export interface PersonRow {
  id: number;
  name: string;
  /** É você (fica no topo; clicar não faz nada). */
  me: boolean;
  /** Quantos agentes a pessoa tem no escritório. */
  agents: number;
  /** A mesa dela (null sem mesa). */
  deskId: string | null;
  /** O status como chegou (#60): ausente = disponível, ou um servidor sem status. */
  status: PlayerStatus | undefined;
  /** Em foco (#177), e até quando. */
  focus?: Focus;
  /** Dono ou admin do escritório (#71); null = pessoa comum. */
  role: PlayerRole | null;
}

/** Quem está no escritório agora: você primeiro, depois os outros em ordem alfabética no idioma da página. */
export function peopleRows(state: Pick<OfficeState, "me" | "players" | "desks" | "agents">): PersonRow[] {
  const meId = state.me?.id;
  const agents = new Map<number, number>();
  for (const agent of state.agents.values()) agents.set(agent.ownerId, (agents.get(agent.ownerId) ?? 0) + 1);
  const desks = new Map<number, string>();
  for (const desk of state.desks.values()) if (desk.ownerId !== null) desks.set(desk.ownerId, desk.id);
  const rows = [...state.players.values()].map(
    (player): PersonRow => ({
      id: player.id,
      name: player.name,
      me: player.id === meId,
      agents: agents.get(player.id) ?? 0,
      deskId: desks.get(player.id) ?? null,
      status: player.status,
      ...(player.focus ? { focus: player.focus } : {}),
      role: player.role ?? null,
    }),
  );
  const language = lang();
  return rows.sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, language) || a.id - b.id);
}

/** Dá para cutucar esta pessoa (#107): outra, que não está Ocupada, num servidor que entende. */
export function canNudge(row: Pick<PersonRow, "me" | "status">, features: readonly string[]): boolean {
  return features.includes(FEATURE_NUDGE) && !row.me && row.status !== "busy";
}

/**
 * Quem está na sala de reunião agora (#78), em ordem alfabética: os outros pela última posição que o servidor mandou, e
 * você pela sua sala (`myRoom`, da cena), que anda na frente da posição guardada.
 */
export function meetingNames(state: Pick<OfficeState, "me" | "players">, map: Pick<OfficeMap, "rooms">, myRoom: string | null): string[] {
  const room = map.rooms[0];
  if (!room) return [];
  const meId = state.me?.id;
  const names = [...state.players.values()]
    .filter((player) => (player.id === meId ? myRoom === room.id : roomAt(map, player) === room.id))
    .map((player) => player.name);
  const language = lang();
  return names.sort((a, b) => a.localeCompare(b, language));
}
