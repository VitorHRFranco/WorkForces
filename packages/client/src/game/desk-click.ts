import { deskAt, type DeskInfo, type OfficeMap, type Point, type Rect } from "@workforces/protocol";

/** O clique (em coordenadas do mapa) caiu na zona da própria mesa? Sem mesa (escritório lotado), nunca. */
export function ownDeskClicked(map: OfficeMap, point: Point, myDeskId: string | null): boolean {
  return myDeskId !== null && deskAt(map, point)?.id === myDeskId;
}

/** O clique caiu numa mesa livre (#63)? Devolve o id dela, para oferecer ficar com ela; mesa com dono ou fora de mesa, null. */
export function freeDeskClicked(map: OfficeMap, desks: ReadonlyMap<string, DeskInfo>, point: Point): string | null {
  const desk = deskAt(map, point);
  if (!desk) return null;
  const info = desks.get(desk.id);
  return info && info.ownerId === null ? desk.id : null;
}

/** A zona da mesa livre sob o ponteiro (#68), para o contorno branco; null em mesa com dono, fora de mesa, ou desligado. */
export function highlightedDesk(map: OfficeMap, desks: ReadonlyMap<string, DeskInfo>, point: Point, enabled: boolean): Rect | null {
  if (!enabled) return null;
  const id = freeDeskClicked(map, desks, point);
  return id === null ? null : map.desks.find((desk) => desk.id === id)!.zone;
}
