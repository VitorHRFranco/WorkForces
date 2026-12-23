import type { DeskInfo } from "./client.js";
import { roomAt, type DeskSpot, type OfficeMap, type Point, type Rect } from "./map.js";
import { voiceGain } from "./voice.js";

/** Da borda da mesa aberta até o silêncio, para fora (#109), em pixels do mapa. */
export const DESK_FADE_PX = 48;

/** O que as regras precisam saber de cada mesa: de quem é e se está fechada. */
export interface DeskStates {
  get(deskId: string): Pick<DeskInfo, "ownerId" | "closed"> | undefined;
}

/**
 * O ponto está na área desta mesa (#109)? A borda da direita e a de baixo ficam de fora: as mesas do mapa se encostam, e na
 * divisa cada ponto é de uma só. Sem isso, a voz de quem está nela sairia da mesa fechada.
 */
export function inDeskArea(zone: Rect, point: Point): boolean {
  return point.x >= zone.x && point.x < zone.x + zone.width && point.y >= zone.y && point.y < zone.y + zone.height;
}

/** A mesa com dono sob o ponto (#109); null em mesa livre, que é chão comum, ou fora de mesa. */
export function bubbleAt(map: Pick<OfficeMap, "desks">, desks: DeskStates, point: Point): DeskSpot | null {
  const desk = map.desks.find((candidate) => inDeskArea(candidate.zone, point));
  return desk && (desks.get(desk.id)?.ownerId ?? null) !== null ? desk : null;
}

/** Distância do ponto ao retângulo; 0 dentro dele. */
export function zoneDistance(zone: Rect, point: Point): number {
  const dx = Math.max(zone.x - point.x, 0, point.x - (zone.x + zone.width));
  const dy = Math.max(zone.y - point.y, 0, point.y - (zone.y + zone.height));
  return Math.hypot(dx, dy);
}

/**
 * Ir de `from` (null: acabou de chegar) para `to` é entrar na mesa fechada de outra pessoa (#109)? Quem já está dentro anda e
 * sai à vontade. A mesma regra no servidor, que garante, e no app, que para na borda.
 */
export function deskRefuses(map: Pick<OfficeMap, "desks">, desks: DeskStates, userId: number, from: Point | null, to: Point): boolean {
  const desk = bubbleAt(map, desks, to);
  if (!desk) return false;
  const info = desks.get(desk.id)!;
  if (!info.closed || info.ownerId === userId) return false;
  return from === null || bubbleAt(map, desks, from)?.id !== desk.id;
}

/**
 * O volume entre duas pessoas (#89, #109), de 0 a 1. A sala isola. Na mesma mesa todos se ouvem por igual; a fechada não deixa
 * a voz passar, e a aberta só até `DESK_FADE_PX` da borda.
 */
export function hearingGain(map: Pick<OfficeMap, "rooms" | "desks">, desks: DeskStates, speaker: Point, listener: Point): number {
  const room = roomAt(map, speaker);
  if (room !== roomAt(map, listener)) return 0;
  if (room !== null) return 1;
  const from = bubbleAt(map, desks, speaker);
  const to = bubbleAt(map, desks, listener);
  if (from && from.id === to?.id) return 1;
  if ((from && desks.get(from.id)!.closed) || (to && desks.get(to.id)!.closed)) return 0;
  const byDistance = voiceGain(Math.hypot(speaker.x - listener.x, speaker.y - listener.y));
  if (!from && !to) return byDistance;
  const far = Math.max(from ? zoneDistance(from.zone, listener) : 0, to ? zoneDistance(to.zone, speaker) : 0);
  return Math.min(byDistance, Math.max(0, 1 - far / DESK_FADE_PX));
}
