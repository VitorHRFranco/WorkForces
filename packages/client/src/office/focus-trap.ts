/**
 * Para onde o Tab leva o foco dentro de um modal com `count` controles: gira nas pontas. `current` −1 é o foco fora do modal,
 * que entra pelo primeiro (ou pelo último, com Shift+Tab).
 */
export function nextFocusIndex(count: number, current: number, backwards: boolean): number {
  if (current < 0) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}
