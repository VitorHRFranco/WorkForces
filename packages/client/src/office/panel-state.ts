import type { AiId } from "./ai-icons";
import { t } from "../i18n";

/** A bolinha de estado de um agente nas abas do painel (spec 11). */
export type DotState = "working" | "idle" | "offline";

/**
 * O estado da bolinha. `status` vem do escritório (`AgentInfo`), `state` do canal local (`LocalAgentInfo`).
 * Agente desconectado do escritório (`connected` falso) é sempre "reconectando", seja qual for o último estado.
 */
export function dotState(agent: { connected?: boolean; status?: "working" | "idle"; state?: "working" | "idle" }): DotState {
  if (agent.connected === false) return "offline";
  return (agent.status ?? agent.state) === "working" ? "working" : "idle";
}

export function stateText(dot: DotState): string {
  return dot === "working" ? t("panel.working") : dot === "idle" ? t("panel.idle") : t("panel.offline");
}

/** O nome acessível da aba: o rótulo e o estado (a bolinha é só visual). */
export function tabLabel(label: string, dot: DotState): string {
  return `${label}, ${stateText(dot)}`;
}

/** Com qual IA o agente roda (#9); de uma ponte ou de um servidor antigos, que não dizem, é Claude. */
export function aiOf(agent: { ai?: AiId | undefined }): AiId {
  return agent.ai ?? "claude";
}
