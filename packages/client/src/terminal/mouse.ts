import { WHEEL_MAX_LINES } from "@workforces/protocol";

/** Um toque da roda do mouse no Chromium: 100 px, três linhas. */
const PIXELS_PER_NOTCH = 100;
const LINES_PER_NOTCH = 3;
/** A roda que anda por páginas (uma opção do sistema): quase uma tela. */
const LINES_PER_PAGE = 20;

/** Junta os pedacinhos da roda (o touchpad manda muitos) em linhas inteiras do terminal (#170). */
export class WheelLines {
  /** Em centésimos de linha, para os pedacinhos somarem certo. */
  private rest = 0;

  add(event: Pick<WheelEvent, "deltaY" | "deltaMode">): number {
    const perUnit = event.deltaMode === 0 ? LINES_PER_NOTCH / PIXELS_PER_NOTCH : event.deltaMode === 1 ? 1 : LINES_PER_PAGE;
    if (Math.sign(event.deltaY) !== Math.sign(this.rest)) this.rest = 0;
    this.rest += event.deltaY * perUnit * 100;
    // O arredondamento só tira a sobra da conta em vírgula flutuante.
    const lines = Math.trunc(Math.round(this.rest) / 100);
    this.rest -= lines * 100;
    if (Math.abs(lines) > WHEEL_MAX_LINES) {
      this.rest = 0;
      return Math.sign(lines) * WHEEL_MAX_LINES;
    }
    // `+ 0`: nunca -0.
    return lines + 0;
  }
}

/** A célula da grade num ponto da janela; `rect` é a grade como está na tela, já encolhida se for o caso. */
export function cellAt(
  point: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
  cols: number,
  rows: number,
): { col: number; row: number } {
  const index = (at: number, size: number, count: number) => (size > 0 ? Math.min(count - 1, Math.max(0, Math.floor((at / size) * count))) : 0);
  return { col: index(point.clientX - rect.left, rect.width, cols), row: index(point.clientY - rect.top, rect.height, rows) };
}
