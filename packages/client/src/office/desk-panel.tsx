import type { AgentInfo, TerminalMouse } from "@workforces/protocol";
import { useEffect } from "preact/hooks";
import { TerminalPanel, type TerminalHandle } from "../terminal/terminal-panel";
import { AgentTabs, PanelFrame, PanelNotice, PanelStatus } from "./panel-frame";
import { aiOf, dotState } from "./panel-state";
import { t } from "../i18n";

/**
 * A mesa de alguém (spec 11): olhando. A aba ativa fica fixa; agente que cai mostra "reconectando…" na bolinha laranja.
 * Quem o dono liberou (#73) digita no terminal; todos veem a faixa com quem pode digitar.
 */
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
  share,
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
  /** Só num servidor com `FEATURE_SHARE` (#73). */
  share?: {
    myId: number;
    nameOf: (userId: number) => string;
    onInput: (agentId: string, data: string) => void;
    /** Só num servidor com `FEATURE_AGENT_MOUSE` (#170). */
    onMouse?: (agentId: string, mouse: TerminalMouse) => void;
    onFocusChange: (focused: boolean) => void;
  };
}) {
  const agent = agents.find((candidate) => candidate.id === watched) ?? null;
  const sharedWith = share && agent && !blocked ? (agent.sharedWith ?? null) : null;
  const canType = share !== undefined && sharedWith !== null && sharedWith === share.myId;
  // Painel fechado (ou a permissão acabou) com o terminal em foco devolve o teclado ao jogo.
  useEffect(() => {
    if (!canType) share?.onFocusChange(false);
  }, [canType]);
  useEffect(() => () => share?.onFocusChange(false), []);
  return (
    <PanelFrame label={t("panel.desk")} title={ownerName ? t("panel.deskOf", { owner: ownerName }) : t("panel.deskNoOwner")} mode={canType ? "digitando" : "olhando"} onClose={onClose}>
      <AgentTabs
        tabs={agents.map((candidate) => ({ id: candidate.id, label: candidate.label, dot: dotState(candidate), ai: aiOf(candidate) }))}
        active={watched}
        onSelect={onSelect}
      />
      {sharedWith !== null && (
        <p class="share-banner" role="status">
          {canType ? t("share.you") : t("share.banner", { name: share!.nameOf(sharedWith) })}
        </p>
      )}
      {agent && !blocked ? (
        <TerminalPanel
          // Ganhar ou perder a permissão troca o terminal (só leitura ↔ digitando); o watch repetido só reenvia a tela.
          key={`${agent.id}:${canType ? "typing" : "watching"}`}
          agentId={agent.id}
          header={<PanelStatus dot={dotState(agent)} owner={agent.ownerName} away={agent.ownerAway} />}
          handle={handle}
          onReady={() => onReady(agent.id)}
          {...(canType
            ? {
                // Colar segue o mesmo caminho, como texto (nada de arquivos ou imagens pelo caminho remoto).
                onInput: (data: string) => share!.onInput(agent.id, data),
                onPaste: (text: string) => share!.onInput(agent.id, text),
                ...(share!.onMouse ? { onMouse: (mouse: TerminalMouse) => share!.onMouse!(agent.id, mouse) } : {}),
                onFocusChange: share!.onFocusChange,
                autoFocus: true,
              }
            : {})}
        />
      ) : (
        <PanelNotice icon="computadores" text={t("panel.tooFar")} action={{ label: t("common.tryAgain"), onClick: onRetry }} />
      )}
    </PanelFrame>
  );
}
