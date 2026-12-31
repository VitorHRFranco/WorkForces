import { LOCAL_INPUT_MAX, type AgentInfo, type Appearance, type LocalAgentInfo, type QuotaAnswer } from "@workforces/protocol";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { TerminalPanel, type TerminalHandle } from "../terminal/terminal-panel";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import type { AgentMenuTarget } from "./agent-context-menu";
import { chunkInput, pastePart } from "./chunk-input";
import { HistoryView } from "./history-view";
import { PersonThumb } from "./person-thumb";
import { nextReset, quotaMeters, quotaRows, type QuotaMeter } from "./quota-text";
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
    <PanelFrame
      label={t("office.myAgents")}
      title={t("office.myAgents")}
      onClose={onClose}
      status={agent && <PanelStatus dot={dotState(agent)} />}
      tabs={
        agents !== null && (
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
        )
      }
      aside={
        agent && (
          <>
            <AgentQuota key={`quota-${agent.agentId}`} agentId={agent.agentId} state={agent.state} />
            <AllowAi key={agent.agentId} agentId={agent.agentId} bridgeShared={agent.sharedWith} share={share} />
          </>
        )
      }
    >
      {showingHistory ? (
        <HistoryView openAgentIds={new Set((agents ?? []).map((candidate) => candidate.agentId))} />
      ) : agent ? (
        <TerminalPanel
          key={agent.agentId}
          agentId={agent.agentId}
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
  const [shown, setShown] = useState<{ answer: QuotaAnswer; at: number } | "reading" | null>("reading");
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = (): void => {
      bridge.agents.quota(agentId).then(
        (answer) => {
          if (!current) return;
          setShown(answer && { answer, at: Date.now() });
          // Com o painel aberto, uma janela que renova não deixa o número velho na tela.
          const wait = answer && nextReset(answer, Date.now());
          if (wait !== null && wait < MAX_TIMER_MS) timer = setTimeout(read, wait + 1_000);
        },
        () => current && setShown(null),
      );
    };
    read();
    return () => {
      current = false;
      if (timer) clearTimeout(timer);
    };
  }, [agentId, state]);
  if (shown === null) return null;
  const groups = shown === "reading" ? null : quotaMeters(shown.answer, shown.at);
  if (!groups) return <p class="agent-quota agent-quota-note">{shown === "reading" ? t("quota.reading") : quotaRows(shown.answer, shown.at)[0]?.lines[0]}</p>;
  return (
    <ul class="agent-quota">
      {groups.map(({ title, meters }, index) => (
        <li key={index} class="quota-group">
          {title !== null && <span class="quota-title">{title}</span>}
          <span class="quota-meters">
            {meters.map((meter, at) => (
              <Meter key={at} meter={meter} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Uma janela da cota: a barra em pé do que resta e, ao lado, o nome, o número e quando renova. */
function Meter({ meter: { name, left, level, resets, text } }: { meter: QuotaMeter }) {
  return (
    <span class={`quota-meter is-${level}`} title={text}>
      <span class="sr-only">{text}</span>
      <span class="quota-parts" aria-hidden="true">
        <span class="quota-name">{name}</span>
        <span class="quota-bar">
          <span style={{ height: `${left}%` }} />
        </span>
        <span class="quota-left">{left}%</span>
        {resets !== null && <span class="quota-resets">{resets}</span>}
      </span>
    </span>
  );
}

/**
 * O "Permitir" do agente (#73): um botão pequeno e, embaixo dele, o personagem de quem pode usar agora (o clique tira). O botão
 * abre a lista de quem está na sua mesa, por cima das abas e do terminal. Vale só para este agente, e uma pessoa por vez.
 * Some numa ponte antiga (sem compartilhamento).
 */
function AllowAi({
  agentId,
  bridgeShared,
  share,
}: {
  agentId: string;
  /** Quem a ponte aceita agora (vem do canal local, não do servidor). */
  bridgeShared: number | null | undefined;
  share: Parameters<typeof OwnPanel>[0]["share"];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** Fecha a lista sem deixar o teclado sem lugar: a pessoa em foco some, e o foco volta ao botão. */
  const close = (): void => {
    box.current?.querySelector<HTMLElement>(".allow-ai")?.focus();
    setOpen(false);
  };
  // No mesmo instante em que a lista aparece: num efeito depois da pintura, um Esc rápido se perdia (visto no Linux do CI).
  useLayoutEffect(() => {
    if (!open) return;
    // Antes de todos: o Esc fecha só a lista, e não vai para o agente nem abre a pausa.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open]);

  const info = share?.infoOf(agentId);
  const allowed = whoCanType(info?.sharedWith, bridgeShared);
  // A ponte com alguém liberado sempre mostra o controle, mesmo que o escritório não anuncie mais o agente.
  if (share === undefined || (info?.canShare !== true && allowed === null)) return null;
  const row = allowRow(info?.watchers ?? [], allowed, share.myId);
  const person = ({ id, allowed: can }: (typeof row)[number]) => {
    const name = share.nameOf(id);
    return (
      <button
        type="button"
        class="allow-person"
        aria-pressed={can}
        aria-label={name}
        title={t(can ? "share.canUse" : "share.cannotUse", { name })}
        onClick={() => {
          const next = nextAllowed(id, allowed);
          if (next === null) share.onShare(agentId, null);
          else share.onShare(agentId, next, name, share.appearanceOf(next));
          close();
        }}
      >
        <PersonThumb appearance={share.appearanceOf(id)} />
        <span class="allow-name">{name}</span>
        <span class={`allow-dot${can ? " allow-dot--on" : ""}`} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div class="allow" ref={box}>
      <PostIt paper={open ? "amarelo" : "escuro-2"} class="allow-ai" label={t("share.allow")} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="conta" size={15} />
        <span class="allow-text">{t("share.allowShort")}</span>
      </PostIt>
      {allowed !== null && !open && person({ id: allowed, allowed: true })}
      <span class="sr-only" role="status">
        {allowed !== null && t("share.banner", { name: share.nameOf(allowed) })}
      </span>
      {open && (
        <div class="allow-list" role="group" aria-label={t("share.allow")}>
          {row.length === 0 ? (
            <p class="allow-hint">{t("share.nobodyWatching")}</p>
          ) : (
            <>
              <ul>
                {row.map((entry) => (
                  <li key={entry.id}>{person(entry)}</li>
                ))}
              </ul>
              <p class="allow-hint">{t("share.hint")}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
