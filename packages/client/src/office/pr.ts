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

/**
 * O PR chega à página por dois caminhos: a lista de agentes, que ela pede, e o aviso de que mudou (#120). Uma lista pedida antes pode
 * chegar depois do aviso, e o que ela diz do PR daquele agente já é velho.
 */
export class PrOrder {
  private turn = 0;
  private readonly told = new Map<string, number>();

  /** A página pediu a lista: a vez dela, para conferir quando chegar. */
  ask(): number {
    return ++this.turn;
  }

  /** Chegou o aviso deste agente. */
  tell(agentId: string): void {
    this.told.set(agentId, ++this.turn);
  }

  isOld(agentId: string, asked: number): boolean {
    return (this.told.get(agentId) ?? 0) > asked;
  }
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
