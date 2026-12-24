import { HOST_AWAY_MS, type MeetingInfo } from "@workforces/protocol";

interface Meeting {
  hostId: number;
  closed: boolean;
  guests: Set<number>;
  /** Desde quando quem conduz está fora da sala; null com a pessoa dentro. */
  hostAwaySince: number | null;
}

/** As reuniões do escritório (#122), uma por sala, só em memória. Uma reunião sem ninguém na sala não existe. */
export class Meetings {
  private readonly active = new Map<string, Meeting>();
  /** Quem está em cada sala, na ordem em que entrou: é a ordem de quem herda a reunião. */
  private readonly inside = new Map<string, Set<number>>();

  /** Só de dentro da sala, e uma por sala. */
  start(userId: number, room: string): boolean {
    if (this.active.has(room) || !this.inside.get(room)?.has(userId)) return false;
    this.active.set(room, { hostId: userId, closed: false, guests: new Set(), hostAwaySince: null });
    return true;
  }

  isHost(userId: number, room: string): boolean {
    return this.active.get(room)?.hostId === userId;
  }

  hostOf(room: string): number | null {
    return this.active.get(room)?.hostId ?? null;
  }

  hasInvite(userId: number, room: string): boolean {
    return this.active.get(room)?.guests.has(userId) ?? false;
  }

  invite(hostId: number, room: string, toId: number): boolean {
    if (!this.isHost(hostId, room) || hostId === toId) return false;
    this.active.get(room)!.guests.add(toId);
    return true;
  }

  /** Recusar devolve o convite: para entrar com a sala fechada, precisa de outro. */
  decline(userId: number, room: string): boolean {
    return this.active.get(room)?.guests.delete(userId) ?? false;
  }

  setClosed(hostId: number, room: string, closed: boolean): boolean {
    const meeting = this.active.get(room);
    if (!meeting || meeting.hostId !== hostId || meeting.closed === closed) return false;
    meeting.closed = closed;
    return true;
  }

  /** Quem conduz encerra; o dono e os admins do escritório também. */
  end(userId: number, room: string, isAdmin: boolean): boolean {
    const meeting = this.active.get(room);
    if (!meeting || (meeting.hostId !== userId && !isAdmin)) return false;
    return this.active.delete(room);
  }

  entered(userId: number, room: string): void {
    const people = this.inside.get(room) ?? new Set();
    this.inside.set(room, people.add(userId));
    const meeting = this.active.get(room);
    if (meeting?.hostId === userId) meeting.hostAwaySince = null;
  }

  /** Devolve true quando a reunião acabou: a sala ficou vazia. */
  left(userId: number, room: string, now: number): boolean {
    const people = this.inside.get(room);
    people?.delete(userId);
    if (people?.size === 0) this.inside.delete(room);
    const meeting = this.active.get(room);
    if (!meeting) return false;
    if (!this.inside.has(room)) return this.active.delete(room);
    if (meeting.hostId === userId) meeting.hostAwaySince = now;
    return false;
  }

  /** Passa a reunião de quem está fora há `HOST_AWAY_MS` para quem está na sala há mais tempo; devolve as salas que mudaram. */
  tick(now: number): string[] {
    const changed: string[] = [];
    for (const [room, meeting] of this.active) {
      if (meeting.hostAwaySince === null || now - meeting.hostAwaySince < HOST_AWAY_MS) continue;
      const [next] = this.inside.get(room) ?? [];
      if (next === undefined) continue;
      // Quem conduzia continua podendo voltar.
      meeting.guests.add(meeting.hostId);
      meeting.guests.delete(next);
      meeting.hostId = next;
      meeting.hostAwaySince = null;
      changed.push(room);
    }
    return changed;
  }

  /** A sala está fechada para esta pessoa? */
  shuts(userId: number, room: string): boolean {
    const meeting = this.active.get(room);
    return meeting !== undefined && meeting.closed && meeting.hostId !== userId && !meeting.guests.has(userId);
  }

  isClosed(room: string): boolean {
    return this.active.get(room)?.closed ?? false;
  }

  rooms(): string[] {
    return [...this.active.keys()];
  }

  /** A reunião como esta pessoa a vê: só quem conduz sabe quem tem convite. */
  viewFor(userId: number, room: string, nameOf: (userId: number) => string): MeetingInfo | null {
    const meeting = this.active.get(room);
    if (!meeting) return null;
    const { hostId, closed, guests } = meeting;
    const host = hostId === userId;
    return { room, hostId, hostName: nameOf(hostId), closed, invited: host || guests.has(userId), guests: host ? [...guests] : [] };
  }
}
