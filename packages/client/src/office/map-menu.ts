import { FEATURE_ADMIN, type AgentInfo, type LocalPullRequest, type PullRequest } from "@workforces/protocol";
import type { OfficeState } from "./office-state";

/** De quem é a mesa, para o menu do admin (#164). `away`: a pessoa não está no escritório agora. */
export interface DeskTarget {
  userId: number;
  name: string;
  away: boolean;
}

export type MapMenu = { kind: "agent"; agent: AgentInfo; mine: boolean; pr: PullRequest | LocalPullRequest | null } | { kind: "desk"; desk: DeskTarget };

/**
 * A pessoa que você pode expulsar pela mesa dela (#164): a mesa continua da conta com ela fora do escritório. O papel só vem de
 * quem está online: na mesa do dono que saiu o menu abre, e é o servidor que recusa.
 */
function deskTargetOf(state: Pick<OfficeState, "me" | "players" | "desks" | "features">, deskId: string | null): DeskTarget | null {
  const desk = deskId === null ? undefined : state.desks.get(deskId);
  if (!state.me?.isAdmin || !state.features.includes(FEATURE_ADMIN)) return null;
  if (!desk || desk.ownerId === null || desk.ownerId === state.me.id) return null;
  const player = state.players.get(desk.ownerId);
  if (player?.role === "owner") return null;
  return { userId: desk.ownerId, name: desk.ownerName ?? "", away: player === undefined };
}

/** O que está sob o botão direito no mapa: um robô com menu vem antes da mesa; um robô sem menu não a tampa. */
export function mapMenuAt(state: Pick<OfficeState, "me" | "players" | "desks" | "features" | "prOf">, agent: AgentInfo | null, deskId: string | null): MapMenu | null {
  if (agent) {
    const mine = agent.ownerId === state.me?.id;
    const pr = state.prOf(agent);
    if (mine || pr) return { kind: "agent", agent, mine, pr };
  }
  const desk = deskTargetOf(state, deskId);
  return desk && { kind: "desk", desk };
}
