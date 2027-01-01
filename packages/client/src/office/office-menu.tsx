import type { Focus } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { Minis, StackButton, StackRow } from "./corner-stack";
import { officeItems, type OfficeItem } from "./menu-state";
import { StatusCard } from "./status-card";
import type { ChosenStatus } from "./status-signal";
import { t } from "../i18n";

/**
 * "Escritório" na pilha do canto (spec 8): o post-it azul abre os minis escuros. Escolher um mini fecha o menu, menos Mesa, que
 * alterna, e Status, que abre um cartão com as opções (#177). O último abre o menu do Esc (#82), onde fica "Sair do escritório".
 */
export function OfficeMenu(props: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  desk: { closed: boolean } | null;
  /** Status escolhido pela pessoa, ou null quando o servidor não anuncia `FEATURE_STATUS` (#60). */
  status: ChosenStatus | null;
  /** Em foco (#177): `status` é "busy", mas o mini e o cartão mostram o foco. */
  focus: Focus | null;
  onStatus: (next: ChosenStatus) => void;
  /** Entrar em foco por estes minutos; null = sem limite. */
  onFocus: (minutes: number | null) => void;
  /** O recado de agora (#77), ou undefined quando o servidor não anuncia `FEATURE_STATUS_NOTE` (sem o mini). */
  note?: string | null;
  onNote?: () => void;
  /** O servidor garante a bolha da mesa (#109)? Sem isso, fechar só esconde o terminal, e a dica diz só isso. */
  deskBubble: boolean;
  onToggleDesk: () => void;
  /** Abre a janela de reuniões marcadas (#124); ausente num servidor que não anuncia `FEATURE_SCHEDULE`. */
  onSchedule?: () => void;
  /** Começa a decorar (#127); ausente para quem não pode, ou num servidor que não anuncia `FEATURE_DECOR`. */
  onDecorate?: () => void;
  onPause: () => void;
  /** A escolha veio do teclado (Enter ou Espaço num mini): o foco volta ao "Escritório" quando o modal fechar. */
  onKeyboardChoice?: () => void;
}) {
  const { desk, status } = props;
  /** O cartão do status, e se ele foi aberto pelo teclado. */
  const [picking, setPicking] = useState<{ keyboard: boolean } | null>(null);
  useEffect(() => {
    if (!props.open) setPicking(null);
  }, [props.open]);
  // O mini some junto com o menu: quem abriu um modal pelo teclado precisa saber para onde o foco volta.
  const choose = (action: () => void) => (event: MouseEvent) => {
    if (event.detail === 0) props.onKeyboardChoice?.();
    props.onClose();
    action();
  };

  const mini = (item: OfficeItem) => {
    const common = { mini: true, paper: "escuro" as const, class: "" };
    switch (item) {
      case "status":
        return (
          status && (
            <StackButton
              key={item}
              {...common}
              label={t(props.focus ? "status.focus" : `status.${status}`)}
              hint={t("status.hint")}
              open={picking !== null}
              onClick={(event) => setPicking(picking ? null : { keyboard: event.detail === 0 })}
            >
              <span class={`wf-status-dot is-${props.focus ? "focus" : status}`} aria-hidden="true" />
            </StackButton>
          )
        );
      case "recado":
        return (
          <StackButton
            key={item}
            {...common}
            icon="recado"
            // O nome acessível diz que é o Recado; com um, ele vem junto.
            label={props.note ? `${t("office.note")}: ${props.note}` : t("office.note")}
            hint={t("office.noteHint")}
            onClick={choose(() => props.onNote?.())}
          />
        );
      case "mesa":
        return (
          <StackButton
            key={item}
            {...common}
            class={desk?.closed ? "is-fechada" : undefined}
            icon="mesa"
            label={desk?.closed ? t("office.deskClosed") : t("office.deskOpen")}
            hint={desk?.closed ? t(props.deskBubble ? "office.bubbleClosedHint" : "office.deskClosedHint") : t(props.deskBubble ? "office.bubbleOpenHint" : "office.deskOpenHint")}
            onClick={props.onToggleDesk}
          />
        );
      case "reunioes":
        return (
          <StackButton
            key={item}
            {...common}
            icon="calendario"
            label={t("schedule.title")}
            onClick={choose(() => props.onSchedule?.())}
          />
        );
      case "decorar":
        return <StackButton key={item} {...common} icon="decorar" label={t("decor.menu")} onClick={choose(() => props.onDecorate?.())} />;
      case "menu":
        return <StackButton key={item} {...common} icon="menu" label={t("office.pause")} onClick={choose(props.onPause)} />;
    }
  };

  return (
    <StackRow>
      {props.open && (
        <Minis label={t("office.menu")}>
          {/* O primeiro dos minis, para a cascata deles (--k, a partir do último) não mudar. */}
          {picking && status && (
            <StatusCard
              status={status}
              focus={props.focus}
              keyboard={picking.keyboard}
              // No Ocupado, quem recebe o foco é a camada dele.
              onStatus={(next, event) => (next === "busy" ? (props.onClose(), props.onStatus(next)) : choose(() => props.onStatus(next))(event))}
              onFocus={(minutes, event) => choose(() => props.onFocus(minutes))(event)}
              onClose={() => {
                setPicking(null);
                document.querySelector<HTMLElement>(".wf-mini-btn.is-chosen")?.focus();
              }}
            />
          )}
          {officeItems({ desk, status: status !== null, note: props.note !== undefined, schedule: props.onSchedule !== undefined, decor: props.onDecorate !== undefined }).map(mini)}
        </Minis>
      )}
      <StackButton paper="azul" icon="escritorio" label={t("office.menu")} open={props.open} onClick={props.onToggle} />
    </StackRow>
  );
}
