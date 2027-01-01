import { DoorRule } from "../audio/door-rule";
import { conversationOf } from "./chat-tabs";
import { FEATURE_SCHEDULE, LIMITS, PRIVATE_HISTORY, ROOM_HISTORY, type BusySlot, type PrivateEntry, type AgentInfo, type ChatEntry, type DecorState, type DeskInfo, type Focus, type KnockOutcome, type LocalPullRequest, type MeetingInfo, type MeetingInviteOutcome, type NudgeOutcome, type PlayerInfo, type PlayerStatus, type Point, type PullRequest, type Reaction, type ScheduleAlertKind, type ScheduleOutcome, type SchedulePerson, type ScheduledMeeting, type ServerToClient, type VoiceState, type WelcomeMe } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";

/** Ordem dos agentes numa mesa: rótulo, depois id (para empate). */
export function compareAgents(a: AgentInfo, b: AgentInfo): number {
  return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
}

const NO_DECOR: DecorState = { rev: 0, pieces: null };
type DecorPerson = Extract<ServerToClient, { type: "decorUpdated" }>["by"];
type DecorRefusal = Extract<ServerToClient, { type: "decorRefused" }>["reason"];

/** Tudo o que o escritório mostra, montado a partir das mensagens do servidor. Não sabe nada de tela. */
export class OfficeState {
  me: WelcomeMe | null = null;
  readonly players = new Map<number, PlayerInfo>();
  readonly agents = new Map<string, AgentInfo>();
  /** O aviso dos seus agentes (#72): vem do app, não do escritório; só quem é dono sabe. */
  readonly attention = new Map<string, "done" | "waiting">();
  /** O PR dos seus agentes neste computador (#120): vem do app; null sem PR aberto. */
  readonly prs = new Map<string, LocalPullRequest | null>();
  readonly desks = new Map<string, DeskInfo>();
  chat: ChatEntry[] = [];
  /** A sala em que o servidor diz que você está (#78), pelo último `roomHistory`; null fora de uma sala. */
  room: string | null = null;
  /** A conversa dessa sala; some quando você sai. */
  roomChat: ChatEntry[] = [];
  /** As reuniões em andamento (#122), pela sala; vazio num servidor sem elas. */
  readonly meetings = new Map<string, MeetingInfo>();
  /** O convite que espera a sua resposta (#122). */
  invite: { room: string; name: string; letIn?: true } | null = null;
  /** A sala em cuja porta você bateu e espera a resposta (#123). */
  knocking: string | null = null;
  /** As reuniões marcadas em que você está (marcou ou foi convidado), ordenadas por horário (#124). */
  scheduledMine: ScheduledMeeting[] = [];
  /** Os horários ocupados por outras reuniões (#124), sem assunto nem nomes. */
  scheduledBusy: BusySlot[] = [];
  /** Contas ativas do escritório para convidar (#124); preenchido ao abrir a janela Reuniões. */
  schedulePeople: SchedulePerson[] | null = null;
  /** Avisos ativos de reuniões marcadas (`soon` ou `now`), pelo id da reunião (#124). */
  readonly scheduleAlerts = new Map<number, { kind: "soon" | "now"; meeting: ScheduledMeeting }>();
  /** As conversas privadas (#76), pela outra pessoa; cada array é trocado a cada mensagem. */
  readonly privates = new Map<number, PrivateEntry[]>();
  /** O último nome conhecido de quem está numa conversa (para a aba de quem saiu do escritório). */
  private readonly privateNames = new Map<number, string>();
  /** O que o servidor entende além do básico (`FEATURE_TYPING`, `FEATURE_STATUS`, `FEATURE_REACTIONS`); vazio num servidor antigo. */
  features: readonly string[] = [];
  /** A decoração em uso (#127); num servidor sem ela, sempre a da planta. */
  decor: DecorState = NO_DECOR;
  /** Ainda escolhendo a mesa ao entrar (#68): vê o escritório, mas não está nele. */
  choosing = false;
  /** Quem está digitando no chat agora (#57). */
  readonly typing = new Set<number>();
  /** Muda a cada atualização (a interface usa para saber que precisa redesenhar). */
  version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly liveChatListeners = new Set<(entry: ChatEntry) => void>();
  private readonly claimFailedListeners = new Set<(deskId: string, reason: "taken" | "unknown") => void>();
  private readonly liveReactionListeners = new Set<(playerId: number, reaction: Reaction) => void>();
  private readonly livePrivateListeners = new Set<(entry: PrivateEntry) => void>();
  private readonly privateFailedListeners = new Set<(toId: number) => void>();
  private readonly nudgedListeners = new Set<(fromId: number, name: string) => void>();
  private readonly nudgeResultListeners = new Set<(toId: number, result: NudgeOutcome) => void>();
  private readonly meetingInvitedListeners = new Set<(name: string) => void>();
  private readonly inviteResultListeners = new Set<(toId: number, result: MeetingInviteOutcome) => void>();
  private readonly knockedListeners = new Set<(name: string, mine: boolean) => void>();
  private readonly knockResultListeners = new Set<(result: KnockOutcome, hostName: string, hostId: number | undefined) => void>();
  /** Avisos "começou" que a pessoa já viu e fechou: o servidor manda de novo a cada conexão (#124). */
  private readonly scheduleSeen = new Set<number>();
  private readonly scheduleAlertListeners = new Set<(kind: ScheduleAlertKind, meeting: ScheduledMeeting, by?: string) => void>();
  private readonly scheduleResultListeners = new Set<(result: ScheduleOutcome, clash?: BusySlot) => void>();
  private readonly pushedBackListeners = new Set<(at: Point) => void>();
  private readonly doorListeners = new Set<(player: PlayerInfo) => void>();
  private readonly decorUpdatedListeners = new Set<(by: DecorPerson) => void>();
  private readonly decorTurnListeners = new Set<(by: DecorPerson | null) => void>();
  private readonly decorRefusedListeners = new Set<(reason: DecorRefusal) => void>();
  private readonly doorRule: DoorRule;

  constructor(now: () => number = () => Date.now()) {
    this.doorRule = new DoorRule(now);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Cada mensagem do chat que chega ao vivo, para a bolha em cima de quem escreveu (#57). O histórico do welcome não passa aqui. */
  onLiveChat(listener: (entry: ChatEntry) => void): () => void {
    this.liveChatListeners.add(listener);
    return () => this.liveChatListeners.delete(listener);
  }

  /** Cada reação que chega ao vivo do servidor, para a bolha no mapa (#59). Não altera o `version`. */
  onLiveReaction(listener: (playerId: number, reaction: Reaction) => void): () => void {
    this.liveReactionListeners.add(listener);
    return () => this.liveReactionListeners.delete(listener);
  }

  /** Cada privada que chega ao vivo, sua ou da outra pessoa (#76). O histórico do welcome não passa aqui. */
  onLivePrivate(listener: (entry: PrivateEntry) => void): () => void {
    this.livePrivateListeners.add(listener);
    return () => this.livePrivateListeners.delete(listener);
  }

  /** A privada não foi entregue: a pessoa não está no escritório (#76). Não altera o `version`. */
  onPrivateFailed(listener: (toId: number) => void): () => void {
    this.privateFailedListeners.add(listener);
    return () => this.privateFailedListeners.delete(listener);
  }

  /** Alguém cutucou você (#107). */
  onNudged(listener: (fromId: number, name: string) => void): () => void {
    this.nudgedListeners.add(listener);
    return () => this.nudgedListeners.delete(listener);
  }

  /** Convidaram você para uma reunião (#122). */
  onMeetingInvited(listener: (name: string) => void): () => void {
    this.meetingInvitedListeners.add(listener);
    return () => this.meetingInvitedListeners.delete(listener);
  }

  /** O que houve com quem você convidou (#122). */
  onInviteResult(listener: (toId: number, result: MeetingInviteOutcome) => void): () => void {
    this.inviteResultListeners.add(listener);
    return () => this.inviteResultListeners.delete(listener);
  }

  /** Bateram na porta da sala em que você está (#123). `mine`: a reunião é sua, e é você quem responde. */
  onKnocked(listener: (name: string, mine: boolean) => void): () => void {
    this.knockedListeners.add(listener);
    return () => this.knockedListeners.delete(listener);
  }

  /** O que houve com a sua batida (#123). */
  onKnockResult(listener: (result: KnockOutcome, hostName: string, hostId: number | undefined) => void): () => void {
    this.knockResultListeners.add(listener);
    return () => this.knockResultListeners.delete(listener);
  }

  /** Aviso de reunião marcada (`soon`, `now` ou `cancelled`, #124). */
  onScheduleAlert(listener: (kind: ScheduleAlertKind, meeting: ScheduledMeeting, by?: string) => void): () => void {
    this.scheduleAlertListeners.add(listener);
    return () => this.scheduleAlertListeners.delete(listener);
  }

  /** Resposta do servidor ao tentar marcar uma reunião (#124). */
  onScheduleResult(listener: (result: ScheduleOutcome, clash?: BusySlot) => void): () => void {
    this.scheduleResultListeners.add(listener);
    return () => this.scheduleResultListeners.delete(listener);
  }

  /** Fecha o aviso da reunião marcada sem recusar (#124). */
  dismissScheduleAlert(id: number): void {
    if (this.scheduleAlerts.get(id)?.kind === "now") this.scheduleSeen.add(id);
    if (!this.scheduleAlerts.delete(id)) return;
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** Remove da lista e dos avisos as reuniões marcadas que já acabaram (#124). */
  pruneExpiredSchedules(now: number): void {
    const alive = (slot: { startsAt: number; minutes: number }) => slot.startsAt + slot.minutes * 60_000 > now;
    const nextMine = this.scheduledMine.filter(alive);
    const nextBusy = this.scheduledBusy.filter(alive);
    let changed = nextMine.length !== this.scheduledMine.length || nextBusy.length !== this.scheduledBusy.length;
    if (nextMine.length !== this.scheduledMine.length) this.scheduledMine = nextMine;
    if (nextBusy.length !== this.scheduledBusy.length) this.scheduledBusy = nextBusy;
    for (const [id, alert] of this.scheduleAlerts) {
      if (!alive(alert.meeting)) {
        this.scheduleAlerts.delete(id);
        changed = true;
      }
    }
    if (!changed) return;
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** A sala está fechada para você (#122)? */
  isShut(room: string): boolean {
    const meeting = this.meetings.get(room);
    return meeting !== undefined && meeting.closed && !meeting.invited;
  }

  /** O nome de quem conduz a reunião da sala: o de agora, se a pessoa está no escritório. */
  hostName(room: string): string {
    const meeting = this.meetings.get(room);
    return meeting ? (this.players.get(meeting.hostId)?.name ?? meeting.hostName) : "?";
  }

  /** O convite foi respondido: o aviso some, sem esperar o servidor. */
  dismissInvite(): void {
    this.invite = null;
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** O servidor recusou o seu passo para dentro de uma mesa fechada (#109): a posição que vale. */
  onPushedBack(listener: (at: Point) => void): () => void {
    this.pushedBackListeners.add(listener);
    return () => this.pushedBackListeners.delete(listener);
  }

  /** O que houve com quem você cutucou (#107). */
  onNudgeResult(listener: (toId: number, result: NudgeOutcome) => void): () => void {
    this.nudgeResultListeners.add(listener);
    return () => this.nudgeResultListeners.delete(listener);
  }

  /** Outra pessoa entrou no escritório e passou pela regra da porta (#65). O welcome não dispara. */
  onDoor(listener: (player: PlayerInfo) => void): () => void {
    this.doorListeners.add(listener);
    return () => this.doorListeners.delete(listener);
  }

  /** Alguém salvou uma decoração nova (#127); quem salvou também recebe. */
  onDecorUpdated(listener: (by: DecorPerson) => void): () => void {
    this.decorUpdatedListeners.add(listener);
    return () => this.decorUpdatedListeners.delete(listener);
  }

  /** Com quem está a vez de decorar (#127): a resposta ao seu pedido, ou o aviso de que a sua acabou (null: você perdeu o cargo). */
  onDecorTurn(listener: (by: DecorPerson | null) => void): () => void {
    this.decorTurnListeners.add(listener);
    return () => this.decorTurnListeners.delete(listener);
  }

  /** O servidor não guardou a sua decoração (#127). */
  onDecorRefused(listener: (reason: DecorRefusal) => void): () => void {
    this.decorRefusedListeners.add(listener);
    return () => this.decorRefusedListeners.delete(listener);
  }

  /** O nome de quem está do outro lado de uma conversa: o de agora, ou o último conhecido se saiu. */
  privateName(personId: number): string {
    return this.players.get(personId)?.name ?? this.privateNames.get(personId) ?? "?";
  }

  private addPrivate(entry: PrivateEntry): number | null {
    const meId = this.me?.id;
    if (meId === undefined) return null;
    const other = conversationOf(entry, meId);
    if (entry.fromId === other) this.privateNames.set(other, entry.name);
    else {
      const name = this.players.get(other)?.name;
      if (name) this.privateNames.set(other, name);
    }
    this.privates.set(other, [...(this.privates.get(other) ?? []), entry].slice(-PRIVATE_HISTORY));
    return other;
  }

  /** O servidor recusou a troca de mesa (#63): alguém pegou antes, ou a mesa não existe mais. Não altera o `version`. */
  onDeskClaimFailed(listener: (deskId: string, reason: "taken" | "unknown") => void): () => void {
    this.claimFailedListeners.add(listener);
    return () => this.claimFailedListeners.delete(listener);
  }

  apply(message: ServerToClient): void {
    switch (message.type) {
      case "welcome":
        this.me = message.me;
        this.players.clear();
        for (const player of message.players) {
          this.players.set(player.id, player);
          this.doorRule.shouldPlay(String(player.id), player.id === message.me.id, true);
        }
        this.agents.clear();
        for (const agent of message.agents) this.agents.set(agent.id, agent);
        this.desks.clear();
        for (const desk of message.desks) this.desks.set(desk.id, desk);
        this.chat = message.chat.slice(-LIMITS.chatHistory);
        // Dentro de uma sala, o servidor manda o roomHistory logo depois do welcome.
        this.room = null;
        this.roomChat = [];
        // O servidor manda de novo todas as conversas da pessoa (as últimas de cada par): substitui as de antes.
        this.privates.clear();
        for (const entry of message.privateChats ?? []) this.addPrivate(entry);
        this.meetings.clear();
        for (const meeting of message.meetings ?? []) this.meetings.set(meeting.room, meeting);
        if (this.invite && !this.meetings.get(this.invite.room)?.invited) this.invite = null;
        // Sair do escritório desfaz a batida (#123).
        this.knocking = null;
        this.features = message.features ?? [];
        if (!this.features.includes(FEATURE_SCHEDULE)) {
          this.scheduledMine = [];
          this.scheduledBusy = [];
          this.schedulePeople = null;
          this.scheduleAlerts.clear();
        }
        this.choosing = message.choosing === true;
        this.decor = message.decor ?? NO_DECOR;
        this.typing.clear();
        break;
      case "playerJoined":
        this.players.set(message.player.id, message.player);
        // O id do jogador é o da conta (World.join), o mesmo em cada conexão: é ele que a regra dos 15 s reconhece.
        if (this.doorRule.shouldPlay(String(message.player.id), message.player.id === this.me?.id, this.me === null)) {
          for (const listener of this.doorListeners) listener(message.player);
        }
        break;
      case "playerLeft": {
        // O nome fica para a aba da conversa com quem saiu (#76), mesmo sem mensagem trocada.
        const left = this.players.get(message.playerId);
        if (left) this.privateNames.set(left.id, left.name);
        this.players.delete(message.playerId);
        this.typing.delete(message.playerId);
        this.doorRule.onLeft(String(message.playerId));
        break;
      }
      case "playerTyping":
        if (!message.active) this.typing.delete(message.playerId);
        else if (this.players.has(message.playerId)) this.typing.add(message.playerId);
        else return;
        break;
      case "playerMoved": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        // A cópia mantém a mesma referência de `appearance` de propósito: a cena compara por identidade para não remontar
        // o personagem a cada passo.
        this.players.set(player.id, { ...player, x: message.x, y: message.y, dir: message.dir, moving: message.moving });
        // O seu próprio movimento só volta quando foi recusado.
        if (player.id === this.me?.id) for (const listener of this.pushedBackListeners) listener({ x: message.x, y: message.y });
        break;
      }
      case "playerAppearance": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        this.players.set(player.id, { ...player, appearance: message.appearance });
        break;
      }
      case "playerStatus": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        this.players.set(player.id, { ...player, status: message.status, focus: message.focus });
        break;
      }
      case "playerVoice": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        this.players.set(player.id, { ...player, voice: message.state });
        break;
      }
      case "playerSharing": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        this.players.set(player.id, { ...player, sharing: message.active });
        break;
      }
      case "playerStatusNote": {
        const player = this.players.get(message.playerId);
        if (!player) return;
        const { statusNote: _old, ...rest } = player;
        this.players.set(player.id, message.note === null ? rest : { ...rest, statusNote: message.note });
        break;
      }
      case "playerRole": {
        // O seu também: é por aqui que você vira (ou deixa de ser) admin sem precisar reentrar (#71).
        if (this.me && message.playerId === this.me.id) this.me = { ...this.me, isAdmin: message.role !== null, isOwner: message.role === "owner" };
        const player = this.players.get(message.playerId);
        if (player) {
          const { role: _old, ...rest } = player;
          this.players.set(player.id, message.role ? { ...rest, role: message.role } : rest);
        }
        break;
      }
      case "playerRenamed": {
        // A conta é a mesma: jogador, o próprio me, as mesas e os agentes dele passam ao nome novo (o chat guarda o de quando foi escrito).
        const { playerId, name } = message;
        const player = this.players.get(playerId);
        if (player) this.players.set(playerId, { ...player, name });
        if (this.privateNames.has(playerId)) this.privateNames.set(playerId, name);
        if (this.me?.id === playerId) this.me = { ...this.me, name };
        for (const desk of this.desks.values()) if (desk.ownerId === playerId) this.desks.set(desk.id, { ...desk, ownerName: name });
        for (const agent of this.agents.values()) if (agent.ownerId === playerId) this.agents.set(agent.id, { ...agent, ownerName: name });
        break;
      }
      case "agentAdded":
      case "agentUpdated":
        this.agents.set(message.agent.id, message.agent);
        break;
      case "agentRemoved":
        this.agents.delete(message.agentId);
        this.attention.delete(message.agentId);
        break;
      case "deskUpdated": {
        const { desk } = message;
        this.desks.set(desk.id, desk);
        if (this.me && desk.ownerId === this.me.id) this.me = { ...this.me, deskId: desk.id };
        else if (this.me && this.me.deskId === desk.id) this.me = { ...this.me, deskId: null };
        break;
      }
      case "roomHistory":
        this.room = message.room;
        if (this.invite?.room === message.room) this.invite = null;
        for (const [id, alert] of this.scheduleAlerts) if (alert.meeting.room === message.room) this.scheduleAlerts.delete(id);
        this.roomChat = message.chat.slice(-ROOM_HISTORY);
        break;
      case "roomLeft":
        // Só o servidor diz que você saiu: a cena anda na frente e pode cruzar a porta e voltar sem ele ver.
        if (message.room !== this.room) return;
        this.room = null;
        this.roomChat = [];
        break;
      case "chat": {
        const { type: _type, ...entry } = message;
        if (entry.room === undefined) this.chat = [...this.chat, entry].slice(-LIMITS.chatHistory);
        else if (entry.room === this.room) this.roomChat = [...this.roomChat, entry].slice(-ROOM_HISTORY);
        else return; // de uma sala de que você já saiu
        this.typing.delete(entry.fromId);
        for (const listener of this.liveChatListeners) listener(entry);
        break;
      }
      case "privateChat": {
        const { type: _type, ...entry } = message;
        if (this.addPrivate(entry) === null) return;
        for (const listener of this.livePrivateListeners) listener(entry);
        break;
      }
      case "privateFailed":
        for (const listener of this.privateFailedListeners) listener(message.toId);
        return;
      case "meetingUpdated":
        if (message.meeting) this.meetings.set(message.room, message.meeting);
        else this.meetings.delete(message.room);
        if (this.invite?.room === message.room && !message.meeting?.invited) this.invite = null;
        if (this.knocking === message.room && !this.isShut(message.room)) this.knocking = null;
        break;
      case "meetingInvited":
        // Quem já está na sala ganha só o direito de voltar.
        if (this.room === message.room) return;
        this.invite = { room: message.room, name: message.name };
        for (const listener of this.meetingInvitedListeners) listener(message.name);
        break;
      case "meetingInviteResult":
        for (const listener of this.inviteResultListeners) listener(message.toId, message.result);
        return;
      case "knocked":
        for (const listener of this.knockedListeners) listener(message.name, this.meetings.get(message.room)?.hostId === this.me?.id);
        return;
      case "knockResult": {
        const name = this.hostName(message.room);
        if (message.result === "sent") this.knocking = message.room;
        else if (this.knocking === message.room) this.knocking = null;
        if (message.result === "letIn" && this.room !== message.room) this.invite = { room: message.room, name, letIn: true };
        for (const listener of this.knockResultListeners) listener(message.result, name, this.meetings.get(message.room)?.hostId);
        break;
      }
      case "scheduleList":
        this.scheduledMine = [...message.mine].sort((a, b) => a.startsAt - b.startsAt || a.id - b.id);
        this.scheduledBusy = [...message.busy].sort((a, b) => a.startsAt - b.startsAt || (a.id ?? 0) - (b.id ?? 0));
        if (message.people !== undefined) this.schedulePeople = message.people;
        for (const [id, alert] of this.scheduleAlerts) {
          const updated = this.scheduledMine.find((meeting) => meeting.id === id);
          if (!updated || (this.me && updated.guests.some((guest) => guest.id === this.me!.id && guest.declined))) {
            this.scheduleAlerts.delete(id);
          } else {
            this.scheduleAlerts.set(id, { ...alert, meeting: updated });
          }
        }
        break;
      case "scheduleResult":
        for (const listener of this.scheduleResultListeners) listener(message.result, message.clash);
        return;
      case "scheduleAlert": {
        if (message.kind === "cancelled") {
          const had = this.scheduleAlerts.delete(message.meeting.id);
          for (const listener of this.scheduleAlertListeners) listener("cancelled", message.meeting, message.by);
          if (!had) return;
          break;
        }
        if (message.kind === "now" && this.scheduleSeen.has(message.meeting.id)) return;
        // Quem já está na sala não recebe aviso "now" (#124).
        if (message.kind === "now" && this.room === message.meeting.room) {
          const had = this.scheduleAlerts.delete(message.meeting.id);
          if (!had) return;
          break;
        }
        const existing = this.scheduleAlerts.get(message.meeting.id);
        if (existing?.kind === "now" && message.kind === "soon") {
          this.scheduleAlerts.set(message.meeting.id, { kind: "now", meeting: message.meeting });
          break;
        }
        this.scheduleAlerts.set(message.meeting.id, { kind: message.kind, meeting: message.meeting });
        if (!existing || existing.kind !== message.kind) {
          for (const listener of this.scheduleAlertListeners) listener(message.kind, message.meeting);
        }
        break;
      }
      case "nudged":
        for (const listener of this.nudgedListeners) listener(message.fromId, message.name);
        return;
      case "nudgeResult":
        for (const listener of this.nudgeResultListeners) listener(message.toId, message.result);
        return;
      case "deskClaimFailed":
        for (const listener of this.claimFailedListeners) listener(message.deskId, message.reason);
        return;
      case "decorUpdated":
        this.decor = { rev: message.rev, pieces: message.pieces };
        for (const listener of this.decorUpdatedListeners) listener(message.by);
        break;
      case "decorTurn":
        for (const listener of this.decorTurnListeners) listener(message.by);
        return;
      case "decorRefused":
        for (const listener of this.decorRefusedListeners) listener(message.reason);
        return;
      case "playerReacted":
        for (const listener of this.liveReactionListeners) listener(message.playerId, message.reaction);
        return;
      default:
        return; // frame e watchEnded são tratados pela página
    }
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** O seu recado como o servidor guarda (#77); null sem recado. */
  get myStatusNote(): string | null {
    return (this.me && this.players.get(this.me.id)?.statusNote) ?? null;
  }

  /** Liga ou apaga (null) o aviso de um agente seu (#72). */
  setAttention(agentId: string, kind: "done" | "waiting" | null): void {
    if ((this.attention.get(agentId) ?? null) === kind) return;
    if (kind === null) this.attention.delete(agentId);
    else this.attention.set(agentId, kind);
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** undefined: o agente não está (mais) neste computador, ou o app ainda não sabe. */
  setPr(agentId: string, pr: LocalPullRequest | null | undefined): void {
    if (pr === undefined) this.prs.delete(agentId);
    else this.prs.set(agentId, pr);
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** O PR que você vê neste robô (#120): o lido pelo seu app ou, num agente que não está aqui, o que o dono mostra. */
  prOf(agent: AgentInfo): PullRequest | LocalPullRequest | null {
    return this.prs.get(agent.id) ?? (this.prs.has(agent.id) ? null : (agent.pr ?? null));
  }

  /** Atualiza o próprio status na hora (o servidor não devolve `playerStatus` para quem mudou, #60). */
  setMyStatus(status: PlayerStatus, focus?: Focus): void {
    const meId = this.me?.id;
    if (meId === undefined) return;
    const player = this.players.get(meId);
    if (!player || (player.status === status && player.focus === focus)) return;
    this.players.set(meId, { ...player, status, focus });
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** O seu headset e o seu microfone, na hora (#89): o servidor não devolve `playerVoice` para quem mudou. */
  setMyVoice(voice: VoiceState): void {
    const player = this.me ? this.players.get(this.me.id) : undefined;
    if (!player || (player.voice?.hearing === voice.hearing && player.voice.mic === voice.mic)) return;
    this.players.set(player.id, { ...player, voice });
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** Agentes do dono da mesa, na ordem do rótulo. */
  agentsAtDesk(deskId: string): AgentInfo[] {
    const ownerId = this.desks.get(deskId)?.ownerId;
    if (ownerId == null) return [];
    return [...this.agents.values()].filter((agent) => agent.ownerId === ownerId).sort(compareAgents);
  }
}

/** Re-renderiza o componente quando o estado do escritório muda. */
export function useOfficeVersion(state: OfficeState): number {
  const [version, setVersion] = useState(state.version);
  useEffect(() => state.subscribe(() => setVersion(state.version)), [state]);
  return version;
}
