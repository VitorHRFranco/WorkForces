import { HOST_AWAY_MS, KNOCK_GAP_MS, KNOCK_WAIT_MS, type MeetingInfo } from "@workforces/protocol";

interface Meeting {
  hostId: number;
  closed: boolean;
  guests: Set<number>;
  /** Desde quando quem conduz está fora da sala; null com a pessoa dentro. */
  hostAwaySince: number | null;
  /** Quem bateu na porta (#123) e quando, na ordem. */
  knocks: Map<number, number>;
}

/** As reuniões do escritório (#122), uma por sala, só em memória. Uma reunião sem ninguém na sala não existe. */
export class Meetings {
  private readonly active = new Map<string, Meeting>();
  /** Quem está em cada sala, na ordem em que entrou: é a ordem de quem herda a reunião. */
  private readonly inside = new Map<string, Set<number>>();
  /** A última batida de cada pessoa em cada sala. Vale mesmo depois de a reunião acabar. */
  private readonly lastKnock = new Map<string, number>();

  /** Uma reunião começou ou acabou: quantas estão abertas agora (#176). */
  openChanged: (open: number) => void = () => {};

  /** Só de dentro da sala, e uma por sala. `guests`: quem já vem convidado (reunião marcada, #124). */
  start(userId: number, room: string, guests: readonly number[] = []): boolean {
    if (this.active.has(room) || !this.inside.get(room)?.has(userId)) return false;
    const invited = new Set(guests);
    invited.delete(userId);
    this.active.set(room, { hostId: userId, closed: false, guests: invited, hostAwaySince: null, knocks: new Map() });
    this.openChanged(this.active.size);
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
    const meeting = this.active.get(room)!;
    meeting.guests.add(toId);
    meeting.knocks.delete(toId);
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
    if (!closed) meeting.knocks.clear();
    return true;
  }

  /** Bate na porta (#123). Null: não há o que pedir (a sala não está fechada para a pessoa, ou ela já espera a resposta). */
  knock(userId: number, room: string, now: number): "sent" | "tooSoon" | null {
    if (!this.canKnock(userId, room)) return null;
    for (const [key, at] of this.lastKnock) if (now - at >= KNOCK_GAP_MS) this.lastKnock.delete(key);
    const key = `${userId}:${room}`;
    if (this.lastKnock.has(key)) return "tooSoon";
    this.lastKnock.set(key, now);
    this.active.get(room)!.knocks.set(userId, now);
    return "sent";
  }

  canKnock(userId: number, room: string): boolean {
    return this.shuts(userId, room) && !this.active.get(room)!.knocks.has(userId) && !this.inside.get(room)?.has(userId);
  }

  /** Quem conduz responde; deixar entrar vale como um convite. */
  answer(hostId: number, room: string, fromId: number, letIn: boolean): boolean {
    if (!this.isHost(hostId, room) || !this.active.get(room)!.knocks.delete(fromId)) return false;
    if (letIn) this.active.get(room)!.guests.add(fromId);
    return true;
  }

  /** Quem saiu do escritório não espera mais resposta; devolve as salas que mudaram. */
  cancelKnocks(userId: number): string[] {
    return [...this.active].filter(([, meeting]) => meeting.knocks.delete(userId)).map(([room]) => room);
  }

  /** As batidas que ficaram `KNOCK_WAIT_MS` sem resposta: saem da lista. */
  expireKnocks(now: number): { room: string; userId: number }[] {
    const expired: { room: string; userId: number }[] = [];
    for (const [room, { knocks }] of this.active) {
      for (const [userId, at] of knocks) {
        if (now - at < KNOCK_WAIT_MS) continue;
        knocks.delete(userId);
        expired.push({ room, userId });
      }
    }
    return expired;
  }

  /** Quem conduz encerra; o dono e os admins do escritório também. */
  end(userId: number, room: string, isAdmin: boolean): boolean {
    const meeting = this.active.get(room);
    if (!meeting || (meeting.hostId !== userId && !isAdmin)) return false;
    return this.over(room);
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
    if (!this.inside.has(room)) return this.over(room);
    if (meeting.hostId === userId) meeting.hostAwaySince = now;
    return false;
  }

  private over(room: string): true {
    this.active.delete(room);
    this.openChanged(this.active.size);
    return true;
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
    const { hostId, closed, guests, knocks } = meeting;
    const host = hostId === userId;
    return { room, hostId, hostName: nameOf(hostId), closed, invited: host || guests.has(userId), guests: host ? [...guests] : [], ...(host ? { knocks: [...knocks.keys()].map((id) => ({ id, name: nameOf(id) })) } : {}) };
  }
}
