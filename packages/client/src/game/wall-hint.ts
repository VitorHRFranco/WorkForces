import { pieceImage, type OfficeMap, type Rect } from "@workforces/protocol";
import { meetingTvs } from "./meeting-tv";

/** Quanto dura o retângulo suave em volta da TV e do quadro para quem entra na sala (#150), e quantas vezes ele acende. */
export const WALL_HINT_MS = 2_700;
const BLINKS = 3;

/** O que dá para clicar na parede desta sala: a TV, num servidor com reuniões, e o quadro, num com quadro. */
export function hintRects(map: Pick<OfficeMap, "props" | "rooms" | "boards">, room: string, has: { tv: boolean; board: boolean }): Rect[] {
  const tvs = has.tv ? meetingTvs(map).filter((tv) => tv.room === room) : [];
  const boards = has.board ? map.boards.filter((board) => board.room === room) : [];
  return [...tvs.map(({ prop }) => pieceImage(prop)), ...boards.map(({ zone }) => zone)];
}

/** Já dá para ver o que vai piscar? Tudo junto na tela; se não cabe junto (zoom perto numa janela estreita), basta um. */
export function hintInView(rects: readonly Rect[], view: Rect): boolean {
  const seen = rects.filter((rect) => rect.x >= view.x && rect.y >= view.y && rect.x + rect.width <= view.x + view.width && rect.y + rect.height <= view.y + view.height);
  const span = Math.max(...rects.map((rect) => rect.x + rect.width)) - Math.min(...rects.map((rect) => rect.x));
  return seen.length > 0 && (seen.length === rects.length || span > view.width);
}

/** O quanto o retângulo aparece, de 0 a 1, tanto tempo depois de começar; sem as animações, ele não pisca. */
export function wallHint(elapsed: number, animated: boolean): number {
  if (elapsed < 0 || elapsed > WALL_HINT_MS) return 0;
  return animated ? Math.sin((Math.PI * BLINKS * elapsed) / WALL_HINT_MS) ** 2 : 1;
}
