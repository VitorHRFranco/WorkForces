import { useLayoutEffect, useRef } from "preact/hooks";

/** Um menu solto na página: o Esc e um clique fora dele o fecham. */
export function useDismiss(box: { current: HTMLElement | null }, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    // Antes de todos: o Esc fecha só o menu (nem a pausa abre, nem o terminal atrás o recebe).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) closeRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, []);
}
