import { LOCAL_INPUT_MAX, type AgentInfo, type Appearance, type LocalAgentInfo } from "@workforces/protocol";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { TerminalPanel, type TerminalHandle } from "../terminal/terminal-panel";
import { PostIt } from "../theme/postit";
import type { AgentMenuTarget } from "./agent-context-menu";
import { chunkInput, pastePart } from "./chunk-input";
import { HistoryView } from "./history-view";
import { PersonThumb } from "./person-thumb";
import { nextReset, quotaRows, type QuotaRow } from "./quota-text";
import { allowRow, nextAllowed, whoCanType } from "./share-state";
import { AgentTabs, PanelFrame, PanelNotice, PanelStatus } from "./panel-frame";
import { aiOf, dotState } from "./panel-state";
import { t } from "../i18n";

/** Espera curta para juntar vários `changed` seguidos num só pedido de tela. */
const REWATCH_MS = 300;
/** Acima disto, o `setTimeout` dispara na hora. */
const MAX_TIMER_MS = 2 ** 31 - 2_000;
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
  onAgentMenu?: (target: Pick<AgentMenuTarget, "agentId" | "label" | "x" | "y">) => void;
  /** Deixar um colega digitar (#73): só num servidor com `FEATURE_SHARE`. */
  share?: {
    myId: number;
    /** O agente como o escritório o vê: `canShare`, `sharedWith`, `watchers`. */
    infoOf: (agentId: string) => AgentInfo | undefined;
    nameOf: (userId: number) => string;
    /** A aparência de quem está no escritório: a fotinha na fileira de "Permitir uso de IA". */
    appearanceOf: (userId: number) => Appearance;
    onShare: (agentId: string, userId: number | null, name?: string, appearance?: Appearance) => void;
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
              <AllowAi key={agent.agentId} agentId={agent.agentId} bridgeShared={agent.sharedWith} share={share} status={<PanelStatus dot={dotState(agent)} />} />
              <AgentQuota key={`quota-${agent.agentId}`} agentId={agent.agentId} state={agent.state} />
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
          onMouse={(mouse) => bridge.agents.mouse(agent.agentId, mouse)}
          onFocusChange={onFocusChange}
          autoFocus
        />
      ) : (
        agents !== null && <PanelNotice text={t("panel.noAgents")} />
      )}
    </PanelFrame>
  );
}

/** A cota da IA deste agente (#92): lida ao abrir a aba e cada vez que ele começa ou termina. Só aparece aqui, para o dono. */
function AgentQuota({ agentId, state }: { agentId: string; state: LocalAgentInfo["state"] }) {
  const [rows, setRows] = useState<QuotaRow[]>([{ title: null, lines: [t("quota.reading")] }]);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = (): void => {
      bridge.agents.quota(agentId).then(
        (answer) => {
          if (!current) return;
          setRows(answer ? quotaRows(answer, Date.now()) : []);
          // Com o painel aberto, uma janela que renova não deixa o número velho na tela.
          const wait = answer && nextReset(answer, Date.now());
          if (wait !== null && wait < MAX_TIMER_MS) timer = setTimeout(read, wait + 1_000);
        },
        () => current && setRows([]),
      );
    };
    read();
    return () => {
      current = false;
      if (timer) clearTimeout(timer);
    };
  }, [agentId, state]);
  if (rows.length === 0) return null;
  return (
    <ul class="agent-quota">
      {rows.map(({ title, lines }, index) => (
        <li key={index}>
          {title !== null && <strong>{title}</strong>}
          {lines.map((line, at) => (
            <span key={at}>{line}</span>
          ))}
        </li>
      ))}
    </ul>
  );
}

/**
 * A barra do agente: o estado e o "Permitir uso de IA" (#73). O botão desliza a fileira de quem está na sua mesa agora, com
 * a fotinha, o nome e uma bolinha: vermelha não pode usar, verde pode. Vale só para este agente, e uma pessoa por vez.
 * O botão some numa ponte antiga (sem compartilhamento).
 */
function AllowAi({
  agentId,
  bridgeShared,
  share,
  status,
}: {
  agentId: string;
  /** Quem a ponte aceita agora (vem do canal local, não do servidor). */
  bridgeShared: number | null | undefined;
  share: Parameters<typeof OwnPanel>[0]["share"];
  status: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const info = share?.infoOf(agentId);
  const allowed = whoCanType(info?.sharedWith, bridgeShared);
  // A ponte com alguém liberado sempre mostra o controle, mesmo que o escritório não anuncie mais o agente.
  const canShare = share !== undefined && (info?.canShare === true || allowed !== null);
  const row = share ? allowRow(info?.watchers ?? [], allowed, share.myId) : [];
  return (
    <div class="agent-bar">
      <div class="agent-bar-top">
        {status}
        {canShare && allowed !== null && !open && (
          <p class="share-banner" role="status">
            {t("share.banner", { name: share.nameOf(allowed) })}
          </p>
        )}
        {canShare && (
          <button type="button" class="allow-ai" aria-expanded={open} onClick={() => setOpen(!open)}>
            {t("share.allow")}
          </button>
        )}
      </div>
      {canShare && open && (
        <div class="allow-row" role="group" aria-label={t("share.allow")}>
          {row.length === 0 ? (
            <p class="allow-hint">{t("share.nobodyWatching")}</p>
          ) : (
            <>
              <ul>
                {row.map((person) => {
                  const name = share.nameOf(person.id);
                  return (
                    <li key={person.id}>
                      <button
                        type="button"
                        class="allow-person"
                        aria-pressed={person.allowed}
                        title={t(person.allowed ? "share.canUse" : "share.cannotUse", { name })}
                        onClick={() => {
                          const next = nextAllowed(person.id, allowed);
                          if (next === null) share.onShare(agentId, null);
                          else share.onShare(agentId, next, name, share.appearanceOf(next));
                        }}
                      >
                        <PersonThumb appearance={share.appearanceOf(person.id)} />
                        <span class="allow-name">{name}</span>
                        <span class={`allow-dot${person.allowed ? " allow-dot--on" : ""}`} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p class="allow-hint">{t("share.hint")}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
