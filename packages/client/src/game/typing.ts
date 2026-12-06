import { useEffect, useState } from "preact/hooks";

/** Campo de texto com foco: as teclas são de quem digita, não do jogo. */
export function isTypingTarget(element: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (!element) return false;
  const tag = element.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || element.isContentEditable === true;
}

/** true enquanto algum campo de texto da página (chat, modais) tem o foco. */
export function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const update = () => queueMicrotask(() => setTyping(isTypingTarget(document.activeElement as HTMLElement | null)));
    // focusout acontece antes de o foco chegar ao próximo elemento. Quando ele diz para onde vai (`relatedTarget`), decide
    // na hora: o jogo recebe o teclado sem esperar (a primeira seta depois do Esc no chat não se perde, #19).
    const leave = (event: FocusEvent) => {
      if (event.relatedTarget === null) setTyping(false);
      else update();
    };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", leave);
    };
  }, []);
  return typing;
}
