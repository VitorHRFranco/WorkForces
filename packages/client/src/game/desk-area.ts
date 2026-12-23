import { zoneDistance, type DeskStates, type OfficeMap, type Point, type Rect } from "@workforces/protocol";

/** A que distância da borda a área da mesa de alguém aparece no chão (#109), em pixels do mapa. */
export const DESK_NEAR_PX = 48;

export interface DeskArea {
  deskId: string;
  zone: Rect;
  closed: boolean;
}

/** As mesas com dono cuja área aparece para quem está em `at` (#109). */
export function shownAreas(map: Pick<OfficeMap, "desks">, desks: DeskStates, at: Point): DeskArea[] {
  return map.desks.flatMap(({ id, zone }) => {
    const desk = desks.get(id);
    if (!desk || desk.ownerId === null || zoneDistance(zone, at) > DESK_NEAR_PX) return [];
    return [{ deskId: id, zone, closed: desk.closed }];
  });
}
