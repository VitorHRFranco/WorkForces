import { z } from "zod";

/** O servidor entende reuniões marcadas (#124): um servidor antigo derruba quem manda as mensagens delas. */
export const FEATURE_SCHEDULE = "schedule";
/** Quanto antes do início sai o lembrete (`soon`) e já vale entrar na sala para começar a reunião (#124). */
export const SCHEDULE_REMIND_MS = 5 * 60_000;
/** Durações aceitas para uma reunião marcada, em minutos (#124). */
export const SCHEDULE_DURATIONS = [15, 30, 45, 60, 90] as const;
/** Até quantas letras (code points) cabe o assunto da reunião marcada (#124). */
export const SCHEDULE_TITLE_MAX = 60;
/** Até quantos convidados por reunião marcada (#124). */
export const SCHEDULE_GUESTS_MAX = 50;
/** Até quantas reuniões futuras cada pessoa pode manter marcadas (#124). */
export const SCHEDULE_MINE_MAX = 20;
/** Até quanto à frente dá para marcar uma reunião (#124): 60 dias. */
export const SCHEDULE_AHEAD_MS = 60 * 86_400_000;

const SCHEDULE_FORBIDDEN = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const LONE_SURROGATE = /\p{Cs}/u;
const SCHEDULE_VISIBLE = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800]/u;

const room = z.string().min(1).max(40);
const personId = z.number().int().min(1);
const meetingId = z.number().int().min(1);
const timestamp = z.number().int().min(0);

/** Duração válida em minutos (#124). */
export const ScheduleDuration = z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60), z.literal(90)]);
export type ScheduleDuration = z.infer<typeof ScheduleDuration>;

/** Assunto da reunião marcada (#124): uma linha curta, sem caracteres de controle, sem espaços nas pontas e com até 60 letras. */
export const ScheduleTitle = z
  .string()
  .min(1)
  .max(SCHEDULE_TITLE_MAX * 2)
  .refine((text) => Array.from(text).length <= SCHEDULE_TITLE_MAX, "até 60 caracteres")
  .refine((text) => text === text.trim(), "sem espaços nas pontas")
  .refine((text) => !SCHEDULE_FORBIDDEN.test(text) && !LONE_SURROGATE.test(text), "sem caracteres de controle")
  .refine((text) => SCHEDULE_VISIBLE.test(text), "precisa de algum caractere visível");

/** Conta ativa do escritório, com id e nome (#124). */
export const SchedulePerson = z.object({ id: personId, name: z.string() });
export type SchedulePerson = z.infer<typeof SchedulePerson>;

/** Um convidado na reunião marcada e se ele clicou em "Não vou" (#124). */
export const ScheduleGuest = z.object({ id: personId, name: z.string(), declined: z.boolean() });
export type ScheduleGuest = z.infer<typeof ScheduleGuest>;

/** Uma reunião marcada (#124): só vai para quem marcou e para os convidados. `startsAt` em ms UTC. */
export const ScheduledMeeting = z.object({
  id: meetingId,
  room,
  title: z.string(),
  startsAt: timestamp,
  minutes: z.number().int().min(1),
  host: SchedulePerson,
  guests: z.array(ScheduleGuest).max(SCHEDULE_GUESTS_MAX),
});
export type ScheduledMeeting = z.infer<typeof ScheduledMeeting>;

/** Horário ocupado para quem não foi convidado (#124). `id` só vem para dono e admins, que podem cancelar sem ver assunto nem nomes. */
export const BusySlot = z.object({
  id: meetingId.optional(),
  room,
  startsAt: timestamp,
  minutes: z.number().int().min(1),
});
export type BusySlot = z.infer<typeof BusySlot>;

/** App → servidor (#124). Só vai a um servidor que anunciou `FEATURE_SCHEDULE`. */
export const ScheduleOpen = z.object({ type: z.literal("scheduleOpen") });
export const ScheduleCreate = z.object({
  type: z.literal("scheduleCreate"),
  room,
  title: ScheduleTitle,
  startsAt: timestamp,
  minutes: ScheduleDuration,
  guests: z.array(personId).max(SCHEDULE_GUESTS_MAX),
});
export const ScheduleCancel = z.object({ type: z.literal("scheduleCancel"), id: meetingId });
export const ScheduleDecline = z.object({ type: z.literal("scheduleDecline"), id: meetingId });

/** Servidor → app (#124); um app antigo ignora. `people` só vem em resposta a `scheduleOpen`. */
export const ScheduleList = z.object({
  type: z.literal("scheduleList"),
  mine: z.array(ScheduledMeeting),
  busy: z.array(BusySlot),
  people: z.array(SchedulePerson).optional(),
});
export const ScheduleOutcome = z.enum(["created", "clash", "past", "tooFar", "tooMany"]);
export type ScheduleOutcome = z.infer<typeof ScheduleOutcome>;
export const ScheduleResult = z.object({
  type: z.literal("scheduleResult"),
  result: ScheduleOutcome,
  clash: BusySlot.optional(),
});
export const ScheduleAlertKind = z.enum(["soon", "now", "cancelled"]);
export type ScheduleAlertKind = z.infer<typeof ScheduleAlertKind>;
export const ScheduleAlert = z.object({
  type: z.literal("scheduleAlert"),
  kind: ScheduleAlertKind,
  meeting: ScheduledMeeting,
  /** Quem cancelou, quando não foi quem marcou (o dono ou um admin). */
  by: z.string().optional(),
});

/** Dois horários ocupam a mesma sala ao mesmo tempo (#124)? Acabar exatamente quando o outro começa não conflita. */
export function overlaps(a: BusySlot, b: BusySlot): boolean {
  if (a.room !== b.room) return false;
  const aEnd = a.startsAt + a.minutes * 60_000;
  const bEnd = b.startsAt + b.minutes * 60_000;
  return a.startsAt < bEnd && b.startsAt < aEnd;
}
