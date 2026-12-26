type Size = { width: number; height: number };
type Spot = { left: number; top: number };

/** A distância da barra até a peça, e entre ela e o motivo. */
const GAP = 14;
const NOTE_GAP = 10;

/**
 * Onde ficam, na tela, a barra da peça na mão (as cores, girar e tirar) e o motivo de ela não caber (`note`), sem cobrir a peça: a
 * barra embaixo e o motivo em cima; sem espaço de um lado, os dois vão para o outro.
 */
export function barSpot(piece: { x0: number; y0: number; x1: number; y1: number }, bar: Size, note: Size | null, area: { left: number; right: number; top: number; bottom: number }): { bar: Spot; note: Spot } {
  const middle = (piece.x0 + piece.x1) / 2;
  const across = (size: Size) => Math.max(area.left, Math.min(middle - size.width / 2, area.right - size.width));
  const down = (top: number, size: Size) => Math.max(area.top, Math.min(top, area.bottom - size.height));
  const chip = note ?? { width: 0, height: 0 };
  const chipRoom = note ? note.height + NOTE_GAP : 0;
  const at = (barTop: number, noteTop: number) => ({ bar: { left: across(bar), top: down(barTop, bar) }, note: { left: across(chip), top: down(noteTop, chip) } });

  const above = piece.y0 - area.top;
  const below = area.bottom - piece.y1;
  const y0 = Math.min(piece.y0, area.bottom);
  const y1 = Math.max(piece.y1, area.top);
  if (below >= GAP + bar.height && above >= chipRoom) return at(piece.y1 + GAP, piece.y0 - NOTE_GAP - chip.height);
  // Os dois do mesmo lado: o motivo junto da peça embaixo, e por cima da barra em cima.
  if (above >= below) return at(y0 - GAP - bar.height, y0 - GAP - bar.height - chipRoom);
  return at(y1 + (note ? NOTE_GAP + chipRoom : GAP), y1 + NOTE_GAP);
}
