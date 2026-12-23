import { bubbleAt, roomAt, type DeskStates, type OfficeMap, type Point, type Rect } from "@workforces/protocol";

/** As zonas em que esta pessoa não pode entrar agora (#109): as mesas fechadas dos outros, menos a que já a tem dentro. */
export function blockedZones(map: Pick<OfficeMap, "desks">, desks: DeskStates, userId: number, at: Point): Rect[] {
  const inside = bubbleAt(map, desks, at)?.id;
  return map.desks
    .filter(({ id }) => {
      const desk = desks.get(id);
      return desk !== undefined && desk.closed && desk.ownerId !== null && desk.ownerId !== userId && id !== inside;
    })
    .map((desk) => desk.zone);
}

/** As salas fechadas para esta pessoa (#122), menos a que já a tem dentro: parede no caminho automático. */
export function shutRooms(map: Pick<OfficeMap, "rooms">, shut: (room: string) => boolean, at: Point): Rect[] {
  const inside = roomAt(map, at);
  return map.rooms.filter(({ id }) => id !== inside && shut(id)).map((room) => room.zone);
}

/**
 * A velocidade sem a parte que entraria numa mesa fechada (#109): na diagonal, desliza pela borda em vez de travar. Olha
 * `seconds` à frente e confere a posição arredondada, que é a que vai para o servidor.
 */
export function keepOut(refuses: (to: Point) => boolean, at: Point, velocity: Point, seconds: number): Point {
  const enters = (x: number, y: number) => refuses({ x: Math.round(at.x + x * seconds), y: Math.round(at.y + y * seconds) });
  if (!enters(velocity.x, velocity.y)) return velocity;
  if (velocity.x !== 0 && !enters(velocity.x, 0)) return { x: velocity.x, y: 0 };
  if (velocity.y !== 0 && !enters(0, velocity.y)) return { x: 0, y: velocity.y };
  return { x: 0, y: 0 };
}
