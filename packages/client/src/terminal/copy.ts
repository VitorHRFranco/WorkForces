import type { Terminal } from "@xterm/xterm";

/**
 * Selecionar e soltar copia, para quem digita e para quem só assiste (#170). Ctrl+C com texto selecionado copia e tira a
 * seleção, e só interrompe o agente sem ela; Ctrl+Shift+C só copia. O texto já chega ao painel com os segredos mascarados.
 * Devolve como desligar.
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
  term.attachCustomKeyEventHandler((event) => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.key.toLowerCase() !== "c") return true;
    if (!event.shiftKey && !term.hasSelection()) return true;
    event.preventDefault();
    if (event.type === "keydown" && !event.repeat) {
      copy();
      if (!event.shiftKey) term.clearSelection();
    }
    return false;
  });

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
