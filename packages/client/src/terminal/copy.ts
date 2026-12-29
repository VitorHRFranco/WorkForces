import type { IBufferRange, Terminal } from "@xterm/xterm";

/**
 * O que o terminal faz com cada tecla (falso = não chega ao programa): Ctrl+C com texto selecionado copia e tira a seleção, e
 * só interrompe o agente sem ela; Ctrl+Shift+C só copia.
 */
export function copyKeys(term: Pick<Terminal, "hasSelection" | "clearSelection">, copy: () => void): (event: KeyboardEvent) => boolean {
  // O Ctrl+C que copiou ainda está apertado: a repetição dele já não acha seleção, e interromperia o agente.
  let held = false;
  return (event) => {
    if (event.type === "keyup" || (event.type === "keydown" && !event.repeat)) held = false;
    if (!event.ctrlKey || event.altKey || event.metaKey || !isC(event)) return true;
    if (!event.shiftKey && !term.hasSelection() && !held) return true;
    event.preventDefault();
    if (event.type === "keydown" && !event.repeat) {
      copy();
      held = true;
      if (!event.shiftKey) term.clearSelection();
    }
    return false;
  };
}

/** Num teclado sem letras latinas (o russo, o grego), vale a posição da tecla, como nos atalhos do navegador. */
function isC(event: KeyboardEvent): boolean {
  return event.key.toLowerCase() === "c" || (event.code === "KeyC" && !/^[a-z]$/i.test(event.key));
}

/** A tela andou: as linhas que chegaram trocaram o texto debaixo da seleção, que marcaria outra coisa. */
export function textMoved(selection: IBufferRange | undefined, lines: readonly (readonly [number, string])[]): boolean {
  return selection !== undefined && lines.some(([row]) => row >= selection.start.y && row <= selection.end.y);
}

/**
 * Selecionar e soltar copia, para quem digita e para quem só assiste (#170). O texto já chega ao painel com os segredos
 * mascarados. Devolve como desligar.
 */
export function listenToCopy(term: Terminal, onCopied: () => void): () => void {
  const screen = term.element!.querySelector<HTMLElement>(".xterm-screen")!;
  const copy = () => {
    const text = term.getSelection();
    // Só espaços: não troca o que a pessoa já tinha copiado.
    if (text.trim() === "") return;
    navigator.clipboard.writeText(text).then(onCopied, () => undefined);
  };
  let pressed = false;
  const onDown = (event: MouseEvent) => {
    if (event.button === 0) pressed = true;
  };
  const onUp = (event: MouseEvent) => {
    if (event.button !== 0 || !pressed) return;
    pressed = false;
    copy();
  };
  term.attachCustomKeyEventHandler(copyKeys(term, copy));

  // Com a grade encolhida, o xterm mede a letra do tamanho original: a posição que ele lê precisa ser a da grade inteira.
  // Os nossos ouvintes leem a de verdade antes, na captura; o xterm ouve o apertar em volta da grade e o resto no documento.
  const unscale = (event: MouseEvent) => {
    const rect = screen.getBoundingClientRect();
    const scale = rect.width / screen.offsetWidth;
    if (!(scale > 0) || scale > 0.999) return;
    const at = { clientX: rect.left + (event.clientX - rect.left) / scale, clientY: rect.top + (event.clientY - rect.top) / scale };
    Object.defineProperties(event, { clientX: { value: at.clientX }, clientY: { value: at.clientY } });
  };
  const page = document.body;
  // Só enquanto o botão está apertado: fora disso, a posição é da página toda.
  const onDrag = (event: MouseEvent) => {
    if (pressed) unscale(event);
  };

  screen.addEventListener("mousedown", onDown, true);
  screen.addEventListener("mousedown", unscale);
  page.addEventListener("mousemove", onDrag);
  window.addEventListener("mouseup", onUp);
  return () => {
    screen.removeEventListener("mousedown", onDown, true);
    screen.removeEventListener("mousedown", unscale);
    page.removeEventListener("mousemove", onDrag);
    window.removeEventListener("mouseup", onUp);
  };
}
