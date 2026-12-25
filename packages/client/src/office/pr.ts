import { samePr, type AgentInfo, type LocalPullRequest, type PullRequest } from "@workforces/protocol";
import { t } from "../i18n";

const TITLE_SHOWN = 60;

/** O que a plaquinha do PR diz ao passar o ponteiro (#120). O título só existe para o dono. */
export function prTip(pr: PullRequest | LocalPullRequest): string {
  const title = "title" in pr ? pr.title : "";
  const short = title.length > TITLE_SHOWN ? `${title.slice(0, TITLE_SHOWN - 1).trimEnd()}…` : title;
  const name = short ? t("pr.tip", { number: pr.number, title: short }) : t("pr.tipNoTitle", { number: pr.number });
  const state = [...(pr.draft ? [t("pr.draft")] : []), t(pr.ci === null ? "pr.noCi" : `pr.${pr.ci}`), t("pr.click")];
  return `${name}\n${state.join(" · ")}`;
}

/** Só o que os colegas podem ver: nem o título, nem o commit. */
const publicPr = ({ number, url, ci, draft }: PullRequest): PullRequest => ({ number, url, ci, draft });

/**
 * O que falta dizer ao escritório para ele mostrar os seus PRs ou, com `share` falso, deixar de mostrar (#120). Um agente
 * cujo PR o app ainda não leu fica como está, a não ser para esconder.
 */
export function prsToSend(agents: Iterable<AgentInfo>, me: number, prs: ReadonlyMap<string, LocalPullRequest | null>, share: boolean): { agentId: string; pr: PullRequest | null }[] {
  const send: { agentId: string; pr: PullRequest | null }[] = [];
  for (const agent of agents) {
    if (agent.ownerId !== me) continue;
    const shown = agent.pr ?? null;
    const local = prs.get(agent.id);
    if (share && local === undefined) continue;
    const pr = share && local ? publicPr(local) : null;
    if (!samePr(shown, pr)) send.push({ agentId: agent.id, pr });
  }
  return send;
}
