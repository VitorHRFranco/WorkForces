import { inZone, type MapBoard, type OfficeMap, type Point } from "@workforces/protocol";

/** O quadro na parede sob o ponto (#119). */
export function boardAt(map: Pick<OfficeMap, "boards">, point: Point | null): MapBoard | null {
  return point === null ? null : (map.boards.find((board) => inZone(board.zone, point)) ?? null);
}
