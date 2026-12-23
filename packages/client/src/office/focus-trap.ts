/**
 * Para onde o Tab leva o foco dentro de um modal com `count` controles: gira nas pontas. `current` −1 é o foco fora do modal,
 * que entra pelo primeiro (ou pelo último, com Shift+Tab).
 */
export function nextFocusIndex(count: number, current: number, backwards: boolean): number {
  if (current < 0) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}

/** Os `<input>` em que as setas para cima e para baixo não fazem nada: ali elas podem andar entre os controles. */
const NO_ARROWS = new Set(["checkbox", "button", "submit", "reset", "file"]);

/** O controle usa as setas para cima e para baixo por conta própria: campo de texto, volume, lista, opção, cor. */
export function ownsArrows(element: { tagName?: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!element) return false;
  const tag = element.tagName?.toUpperCase();
  if (tag === "INPUT") return !NO_ARROWS.has(element.type ?? "text");
  return tag === "TEXTAREA" || tag === "SELECT" || element.isContentEditable === true;
}
