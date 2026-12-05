import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useEffect, useRef } from "preact/hooks";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { nextFocusIndex } from "./focus-trap";
import { t } from "../i18n";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';

/**
 * `locked`: no meio de algo que não pode ser largado (o salvar do Personalizar), o modal não fecha — nem pelo "Fechar", nem por Esc, nem pelo fundo.
 * O foco fica preso no modal: ao abrir, vai para o primeiro controle (se nenhum já o pegou); Tab e Shift+Tab giram dentro dele; ao fechar,
 * volta para quem estava com o foco antes (um botão aberto pelo teclado). Sem isso o Tab chegava ao chat atrás, e o Esc ia para ele.
 */
export function Modal({
  title,
  onClose,
  children,
  locked = false,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  locked?: boolean;
  /** Largo (o Personalizar): até 1100 px, com o jogo atrás escurecido e borrado. */
  wide?: boolean;
}) {
  // Só fecha pelo fundo se o botão desceu e subiu no fundo: selecionar um token arrastando e soltar fora não fecha.
  const pressedOnBackdrop = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = dialog.current;
    if (box && !box.contains(document.activeElement)) box.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !box) return;
      // checkVisibility pega também visibility:hidden e content-visibility; offsetParent sozinho não.
      const visible = (element: HTMLElement) => (typeof element.checkVisibility === "function" ? element.checkVisibility({ visibilityProperty: true }) : element.offsetParent !== null);
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => visible(element) || element === document.activeElement);
      if (items.length === 0) return;
      event.preventDefault();
      items[nextFocusIndex(items.length, items.indexOf(document.activeElement as HTMLElement), event.shiftKey)]!.focus();
    };
    document.addEventListener("keydown", onTab, true);
    return () => {
      document.removeEventListener("keydown", onTab, true);
      if (before?.isConnected && before !== document.body) before.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !lockedRef.current) onClose();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  // Direto no body: dentro da pilha do canto (o modal das pastas), o z-index do fundo valeria só lá dentro, e o chat ficaria por cima.
  return createPortal(
    <div
      class={wide ? "modal-backdrop wide" : "modal-backdrop"}
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pressedOnBackdrop.current && event.target === event.currentTarget && !lockedRef.current) onClose();
        pressedOnBackdrop.current = false;
      }}
    >
      <div class={wide ? "modal wide" : "modal"} role="dialog" aria-modal="true" aria-label={title} ref={dialog}>
        <header>
          <h2 class="wf-titulo">{title}</h2>
          <PostIt paper="escuro-2" size="pequeno" class="modal-close" label={t("modal.close")} disabled={locked} onClick={onClose}>
            <Icon name="fechar" size={18} />
          </PostIt>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
