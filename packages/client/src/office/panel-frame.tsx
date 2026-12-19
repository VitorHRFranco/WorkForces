import type { ComponentChildren } from "preact";
import { Icon } from "../theme/icon";
import type { IconName } from "../theme/icons";
import { PostIt } from "../theme/postit";
import { AiIcon, type AiId } from "./ai-icons";
import { stateText, tabLabel, type DotState } from "./panel-state";
import { t } from "../i18n";

/**
 * A moldura dos dois painéis do terminal (spec 11): título em Fredoka, a etiqueta ("só olhando" ou "você digita aqui") e o fechar
 * em post-it escuro. A classe `.desk-panel` fica: a largura dela está ligada a `panelInset` (game/camera.ts).
 */
export function PanelFrame({
  label,
  title,
  mode,
  onClose,
  children,
}: {
  label: string;
  title: string;
  mode: "olhando" | "digitando";
  onClose: () => void;
  children: ComponentChildren;
}) {
  return (
    <section class="desk-panel" aria-label={label}>
      <header class="panel-head">
        <h2 class="wf-titulo">{title}</h2>
        <span class="panel-chip">
          <Icon name={mode === "olhando" ? "olho" : "teclado"} size={16} />
          {mode === "olhando" ? t("panel.watching") : t("panel.typing")}
        </span>
        <PostIt paper="escuro-2" size="pequeno" class="panel-close" label={t("modal.close")} onClick={onClose}>
          <Icon name="fechar" size={18} />
        </PostIt>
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
