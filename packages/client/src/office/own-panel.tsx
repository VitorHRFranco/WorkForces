import { LOCAL_INPUT_MAX, type AgentInfo, type LocalAgentInfo } from "@workforces/protocol";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { TerminalPanel, type TerminalHandle } from "../terminal/terminal-panel";
import { PostIt } from "../theme/postit";
import type { AgentMenuTarget } from "./agent-context-menu";
import { chunkInput, pastePart } from "./chunk-input";
import { HistoryView } from "./history-view";
import { whoCanType } from "./share-state";
import { AgentTabs, PanelFrame, PanelNotice, PanelStatus } from "./panel-frame";
import { aiOf, dotState } from "./panel-state";
import { t } from "../i18n";

/** Espera curta para juntar vários `changed` seguidos num só pedido de tela. */
const REWATCH_MS = 300;
/** Identificador da aba "Histórico" (#74): nunca coincide com um UUID de agente. */
const HISTORY_TAB = "__history__";

/** "Meus agentes": os agentes deste computador no escritório aberto, com digitação. Só lê o canal local. */
export function OwnPanel({
  onClose,
  onFocusChange,
  focusAgent = null,
  onViewing,
  onAgentMenu,
  share,
}: {
  onClose: () => void;
  onFocusChange: (focused: boolean) => void;
  /** Abrir já neste agente (o clique na notificação dele, #72); cada clique tem o seu `nonce`, também para o mesmo agente. */
  focusAgent?: { agentId: string; nonce: number } | null;
  /** O agente da aba aberta, ou null ao fechar: quem o está vendo já viu o aviso dele (#72). */
  onViewing?: (agentId: string | null) => void;
  /** O botão direito na aba de um agente (#83). */
  onAgentMenu?: (target: AgentMenuTarget) => void;
  /** Deixar um colega digitar (#73): só num servidor com `FEATURE_SHARE`. */
  share?: {
    myId: number;
    /** O agente como o escritório o vê: `canShare`, `sharedWith`, `watchers`. */
    infoOf: (agentId: string) => AgentInfo | undefined;
    nameOf: (userId: number) => string;
    onShare: (agentId: string, userId: number | null, name?: string) => void;
  };
}) {
  const [agents, setAgents] = useState<LocalAgentInfo[] | null>(null);
  const [selected, setSelected] = useState<string | null>(focusAgent?.agentId ?? null);
  useEffect(() => {
    if (focusAgent) setSelected(focusAgent.agentId);
  }, [focusAgent]);
  const handle = useRef<TerminalHandle | null>(null);
  const activeRef = useRef<string | null>(null);

  const showingHistory = selected === HISTORY_TAB;
  const agent = showingHistory || agents === null ? null : (agents.find((candidate) => candidate.agentId === selected) ?? agents[0] ?? null);
  const active = agent?.agentId ?? null;
  activeRef.current = active;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = (rewatch: boolean) =>
      bridge.agents.list().then(
        (list) => {
          setAgents(list);
          // Depois de reconectar a um agente, o app esquece quem estava assistindo: pede de novo (uma vez por rajada).
          const id = activeRef.current;
          if (rewatch && id !== null && list.some((item) => item.agentId === id)) {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              timer = null;
              if (activeRef.current === id) bridge.agents.watch(id);
            }, REWATCH_MS);
          }
        },
        () => setAgents((current) => current ?? []),
      );
    void reload(false);
    const off = bridge.agents.onEvent((event) => {
      if (event.type === "changed") void reload(true);
      else if (event.type === "status") {
        // O ponto da aba e o "trabalhando/parado" acompanham o agente, sem esperar outra lista.
        setAgents((current) => current?.map((item) => (item.agentId === event.agentId ? { ...item, state: event.state } : item)) ?? null);
      } else if (event.type === "frame" && event.agentId === handle.current?.agentId) {
        if (handle.current.apply(event.frame) === "gap") {
          // Quadro-chave novo: o apply já espaça os pedidos.
          bridge.agents.unwatch(event.agentId);
          bridge.agents.watch(event.agentId);
        }
      }
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Trocar de aba ou fechar o painel para de receber quadros daquele agente.
  useEffect(() => {
    if (active === null) return;
    onViewing?.(active);
    return () => {
      onViewing?.(null);
      bridge.agents.unwatch(active);
    };
  }, [active]);

  // Ir para o Histórico devolve o teclado ao jogo se o terminal estava em foco.
  useEffect(() => {
    if (showingHistory) onFocusChange(false);
  }, [showingHistory]);

  // Painel fechado com o terminal em foco devolve o teclado ao jogo.
  useEffect(() => () => onFocusChange(false), []);

  return (
    <PanelFrame label={t("office.myAgents")} title={t("office.myAgents")} mode="digitando" onClose={onClose}>
      {agents !== null && (
        <AgentTabs
          tabs={agents.map((candidate) => ({ id: candidate.agentId, label: candidate.label, dot: dotState(candidate), ai: aiOf(candidate) }))}
          active={showingHistory ? null : active}
          onSelect={setSelected}
          onMenu={(agentId, at) => onAgentMenu?.({ agentId, label: agents.find((candidate) => candidate.agentId === agentId)?.label ?? "", ...at })}
          extra={
            <PostIt
              paper={showingHistory ? "amarelo" : "neutro"}
              size="pequeno"
              chosen={showingHistory}
              class="wf-tab"
              label={t("history.tab")}
              onClick={() => setSelected(HISTORY_TAB)}
            >
              <span class="wf-tab-name">{t("history.tab")}</span>
            </PostIt>
          }
        />
      )}
      {showingHistory ? (
        <HistoryView openAgentIds={new Set((agents ?? []).map((candidate) => candidate.agentId))} />
      ) : agent ? (
        <TerminalPanel
          key={agent.agentId}
          agentId={agent.agentId}
          header={
            <>
              <PanelStatus dot={dotState(agent)} />
              {share && <ShareControls key={agent.agentId} agentId={agent.agentId} bridgeShared={agent.sharedWith} share={share} />}
            </>
          }
          handle={handle}
          onReady={() => bridge.agents.watch(agent.agentId)}
          onInput={(data) => {
            // Uma colagem chega inteira: em pedaços, na ordem, cada um cabe no limite do canal local.
            for (const chunk of chunkInput(data, LOCAL_INPUT_MAX)) bridge.agents.input(agent.agentId, chunk);
          }}
          onPaste={(text) => {
            // Em pedaços, marcando o começo e o fim: a ponte põe as marcas do bracketed paste em volta da colagem inteira (#19).
            const chunks = chunkInput(text, LOCAL_INPUT_MAX);
            chunks.forEach((chunk, index) => bridge.agents.input(agent.agentId, chunk, pastePart(index, chunks.length)));
          }}
          onFocusChange={onFocusChange}
          autoFocus
        />
      ) : (
        agents !== null && <PanelNotice text={t("panel.noAgents")} />
      )}
    </PanelFrame>
  );
}

/** "Deixar digitar…" com quem assiste este agente agora, ou "Tirar a permissão de bia" (#73). Some numa ponte antiga. */
function ShareControls({
  agentId,
  bridgeShared,
  share,
}: {
  agentId: string;
  /** Quem a ponte aceita agora (vem do canal local, não do servidor). */
  bridgeShared: number | null | undefined;
  share: NonNullable<Parameters<typeof OwnPanel>[0]["share"]>;
}) {
  const [picking, setPicking] = useState(false);
  const info = share.infoOf(agentId);
  const sharedWith = whoCanType(info?.sharedWith, bridgeShared);
  // A ponte com alguém liberado sempre mostra o "Tirar", mesmo que o escritório não anuncie mais o agente.
  if (!info?.canShare && sharedWith === null) return null;
  if (sharedWith !== null) {
    const name = share.nameOf(sharedWith);
    return (
      <div class="share-controls">
        <p class="share-banner" role="status">{t("share.banner", { name })}</p>
        <button type="button" class="share-button" onClick={() => share.onShare(agentId, null)}>
          {t("share.revoke", { name })}
        </button>
      </div>
    );
  }
  if (!picking) {
    return (
      <div class="share-controls">
        <button type="button" class="share-button" aria-haspopup="true" onClick={() => setPicking(true)}>
          {t("share.allow")}
        </button>
      </div>
    );
  }
  const watchers = (info?.watchers ?? []).filter((id) => id !== share.myId);
  return (
    <div class="share-controls share-picker" role="group" aria-label={t("share.allow")}>
      <p>{watchers.length > 0 ? t("share.pick") : t("share.nobodyWatching")}</p>
      {watchers.map((id) => (
        <button
          key={id}
          type="button"
          class="share-button"
          onClick={() => {
            setPicking(false);
            share.onShare(agentId, id, share.nameOf(id));
          }}
        >
          {share.nameOf(id)}
        </button>
      ))}
      <button type="button" class="share-button share-cancel" onClick={() => setPicking(false)}>
        {t("share.cancel")}
      </button>
    </div>
  );
}
