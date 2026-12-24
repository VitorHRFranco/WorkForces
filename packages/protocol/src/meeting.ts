import { z } from "zod";
import { zoneDistance } from "./desk-bubble.js";
import { DOOR_FOOT, roomAt, type MapDoor, type OfficeMap, type Point } from "./map.js";

/** O servidor entende a reunião fechada (#122): um servidor antigo derruba quem manda as mensagens dela. */
export const FEATURE_MEETING = "meeting";
/** Quanto quem conduz a reunião pode ficar fora da sala antes de ela passar para outra pessoa (#122). */
export const HOST_AWAY_MS = 30_000;
/** O servidor entende a batida na porta (#123): um servidor antigo derruba quem manda as mensagens dela. */
export const FEATURE_KNOCK = "knock";
/** Quanto uma batida espera a resposta de quem conduz (#123). */
export const KNOCK_WAIT_MS = 60_000;
/** O intervalo entre duas batidas da mesma pessoa na mesma sala (#123). */
export const KNOCK_GAP_MS = 30_000;
/** A que distância da porta dá para bater (#123), em pixels do mapa. */
export const KNOCK_NEAR_PX = 24;

const room = z.string().max(40);
const personId = z.number().int().min(1);

/** A reunião de uma sala (#122), do ponto de vista de quem recebe. */
export const MeetingInfo = z.object({
  room,
  hostId: personId,
  hostName: z.string(),
  /** Fechada: só entra quem tem convite. */
  closed: z.boolean(),
  /** Você pode entrar com ela fechada: conduz a reunião ou foi convidado. */
  invited: z.boolean(),
  /** Quem tem convite; vem preenchido só para quem conduz. */
  guests: z.array(personId).max(1000),
  /** Quem bateu e espera a resposta (#123), na ordem; só para quem conduz. */
  knocks: z.array(z.object({ id: personId, name: z.string() })).max(1000).optional(),
  /** O quadro reservado desta reunião tem algo que será apagado ao abrir a porta ou encerrar (#119); só para quem conduz. */
  boardUsed: z.literal(true).optional(),
});
export type MeetingInfo = z.infer<typeof MeetingInfo>;

/** App → servidor. O servidor confere tudo: quem conduz, quem está na sala e quem tem convite. */
export const MeetingStart = z.object({ type: z.literal("meetingStart"), room });
export const MeetingInvite = z.object({ type: z.literal("meetingInvite"), room, toId: personId });
export const MeetingDecline = z.object({ type: z.literal("meetingDecline"), room });
export const MeetingClose = z.object({ type: z.literal("meetingClose"), room, closed: z.boolean() });
export const MeetingEnd = z.object({ type: z.literal("meetingEnd"), room });
/** Bater na porta da sala fechada (#123), e a resposta de quem conduz. */
export const Knock = z.object({ type: z.literal("knock"), room });
export const KnockAnswer = z.object({ type: z.literal("knockAnswer"), room, fromId: personId, letIn: z.boolean() });

/** Servidor → app; um app antigo ignora. `meeting` null: a reunião acabou. */
export const MeetingUpdated = z.object({ type: z.literal("meetingUpdated"), room, meeting: MeetingInfo.nullable() });
export const MeetingInvited = z.object({ type: z.literal("meetingInvited"), room, fromId: personId, name: z.string() });
/** O que houve com o convite. `busy`: ele vale, mas a pessoa só o vê ao voltar. */
export const MeetingInviteOutcome = z.enum(["sent", "busy", "offline", "declined", "tooSoon"]);
export type MeetingInviteOutcome = z.infer<typeof MeetingInviteOutcome>;
/** Alguém bateu (#123): vai a todos na sala, que ouvem, e a quem conduz. */
export const Knocked = z.object({ type: z.literal("knocked"), room, fromId: personId, name: z.string() });
/** O que houve com a sua batida. `busy`: quem conduz está Ocupado, e ninguém ouviu. */
export const KnockOutcome = z.enum(["sent", "letIn", "notNow", "noAnswer", "busy", "tooSoon"]);
export type KnockOutcome = z.infer<typeof KnockOutcome>;
export const KnockResult = z.object({ type: z.literal("knockResult"), room, result: KnockOutcome });
export const MeetingInviteResult = z.object({ type: z.literal("meetingInviteResult"), toId: personId, result: MeetingInviteOutcome });

/**
 * Ir de `from` (null: acabou de chegar) para `to` é entrar numa sala fechada para esta pessoa (#122)? Quem já está dentro anda e
 * sai à vontade. A mesma regra no servidor, que garante, e no app, que para na porta.
 */
export function roomRefuses(map: Pick<OfficeMap, "rooms">, shut: (room: string) => boolean, from: Point | null, to: Point): boolean {
  const target = roomAt(map, to);
  if (target === null || !shut(target)) return false;
  return from === null || roomAt(map, from) !== target;
}

/** A porta inteira de uma sala: o vão e as folhas. */
export function doorRect({ zone }: Pick<MapDoor, "zone">): MapDoor["zone"] {
  return { ...zone, height: DOOR_FOOT };
}

/** Do lado de fora, perto o bastante para bater na porta desta sala (#123). Sala sem porta no mapa: perto da borda dela. */
export function atDoorOf(map: Pick<OfficeMap, "doors" | "rooms">, roomId: string, at: Point): boolean {
  const target = map.rooms.find((candidate) => candidate.id === roomId);
  if (!target || roomAt(map, at) === roomId) return false;
  const doors = map.doors.filter((door) => door.room === roomId).map(doorRect);
  return (doors.length > 0 ? doors : [target.zone]).some((zone) => zoneDistance(zone, at) <= KNOCK_NEAR_PX);
}
