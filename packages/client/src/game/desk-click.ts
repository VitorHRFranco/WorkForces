import { deskAt, type OfficeMap, type Point } from "@workforces/protocol";

/** O clique (em coordenadas do mapa) caiu na zona da própria mesa? Sem mesa (escritório lotado), nunca. */
export function ownDeskClicked(map: OfficeMap, point: Point, myDeskId: string | null): boolean {
  return myDeskId !== null && deskAt(map, point)?.id === myDeskId;
}
