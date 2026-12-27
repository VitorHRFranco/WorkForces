import { createContext, type ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { useContext, useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import { Icon } from "../theme/icon";
import { PostIt } from "../theme/postit";
import { nextFocusIndex, ownsArrows } from "./focus-trap";
import { t } from "../i18n";

/**
 * Dentro do escritório (#117): as setas para cima e para baixo andam entre os controles do modal, e o Tab só anda quando há
 * campos. Fora dele, o Tab anda sempre e as setas rolam a página.
 */
export const InOffice = createContext(false);

const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])';

/**
 * `locked`: no meio de algo que não pode ser largado (o salvar do Personalizar), o modal não fecha — nem pelo "Fechar", nem por Esc, nem pelo fundo.
 * O foco fica preso no modal: ao abrir, vai para o primeiro controle (se nenhum já o pegou); Tab e Shift+Tab giram dentro dele; ao fechar,
 * volta para quem estava com o foco antes (um botão aberto pelo teclado). Sem isso o Tab chegava ao chat atrás, e o Esc ia para ele.
 */
export function Modal({
  title,
  onClose,
  onEscape,
  children,
  locked = false,
  wide = false,
  look,
  onBack,
  quietFocus = false,
  class: extra,
  badge,
  actions,
}: {
  title: string;
  onClose: () => void;
  /** Quando o Esc faz algo diferente de fechar o modal (ex.: voltar nas configurações da pausa, #80). */
  onEscape?: () => void;
  children: ComponentChildren;
  locked?: boolean;
  /** Largo (o Personalizar): até 1100 px, com o jogo atrás escurecido e borrado. */
  wide?: boolean;
  /** O menu do Esc (#82): "pausa" são só os post-its sobre o mapa; "ficha" é uma folha de papel estreita. Sem o "Fechar". */
  look?: "pausa" | "ficha";
  /** Uma seta "Voltar" antes do título. */
  onBack?: () => void;
  /** O item com o foco não sai do lugar até a pessoa usar o teclado para andar (o menu do Esc, #82). */
  quietFocus?: boolean;
  class?: string;
  /** Logo depois do título. */
  badge?: ComponentChildren;
  /** Os botões do cabeçalho, no lugar do "Fechar". */
  actions?: ComponentChildren;
}) {
  // Só fecha pelo fundo se o botão desceu e subiu no fundo: selecionar um token arrastando e soltar fora não fecha.
  const pressedOnBackdrop = useRef(false);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const onEscapeRef = useRef(onEscape ?? onClose);
  onEscapeRef.current = onEscape ?? onClose;
  const dialog = useRef<HTMLDivElement>(null);
  const inOffice = useContext(InOffice);
  const titleId = useId();

  useEffect(() => {
    // Lido aqui, depois da pintura, e não no render: um botão clicado com o mouse já perdeu o foco (o clique fora
    // tira), e devolvê-lo faria o Enter seguinte reabrir o modal em vez de abrir o chat. Se um filho já pôs o foco
    // lá dentro, o elemento some com o modal e nada é devolvido.
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = dialog.current;
    if (box && !box.contains(document.activeElement)) box.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onTab = (event: KeyboardEvent) => {
      const arrow = inOffice && (event.key === "ArrowUp" || event.key === "ArrowDown");
      if ((event.key !== "Tab" && !arrow) || !box) return;
      if (arrow && (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || ownsArrows(document.activeElement as HTMLElement | null))) return;
      // checkVisibility pega também visibility:hidden e content-visibility; offsetParent sozinho não.
      const visible = (element: HTMLElement) => (typeof element.checkVisibility === "function" ? element.checkVisibility({ visibilityProperty: true }) : element.offsetParent !== null);
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) => visible(element) || element === document.activeElement);
      if (items.length === 0) return;
      event.preventDefault();
      if (inOffice && !arrow && !items.some((element) => element.matches("input, select, textarea"))) return;
      items[nextFocusIndex(items.length, items.indexOf(document.activeElement as HTMLElement), arrow ? event.key === "ArrowUp" : event.shiftKey)]!.focus();
    };
    document.addEventListener("keydown", onTab, true);
    return () => {
      document.removeEventListener("keydown", onTab, true);
      if (returnTo?.isConnected && returnTo !== document.body) returnTo.focus();
    };
  }, []);

  // Entra e sai junto com o modal na tela. Num useEffect, o Preact só tira o ouvinte depois da pintura: o Esc logo depois de
  // trocar de modal ia para o que já tinha fechado, e a Pausa reabria atrás de Computadores (visto no Linux do CI).
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Um Esc já tratado por outro (o que abriu a pausa, #80) não fecha o modal: os efeitos podem rodar no meio do
      // evento que abriu o modal (visto no Linux do CI), e este listener pegaria o mesmo Esc.
      if (event.defaultPrevented) return;
      if (event.key === "Escape" && !event.repeat && !lockedRef.current) onEscapeRef.current();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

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
      <div class={["modal", wide ? "wide" : "", look ? `is-${look}` : "", quietFocus ? "is-foco-calmo" : "", extra ?? ""].filter(Boolean).join(" ")} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={dialog}>
        <header>
          {onBack && (
            <PostIt paper="amarelo" size="pequeno" class="modal-back" label={t("pause.back")} onClick={onBack}>
              <Icon name="voltar" size={18} />
            </PostIt>
          )}
          <h2 id={titleId} class="wf-titulo">{title}</h2>
          {badge}
          {actions}
          {look === undefined && actions === undefined && (
            <PostIt paper="escuro-2" size="pequeno" class="modal-close" label={t("modal.close")} disabled={locked} onClick={onClose}>
              <Icon name="fechar" size={18} />
            </PostIt>
          )}
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
