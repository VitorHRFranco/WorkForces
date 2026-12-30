import { type TerminalMouse, WHEEL_MAX_LINES } from "@workforces/protocol";
import type { Terminal } from "@xterm/xterm";
import { cellAt, WheelLines } from "./mouse";

/**
 * A roda e o clique de quem pode digitar (#170). A roda sai no máximo uma vez por quadro da tela. Clique é apertar e soltar o
 * botão esquerdo na mesma célula, sem outra tecla: arrastar seleciona, o segundo de um duplo escolhe a palavra, e o que só
 * tira uma seleção não chega ao programa. Mover o mouse não manda nada. Devolve como desligar.
 */
export function listenToMouse(term: Terminal, onMouse: (mouse: TerminalMouse) => void): () => void {
  const screen = term.element!.querySelector<HTMLElement>(".xterm-screen")!;
  const cell = (event: MouseEvent) => cellAt(event, screen.getBoundingClientRect(), term.cols, term.rows);
  const wheel = new WheelLines();
  let lines = 0;
  let at = { col: 0, row: 0 };
  let frame = 0;
  const flush = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (lines === 0) return;
    // O texto vai andar debaixo da seleção: ela marcaria outra coisa.
    term.clearSelection();
    onMouse({ kind: "wheel", lines: Math.max(-WHEEL_MAX_LINES, Math.min(WHEEL_MAX_LINES, lines)), ...at });
    lines = 0;
  };
  // `false`: o xterm não faz mais nada com ela (sem histórico, ele a transformaria em setas).
  term.attachCustomWheelEventHandler((event) => {
    event.preventDefault();
    if (event.ctrlKey) return false;
    lines += wheel.add(event);
    at = cell(event);
    if (lines !== 0 && frame === 0) frame = requestAnimationFrame(flush);
    return false;
  });

  let pressed: { col: number; row: number } | null = null;
  const onDown = (event: MouseEvent) => {
    const plain = event.button === 0 && event.detail === 1 && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey;
    pressed = plain && !term.hasSelection() ? cell(event) : null;
  };
  const onUp = (event: MouseEvent) => {
    const from = pressed;
    pressed = null;
    if (from === null || event.button !== 0 || term.hasSelection() || !screen.contains(event.target as Node)) return;
    const to = cell(event);
    if (to.col !== from.col || to.row !== from.row) return;
    flush();
    onMouse({ kind: "click", ...to });
  };
  // Antes do xterm, que ao apertar já tira a seleção.
  screen.addEventListener("mousedown", onDown, true);
  window.addEventListener("mouseup", onUp, true);
  return () => {
    cancelAnimationFrame(frame);
    screen.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("mouseup", onUp, true);
  };
}
