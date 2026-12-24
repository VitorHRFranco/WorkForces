import {
  SCHEDULE_AHEAD_MS,
  SCHEDULE_GUESTS_MAX,
  SCHEDULE_MINE_MAX,
  SCHEDULE_REMIND_MS,
  overlaps,
  type BusySlot,
  type ScheduleAlertKind,
  type ScheduleDuration,
  type ScheduleGuest,
  type ScheduledMeeting,
} from "@workforces/protocol";
import type { Db } from "../db.js";

const MINUTE_MS = 60_000;

export interface ScheduleDraft {
  room: string;
  title: string;
  startsAt: number;
  minutes: ScheduleDuration;
  guests: readonly number[];
}

export type ScheduleCreateResult =
  | { result: "created"; id: number }
  | { result: "clash"; clash: BusySlot }
  | { result: "past" | "tooFar" | "tooMany" };

export interface ScheduleAlertEvent {
  kind: ScheduleAlertKind;
  meeting: ScheduledMeeting;
}

interface MeetingRow {
  id: number;
  room: string;
  title: string;
  starts_at: number;
  minutes: number;
  host_id: number;
  host_name: string;
  reminded_at: number | null;
  alerted_at: number | null;
}

interface GuestRow {
  id: number;
  name: string;
  declined: number;
}

/**
 * Reuniões marcadas no banco do servidor (#124): sobrevivem a reinícios, decidem conflito em transação,
 * gravam avisos enviados na mesma transação e conferem `disabled_at` em toda leitura.
 */
export class Schedule {
  constructor(private readonly db: Db) {}

  private activeGuests(meetingId: number): ScheduleGuest[] {
    const rows = this.db
      .prepare(
        `select u.id, u.name, g.declined
         from scheduled_guests g
         join users u on u.id = g.user_id
         where g.meeting_id = ? and u.disabled_at is null
         order by u.name_key asc, u.id asc`,
      )
      .all(meetingId) as GuestRow[];
    return rows.map((row) => ({ id: row.id, name: row.name, declined: row.declined !== 0 }));
  }

  private toMeeting(row: MeetingRow): ScheduledMeeting {
    return {
      id: row.id,
      room: row.room,
      title: row.title,
      startsAt: row.starts_at,
      minutes: row.minutes,
      host: { id: row.host_id, name: row.host_name },
      guests: this.activeGuests(row.id),
    };
  }

  private isActiveUser(userId: number): boolean {
    return this.db.prepare("select 1 from users where id = ? and disabled_at is null").get(userId) !== undefined;
  }

  /**
   * Cancela reuniões cujo autor foi desativado; devolve só as que ainda não acabaram (para enviar o aviso `cancelled`).
   * Deve ser chamado dentro de uma transação.
   */
  private purgeDisabledHostsInTx(now: number): ScheduledMeeting[] {
    const rows = this.db
      .prepare(
        `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
         from scheduled_meetings m
         join users u on u.id = m.host_id
         where u.disabled_at is not null
         order by m.starts_at asc, m.id asc`,
      )
      .all() as MeetingRow[];
    const cancelled: ScheduledMeeting[] = [];
    const del = this.db.prepare("delete from scheduled_meetings where id = ?");
    for (const row of rows) {
      if (row.starts_at + row.minutes * MINUTE_MS > now) cancelled.push(this.toMeeting(row));
      del.run(row.id);
    }
    return cancelled;
  }

  /** Marca uma reunião: conflito, passado e limites são decididos na mesma transação. */
  create(hostId: number, draft: ScheduleDraft, now: number): ScheduleCreateResult {
    return this.db
      .transaction((): ScheduleCreateResult => {
        if (draft.startsAt <= now) return { result: "past" };
        if (draft.startsAt - now > SCHEDULE_AHEAD_MS) return { result: "tooFar" };
        if (!this.isActiveUser(hostId)) return { result: "tooMany" };

        const mine = (
          this.db
            .prepare("select count(*) as n from scheduled_meetings where host_id = ? and starts_at + minutes * 60000 > ?")
            .get(hostId, now) as { n: number }
        ).n;
        if (mine >= SCHEDULE_MINE_MAX) return { result: "tooMany" };

        const existing = this.db
          .prepare(
            `select m.room, m.starts_at, m.minutes
             from scheduled_meetings m
             join users u on u.id = m.host_id
             where m.room = ? and u.disabled_at is null and m.starts_at + m.minutes * 60000 > ?
             order by m.starts_at asc, m.id asc`,
          )
          .all(draft.room, now) as { room: string; starts_at: number; minutes: number }[];

        const candidate: BusySlot = { room: draft.room, startsAt: draft.startsAt, minutes: draft.minutes };
        for (const row of existing) {
          const slot: BusySlot = { room: row.room, startsAt: row.starts_at, minutes: row.minutes };
          if (overlaps(candidate, slot)) return { result: "clash", clash: slot };
        }

        const info = this.db
          .prepare("insert into scheduled_meetings (room, title, starts_at, minutes, host_id) values (?, ?, ?, ?, ?)")
          .run(draft.room, draft.title, draft.startsAt, draft.minutes, hostId);
        const id = Number(info.lastInsertRowid);

        const seen = new Set<number>([hostId]);
        const insertGuest = this.db.prepare("insert into scheduled_guests (meeting_id, user_id) values (?, ?)");
        let added = 0;
        for (const guestId of draft.guests) {
          if (added >= SCHEDULE_GUESTS_MAX) break;
          if (seen.has(guestId)) continue;
          seen.add(guestId);
          if (!this.isActiveUser(guestId)) continue;
          insertGuest.run(id, guestId);
          added++;
        }

        return { result: "created", id };
      })
      .immediate();
  }

  /** Quem marcou, o dono ou um admin cancelam. Null se não existe, já acabou (quando `now` é passado) ou sem permissão. */
  cancel(userId: number, id: number, isAdmin: boolean, now?: number): ScheduledMeeting | null {
    return this.db
      .transaction((): ScheduledMeeting | null => {
        const row = this.db
          .prepare(
            `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
             from scheduled_meetings m
             join users u on u.id = m.host_id
             where m.id = ? and u.disabled_at is null`,
          )
          .get(id) as MeetingRow | undefined;
        if (!row) return null;
        if (now !== undefined && row.starts_at + row.minutes * MINUTE_MS <= now) return null;
        if (row.host_id !== userId && !isAdmin) return null;
        const meeting = this.toMeeting(row);
        this.db.prepare("delete from scheduled_meetings where id = ?").run(id);
        return meeting;
      })
      .immediate();
  }

  /** Um convidado clica em "Não vou": deixa de receber avisos e não entra nos convites automáticos. */
  decline(userId: number, id: number, now?: number): boolean {
    return this.db
      .transaction((): boolean => {
        if (!this.isActiveUser(userId)) return false;
        const row = this.db
          .prepare(
            `select m.starts_at, m.minutes
             from scheduled_meetings m
             join users u on u.id = m.host_id
             where m.id = ? and u.disabled_at is null`,
          )
          .get(id) as { starts_at: number; minutes: number } | undefined;
        if (!row) return false;
        if (now !== undefined && row.starts_at + row.minutes * MINUTE_MS <= now) return false;
        const info = this.db
          .prepare("update scheduled_guests set declined = 1 where meeting_id = ? and user_id = ? and declined = 0")
          .run(id, userId);
        return info.changes > 0;
      })
      .immediate();
  }

  /** Busca uma reunião ativa (autor ativo) pelo id; null se não existe ou já acabou. */
  get(id: number, now?: number): ScheduledMeeting | null {
    const row = this.db
      .prepare(
        `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
         from scheduled_meetings m
         join users u on u.id = m.host_id
         where m.id = ? and u.disabled_at is null`,
      )
      .get(id) as MeetingRow | undefined;
    if (!row) return null;
    if (now !== undefined && row.starts_at + row.minutes * MINUTE_MS <= now) return null;
    return this.toMeeting(row);
  }

  /**
   * A lista de reuniões para esta pessoa: `mine` só tem onde ela marcou ou foi convidada; o resto vem em `busy` sem assunto
   * nem nomes. Dono e admins recebem `id` opcional em `busy` para poderem cancelar sem ver os detalhes.
   */
  viewFor(userId: number, now: number, isAdmin = false): { mine: ScheduledMeeting[]; busy: BusySlot[] } {
    const rows = this.db
      .prepare(
        `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
         from scheduled_meetings m
         join users u on u.id = m.host_id
         where u.disabled_at is null and m.starts_at + m.minutes * 60000 > ?
         order by m.starts_at asc, m.id asc`,
      )
      .all(now) as MeetingRow[];

    const mine: ScheduledMeeting[] = [];
    const busy: BusySlot[] = [];
    for (const row of rows) {
      const guests = this.activeGuests(row.id);
      if (row.host_id === userId || guests.some((guest) => guest.id === userId)) {
        mine.push({
          id: row.id,
          room: row.room,
          title: row.title,
          startsAt: row.starts_at,
          minutes: row.minutes,
          host: { id: row.host_id, name: row.host_name },
          guests,
        });
      } else {
        busy.push(isAdmin ? { id: row.id, room: row.room, startsAt: row.starts_at, minutes: row.minutes } : { room: row.room, startsAt: row.starts_at, minutes: row.minutes });
      }
    }
    return { mine, busy };
  }

  /**
   * Avisos que venceram agora (`soon`, `now` e `cancelled` de contas desativadas). Grava `reminded_at` / `alerted_at`
   * (ou remove reuniões de contas desativadas) na mesma transação: nada se repete nem se perde num reinício.
   */
  due(now: number): ScheduleAlertEvent[] {
    return this.db
      .transaction((): ScheduleAlertEvent[] => {
        const events: ScheduleAlertEvent[] = [];
        for (const meeting of this.purgeDisabledHostsInTx(now)) {
          events.push({ kind: "cancelled", meeting });
        }
        // O que já acabou não aparece mais para ninguém: sai do banco.
        this.db.prepare("delete from scheduled_meetings where starts_at + minutes * 60000 <= ?").run(now);

        const rows = this.db
          .prepare(
            `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
             from scheduled_meetings m
             join users u on u.id = m.host_id
             where u.disabled_at is null
               and m.starts_at + m.minutes * 60000 > ?
               and m.starts_at - ? <= ?
             order by m.starts_at asc, m.id asc`,
          )
          .all(now, SCHEDULE_REMIND_MS, now) as MeetingRow[];

        const markNow = this.db.prepare("update scheduled_meetings set alerted_at = ?, reminded_at = coalesce(reminded_at, ?) where id = ?");
        const markSoon = this.db.prepare("update scheduled_meetings set reminded_at = ? where id = ?");

        for (const row of rows) {
          if (row.starts_at <= now) {
            if (row.alerted_at !== null) continue;
            markNow.run(now, now, row.id);
            events.push({ kind: "now", meeting: this.toMeeting(row) });
          } else if (row.reminded_at === null) {
            markSoon.run(now, row.id);
            events.push({ kind: "soon", meeting: this.toMeeting(row) });
          }
        }
        return events;
      })
      .immediate();
  }

  /** Cancela imediatamente reuniões de quem foi desativado e devolve as que ainda não acabaram. */
  purgeDisabledHosts(now: number): ScheduledMeeting[] {
    return this.db.transaction(() => this.purgeDisabledHostsInTx(now)).immediate();
  }

  /** Reunião marcada para esta sala agora (de 5 min antes até o fim); null se não há ou o autor foi desativado. */
  current(room: string, now: number): ScheduledMeeting | null {
    const row = this.db
      .prepare(
        `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
         from scheduled_meetings m
         join users u on u.id = m.host_id
         where m.room = ?
           and u.disabled_at is null
           and m.starts_at - ? <= ?
           and m.starts_at + m.minutes * 60000 > ?
         order by m.starts_at asc, m.id asc
         limit 1`,
      )
      .get(room, SCHEDULE_REMIND_MS, now, now) as MeetingRow | undefined;
    return row ? this.toMeeting(row) : null;
  }

  /** Reuniões em andamento (`starts_at <= now < ends_at`) em que `userId` é autor ou convidado que não recusou. */
  ongoingFor(userId: number, now: number): ScheduledMeeting[] {
    const rows = this.db
      .prepare(
        `select m.id, m.room, m.title, m.starts_at, m.minutes, m.host_id, u.name as host_name, m.reminded_at, m.alerted_at
         from scheduled_meetings m
         join users u on u.id = m.host_id
         where u.disabled_at is null
           and m.starts_at <= ?
           and m.starts_at + m.minutes * 60000 > ?
           and (
             m.host_id = ?
             or exists (
               select 1 from scheduled_guests g
               join users gu on gu.id = g.user_id
               where g.meeting_id = m.id and g.user_id = ? and g.declined = 0 and gu.disabled_at is null
             )
           )
         order by m.starts_at asc, m.id asc`,
      )
      .all(now, now, userId, userId) as MeetingRow[];
    return rows.map((row) => this.toMeeting(row));
  }

  /** Quem precisa atualizar a lista quando um convidado é desativado (autor e outros convidados de reuniões futuras dele). */
  affectedByGuest(userId: number, now: number): number[] {
    const rows = this.db
      .prepare(
        `select distinct m.host_id as user_id
         from scheduled_meetings m
         join users h on h.id = m.host_id
         join scheduled_guests g on g.meeting_id = m.id
         where g.user_id = ? and h.disabled_at is null and m.starts_at + m.minutes * 60000 > ?
         union
         select distinct g2.user_id as user_id
         from scheduled_meetings m
         join users h on h.id = m.host_id
         join scheduled_guests g on g.meeting_id = m.id
         join scheduled_guests g2 on g2.meeting_id = m.id
         join users u2 on u2.id = g2.user_id
         where g.user_id = ? and g2.user_id != ? and h.disabled_at is null and u2.disabled_at is null and m.starts_at + m.minutes * 60000 > ?`,
      )
      .all(userId, now, userId, userId, now) as { user_id: number }[];
    return rows.map((row) => row.user_id);
  }
}
