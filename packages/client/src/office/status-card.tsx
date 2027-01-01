import type { Focus } from "@workforces/protocol";
import { useLayoutEffect, useRef } from "preact/hooks";
import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { FOCUS_MINUTES } from "./focus";
import type { ChosenStatus } from "./status-signal";

/** Entre o cartão e a borda da janela. */
const MARGIN = 8;

/**
 * As três opções de status (#177), em cima do mini dele: Disponível, Em foco (com o tempo) e Ocupado. O Esc com o foco dentro
 * fecha só o cartão. `keyboard`: aberto pelo teclado, o foco entra nele.
 */
export function StatusCard(props: {
  status: ChosenStatus;
  focus: Focus | null;
  keyboard: boolean;
  onStatus: (next: ChosenStatus, event: MouseEvent) => void;
  onFocus: (minutes: number | null, event: MouseEvent) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = box.current!;
    // Com um painel aberto ou numa janela estreita, o mini chega perto da borda esquerda.
    const out = MARGIN - card.getBoundingClientRect().left;
    if (out > 0) card.style.marginLeft = `${out}px`;
    if (props.keyboard) card.querySelector("button")?.focus();
  }, []);
  const current = props.focus ? "focus" : props.status;
  const option = (status: ChosenStatus, hint?: string) => (
    <button type="button" class="status-option" aria-pressed={current === status} onClick={(event) => props.onStatus(status, event)}>
      <span class={`wf-status-dot is-${status}`} aria-hidden="true" />
      <strong>{t(`status.${status}`)}</strong>
      {hint !== undefined && <small>{hint}</small>}
    </button>
  );
  return (
    <div
      class="status-card"
      ref={box}
      role="group"
      aria-label={t("status.pick")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
      }}
    >
      {option("available")}
      <div class={current === "focus" ? "status-option is-current" : "status-option"} role="group" aria-label={t("status.focus")}>
        <span class="wf-status-dot is-focus" aria-hidden="true" />
        <strong>{t("status.focus")}</strong>
        <small>{t("focus.hint")}</small>
        <div class="focus-times">
          {FOCUS_MINUTES.map((minutes, index) => (
            <PostIt
              key={minutes}
              paper={index === 0 ? "roxo" : "escuro-2"}
              size="pequeno"
              class="wf-botao"
              label={minutes === null ? t("focus.startNoLimit") : t("focus.startMinutes", { count: minutes })}
              hint={null}
              onClick={(event) => props.onFocus(minutes, event)}
            >
              {minutes === null ? t("focus.noLimit") : t("focus.minutes", { count: minutes })}
            </PostIt>
          ))}
        </div>
      </div>
      {option("busy", t("status.busyHint"))}
    </div>
  );
}
