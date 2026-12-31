import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import { PostIt } from "../theme/postit";
import { AiIcon, type AiId } from "./ai-icons";
import { stateText, tabLabel, type DotState } from "./panel-state";
import { tabsBeside } from "./panel-top";
import { t } from "../i18n";

/**
 * A moldura dos dois painéis do terminal (spec 11): título em Fredoka, a etiqueta ("só olhando" ou "você digita aqui") e o fechar
 * em post-it escuro. A classe `.desk-panel` fica: a largura dela está ligada a `panelInset` (game/camera.ts).
 * Em "Meus agentes" tudo mora no topo, para sobrar altura ao terminal: o estado ao lado do título, as abas embaixo dele, e o
 * `aside` (a cota e o "Permitir") à direita das duas linhas.
 */
export function PanelFrame({
  label,
  title,
  mode,
  status,
  tabs,
  aside,
  onClose,
  children,
}: {
  label: string;
  title: string;
  /** A etiqueta do painel da mesa; em "Meus agentes" não há: ali o teclado é sempre de quem abriu. */
  mode?: "olhando" | "digitando";
  status?: ComponentChildren;
  tabs?: ComponentChildren;
  aside?: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const head = useRef<HTMLElement>(null);
  const [beside, setBeside] = useState(true);
  useLayoutEffect(() => {
    const box = head.current;
    const nav = box?.querySelector<HTMLElement>(".wf-tabs");
    const block = box?.querySelector<HTMLElement>(".panel-aside");
    if (!box || !nav || !block) return;
    const papers = Array.from(nav.children) as HTMLElement[];
    const measure = () => {
      const first = papers[0];
      const last = papers.at(-1);
      setBeside(tabsBeside({ tabs: first && last ? last.offsetLeft + last.offsetWidth - first.offsetLeft : 0, head: box.clientWidth, aside: block.offsetWidth }));
    };
    const resize = new ResizeObserver(measure);
    for (const element of [box, block, ...papers]) resize.observe(element);
    measure();
    return () => resize.disconnect();
  });
  return (
    <section class="desk-panel" aria-label={label}>
      <header class={`panel-head${tabs ? " has-tabs" : ""}${aside && beside ? " is-beside" : ""}`} ref={head}>
        <div class="panel-title">
          <h2 class="wf-titulo">{title}</h2>
          {status}
          {mode && (
            <span class="panel-chip">
              <Icon name={mode === "olhando" ? "olho" : "teclado"} size={16} />
              {mode === "olhando" ? t("panel.watching") : t("panel.typing")}
            </span>
          )}
        </div>
        <PostIt paper="escuro-2" size="pequeno" class="panel-close" label={t("modal.close")} onClick={onClose}>
          <Icon name="fechar" size={18} />
        </PostIt>
        {tabs}
        {aside && <div class="panel-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

export function Dot({ state }: { state: DotState }) {
  return <span class={`wf-dot ${state}`} aria-hidden="true" />;
}

/** As abas dos agentes: post-its pequenos com a bolinha, o logo da IA e o nome; a ativa fica amarela e erguida. */
export function AgentTabs({
  tabs,
  active,
  onSelect,
  onMenu,
  extra,
}: {
  tabs: { id: string; label: string; dot: DotState; ai: AiId }[];
  active: string | null;
  onSelect: (id: string) => void;
  /** O botão direito na aba (ou a tecla de menu) (#83). */
  onMenu?: ((id: string, at: { x: number; y: number }) => void) | undefined;
  /** Abas extras ao lado das dos agentes (ex.: "Histórico" em Meus agentes, #74). */
  extra?: ComponentChildren;
}) {
  return (
    <nav class="wf-tabs" aria-label={t("panel.agents")}>
      {tabs.map((tab) => (
        <PostIt
          key={tab.id}
          paper={tab.id === active ? "amarelo" : "neutro"}
          size="pequeno"
          chosen={tab.id === active}
          class="wf-tab"
          label={tabLabel(tab.label, tab.dot)}
          hint={`${tab.label}: ${stateText(tab.dot)}`}
          onClick={() => onSelect(tab.id)}
          onContextMenu={(event) => {
            if (!onMenu) return;
            event.preventDefault();
            const tabBox = event.currentTarget.getBoundingClientRect();
            onMenu(tab.id, { x: tabBox.left, y: tabBox.bottom + 4 });
          }}
        >
          <Dot state={tab.dot} />
          <AiIcon ai={tab.ai} size={20} badge />
          <span class="wf-tab-name">{tab.label}</span>
        </PostIt>
      ))}
      {extra}
    </nav>
  );
}

/** A linha de estado do agente aberto: "trabalhando · de bia", e "dono ausente" quando for o caso. */
export function PanelStatus({ dot, owner, away = false }: { dot: DotState; owner?: string; away?: boolean }) {
  return (
    <p class="panel-status">
      <Dot state={dot} />
      <span>{stateText(dot)}</span>
      {owner !== undefined && <span class="panel-owner">{t("panel.of", { owner })}</span>}
      {away && <span class="panel-chip">{t("panel.ownerAway")}</span>}
    </p>
  );
}

/** A tela de aviso no lugar do terminal (longe da mesa, nenhum agente). */
export function PanelNotice({ icon, text, action }: { icon?: IconName; text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div class="panel-notice">
      {icon && (
        <span class="panel-notice-icon">
          <Icon name={icon} size={56} />
        </span>
      )}
      <p>{text}</p>
      {action && (
        <PostIt paper="azul" size="grande" class="panel-notice-action" label={action.label} hint={null} onClick={action.onClick}>
          {action.label}
        </PostIt>
      )}
    </div>
  );
}
