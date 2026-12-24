import { z } from "zod";
import { roomAt, type OfficeMap, type Point } from "./map.js";

/** O servidor entende a reunião fechada (#122): um servidor antigo derruba quem manda as mensagens dela. */
export const FEATURE_MEETING = "meeting";
/** Quanto quem conduz a reunião pode ficar fora da sala antes de ela passar para outra pessoa (#122). */
export const HOST_AWAY_MS = 30_000;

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
});
export type MeetingInfo = z.infer<typeof MeetingInfo>;

/** App → servidor. O servidor confere tudo: quem conduz, quem está na sala e quem tem convite. */
export const MeetingStart = z.object({ type: z.literal("meetingStart"), room });
export const MeetingInvite = z.object({ type: z.literal("meetingInvite"), room, toId: personId });
export const MeetingDecline = z.object({ type: z.literal("meetingDecline"), room });
export const MeetingClose = z.object({ type: z.literal("meetingClose"), room, closed: z.boolean() });
export const MeetingEnd = z.object({ type: z.literal("meetingEnd"), room });

/** Servidor → app; um app antigo ignora. `meeting` null: a reunião acabou. */
export const MeetingUpdated = z.object({ type: z.literal("meetingUpdated"), room, meeting: MeetingInfo.nullable() });
export const MeetingInvited = z.object({ type: z.literal("meetingInvited"), room, fromId: personId, name: z.string() });
/** O que houve com o convite. `busy`: ele vale, mas a pessoa só o vê ao voltar. */
export const MeetingInviteOutcome = z.enum(["sent", "busy", "offline", "declined", "tooSoon"]);
export type MeetingInviteOutcome = z.infer<typeof MeetingInviteOutcome>;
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
