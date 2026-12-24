import { inZone, type MapBoard, type OfficeMap, type Point } from "@workforces/protocol";

/** Quanto abaixo do quadro a pessoa para: já no chão, de frente para a parede. */
const BOARD_FRONT_PX = 40;

/** O quadro na parede sob o ponto (#119). */
export function boardAt(map: Pick<OfficeMap, "boards">, point: Point | null): MapBoard | null {
  return point === null ? null : (map.boards.find((board) => inZone(board.zone, point)) ?? null);
}

/** Onde parar para usar o quadro: na frente dele. */
export function boardSpot({ zone }: MapBoard): Point {
  return { x: zone.x + zone.width / 2, y: zone.y + zone.height + BOARD_FRONT_PX };
}
