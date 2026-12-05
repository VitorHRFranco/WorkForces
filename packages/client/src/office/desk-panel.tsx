import type { AgentInfo } from "@workforces/protocol";
import { TerminalPanel, type TerminalHandle } from "../terminal/terminal-panel";
import { AgentTabs, PanelFrame, PanelNotice, PanelStatus } from "./panel-frame";
import { aiOf, dotState } from "./panel-state";
import { t } from "../i18n";

/** A mesa de alguém (spec 11): só olhando. A aba ativa fica fixa; agente que cai mostra "reconectando…" na bolinha laranja. */
export function DeskPanel({
  ownerName,
  agents,
  watched,
  blocked,
  handle,
  onSelect,
  onReady,
  onRetry,
  onClose,
}: {
  ownerName: string | null;
  agents: AgentInfo[];
  watched: string | null;
  /** O servidor recusou (longe demais da mesa). */
  blocked: boolean;
  handle: { current: TerminalHandle | null };
  onSelect: (agentId: string) => void;
  onReady: (agentId: string) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const agent = agents.find((candidate) => candidate.id === watched) ?? null;
  return (
    <PanelFrame label={t("panel.desk")} title={ownerName ? t("panel.deskOf", { owner: ownerName }) : t("panel.deskNoOwner")} mode="olhando" onClose={onClose}>
      <AgentTabs
        tabs={agents.map((candidate) => ({ id: candidate.id, label: candidate.label, dot: dotState(candidate), ai: aiOf(candidate) }))}
        active={watched}
        onSelect={onSelect}
      />
      {agent && !blocked ? (
        <TerminalPanel
          key={agent.id}
          agentId={agent.id}
          header={<PanelStatus dot={dotState(agent)} owner={agent.ownerName} away={agent.ownerAway} />}
          handle={handle}
          onReady={() => onReady(agent.id)}
        />
      ) : (
        <PanelNotice icon="computadores" text={t("panel.tooFar")} action={{ label: t("common.tryAgain"), onClick: onRetry }} />
      )}
    </PanelFrame>
  );
}
