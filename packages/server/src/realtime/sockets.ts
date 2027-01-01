import type { IncomingMessage } from "node:http";
import {
  AgentToServer,
  BridgeHello,
  CLOSE_CODES,
  FEATURE_ADMIN,
  FEATURE_PRIVATE_CHAT,
  AGENT_PROTOCOL_VERSION,
  FEATURE_ROOMS,
  FEATURE_SHARE,
  FEATURE_AGENT_MOUSE,
  FEATURE_AGENT_RENAME,
  LOCAL_INPUT_MAX,
  FEATURE_STATUS_NOTE,
  FEATURE_CLAIM_DESK,
  FEATURE_NUDGE,
  FEATURE_AGENT_PR,
  FEATURE_DESK_BUBBLE,
  PICK_DESK_PARAM,
  FEATURE_REACTIONS,
  FEATURE_STATUS,
  FEATURE_TYPING,
  FEATURE_VOICE,
  FEATURE_KNOCK,
  FEATURE_MEETING,
  FEATURE_SCHEDULE,
  FEATURE_BOARD,
  FEATURE_DECOR,
  FEATURE_MUSIC,
  FEATURE_SCREEN,
  FEATURE_STATS,
  SCREEN_MAX_MESSAGE,
  atDoorOf,
  ClientToServer,
  LIMITS,
  PROTOCOL_VERSION,
  parseJson,
  type ChatEntry,
  type MeetingInviteOutcome,
  type NudgeOutcome,
  type PlayerRole,
  type PrivateEntry,
  type ScheduleAlertKind,
  type ScheduledMeeting,
  type MeetingInfo,
  type ServerToClient,
  type BoardCursorPoint,
} from "@workforces/protocol";
import { roleOf } from "../accounts/users.js";
import type { FastifyInstance } from "fastify";
import { WebSocketServer, type WebSocket } from "ws";
import type { AccountServices } from "../accounts/index.js";
import type { AppContext } from "../context.js";
import { bearerToken, originAllowed, sessionIdOf } from "../http/cookies.js";
import { toMe } from "../http/routes.js";
import type { BoardActionResult } from "./board.js";
import { canClearBoard, type Boards } from "./boards.js";
import type { Decor } from "./decor.js";
import { SLOW_CLIENT_BYTES, type BridgeLink, type ClientLink, type Hub, type WatchResult } from "./hub.js";
import { Meetings } from "./meetings.js";
import { LoungeMusic } from "./music.js";
import { NudgeGate } from "./nudge.js";
import { PrivateLog } from "./private-log.js";
import { ByteBudget, MessageRate } from "./rate.js";
import { RoomLog } from "./room-log.js";
import type { Schedule } from "./schedule.js";
import { ScreenRelay } from "./screen.js";
import type { OfficeStats } from "./stats.js";
import { TypingTracker } from "./typing.js";
import { VoiceRelay } from "./voice.js";
import type { Person, World } from "./world.js";

export interface SocketDeps {
  ctx: AppContext;
  accounts: AccountServices;
  hub: Hub;
  world: World;
  schedule: Schedule;
  boards: Boards;
  decor: Decor;
  stats: OfficeStats;
  /** A marca do mapa (`LoadedMap.mark`). */
  mapMark: string;
}

export interface SocketOptions {
  sweepMs?: number;
  helloTimeoutMs?: number;
  heartbeatMs?: number;
  /** De quanto em quanto tempo o servidor confere quem parou de digitar sem avisar (#57). */
  typingSweepMs?: number;
  /** De quanto em quanto tempo o servidor confere as telas compartilhadas (#118). */
  screenTickMs?: number;
}

const HEARTBEAT_MS = 30_000;
const BRIDGE_MAX_PAYLOAD = LIMITS.maxFrameBytes + 16 * 1024;
/** 32 KB: um `agentInput` de 4096 caracteres de controle (#73) vira ~24 KB de JSON (`\u001b`). */
const CLIENT_MAX_PAYLOAD = 32 * 1024;
/** O que o colega liberado digita (#73): até 16 KB/s por pessoa; o excesso é descartado sem derrubar a conexão. */
const REMOTE_INPUT_BYTES_PER_SECOND = 16 * 1024;
/** O mouse do colega liberado (#170): o app manda até 20 por segundo, que com os 25 da digitação cabem no total. */
const REMOTE_MOUSE_PER_SECOND = 25;
/** Um pacote de voz (#89) tem até `VOICE.maxPacketBytes`; um maior que este teto derruba a conexão. */
const VOICE_MAX_PAYLOAD = 4 * 1024;
const BRIDGE_MESSAGES_PER_SECOND = 100;
const CLIENT_MESSAGES_PER_SECOND = 50;
const MOVES_PER_SECOND = 20;
const WATCHES_PER_SECOND = 20;
const CHATS_PER_SECOND = 5;
/** O app manda um aviso de digitando a cada 3 s, ou quando começa e para: 2 por segundo sobram. */
const TYPINGS_PER_SECOND = 2;
/** Trocar o status ou ficar ausente sozinho: 2 por segundo sobram (#60). */
const STATUS_PER_SECOND = 2;
/** Reações rápidas no mapa: no máximo 2 por segundo por pessoa (#59). */
const REACTIONS_PER_SECOND = 2;
/** Recados por segundo (#77): o mesmo limite do status, numa cota própria (um não descarta o outro). */
const NOTES_PER_SECOND = STATUS_PER_SECOND;
/** Pedidos de cutucar por segundo (#107), contando os recusados; o excesso é descartado sem derrubar. */
const NUDGES_PER_SECOND = 2;
/** PRs mostrados ou tirados por segundo (#120): folga para quem volta com vários agentes; o excesso é descartado sem derrubar. */
const AGENT_PRS_PER_SECOND = 20;
/** Pedidos da reunião por segundo (#122), somados; o excesso é descartado sem derrubar. */
const MEETING_REQUESTS_PER_SECOND = 5;
/** Pedidos da reunião marcada por segundo (#124), somados; o excesso é descartado sem derrubar. */
const SCHEDULE_REQUESTS_PER_SECOND = MEETING_REQUESTS_PER_SECOND;
/** Pedidos do quadro branco por segundo (#119), dentro das 50 gerais; o excesso é descartado sem derrubar. */
const BOARD_MESSAGES_PER_SECOND = 30;
/** Pedidos de decorar por segundo (#127), somados; o excesso é descartado sem derrubar. */
const DECOR_REQUESTS_PER_SECOND = 5;
/** Pedidos de passar a música por segundo (#125); o excesso é descartado sem derrubar. */
const MUSIC_SKIPS_PER_SECOND = 5;
/** Pedidos dos números do escritório por segundo (#176): o app pede ao abrir e a cada 30 s; o excesso é descartado sem derrubar. */
const STATS_REQUESTS_PER_SECOND = 2;
/** O app manda no máximo 10/s; fora da cota do quadro, para o ponteiro nunca tomar a vez de um traço. */
const BOARD_CURSORS_PER_SECOND = 12;
/** Mutar e desmutar (#89): folgado, porque um aviso descartado deixaria os outros vendo o estado errado. */
const VOICE_STATES_PER_SECOND = 10;
/** Começar, parar, ver e esconder uma tela (#118), somados; o excesso é descartado sem derrubar. */
const SCREEN_REQUESTS_PER_SECOND = 10;
const CONNECTIONS_PER_MINUTE = 20;
/** Conversas privadas paradas há mais tempo que isto somem da memória (#76). */
const PRIVATE_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
/** Por que o `watch` foi recusado, do jeito que o navegador entende. */
const WATCH_END_REASON = { gone: "agent-gone", denied: "left-zone", closed: "desk-closed" } as const satisfies Record<Exclude<WatchResult, "ok">, string>;

interface BridgeConnection {
  ws: WebSocket;
  tokenId: number;
  userId: number;
}

/** O que o resto do servidor pode fazer com as conexões (o console e a administração pelo app, #71). */
/** Quanto a aba de quem foi tirado do escritório tem para responder ao fechamento antes de ser derrubada (#71). */
const REMOVE_TERMINATE_MS = 2_000;

export interface SocketControl {
  /**
   * Tira a pessoa do escritório (#71), na hora: sai do mapa (quem escolhia a mesa só fecha), a aba fecha com `code` (e é
   * derrubada se não responder ao fechamento), as pontes e os agentes dela somem e a mesa fica livre na tela. O banco
   * (sessões, tokens, mesa) é de quem chama.
   */
  removeUser(userId: number, code: number): void;
  /** O papel da pessoa mudou (#71): o mapa passa a mostrar o novo e todos recebem `playerRole`. */
  setRole(userId: number, role: PlayerRole | null): void;
}

interface ClientConnection {
  ws: WebSocket;
  sessionId: string;
  link: ClientLink;
}

export function registerSockets(app: FastifyInstance, deps: SocketDeps, options: SocketOptions = {}): SocketControl {
  const { ctx, accounts, hub, world, schedule, boards, decor, stats } = deps;
  const origin = ctx.config.publicUrl.origin;
  const helloTimeoutMs = options.helloTimeoutMs ?? 10_000;
  const bridgeServer = new WebSocketServer({ noServer: true, maxPayload: BRIDGE_MAX_PAYLOAD });
  const clientServer = new WebSocketServer({ noServer: true, maxPayload: CLIENT_MAX_PAYLOAD });
  const voiceServer = new WebSocketServer({ noServer: true, maxPayload: VOICE_MAX_PAYLOAD });
  const voice = new VoiceRelay(world, ctx.now, () => stats.spoke());
  const music = new LoungeMusic(ctx.now);
  const screenServer = new WebSocketServer({ noServer: true, maxPayload: SCREEN_MAX_MESSAGE });
  const screens = new ScreenRelay(
    world,
    ctx.now,
    (userId, message) => clients.get(userId)?.link.send(message),
    (userId, active) => {
      world.setSharing(userId, active);
      hub.broadcast({ type: "playerSharing", playerId: userId, active });
    },
  );
  world.deskChanged = () => screens.recheck();
  const bridges = new Set<BridgeConnection>();
  /** Conexão que não responde ao ping (notebook dormindo, rede trocada) cai: sem isso, avatar fantasma e "dono ausente" errado. */
  const alive = new WeakMap<WebSocket, boolean>();
  const trackAlive = (ws: WebSocket) => {
    alive.set(ws, true);
    ws.on("pong", () => alive.set(ws, true));
    // Mensagem também prova que a conexão vive: com o envio congestionado (ponte com upload fraco), o pong chega depois dos quadros.
    ws.on("message", () => alive.set(ws, true));
  };
  const clients = new Map<number, ClientConnection>();
  /** Quem ainda escolhe a mesa ao entrar (#68): fechados com `officeFull` se a última mesa livre acabar. */
  const choosers = new Map<WebSocket, { userId: number; enter(): void }>();
  const hasFreeDesk = () => world.desks().some((desk) => desk.ownerId === null);
  /**
   * Depois de uma mesa mudar de dono: quem escolhia e já ganhou mesa (pela própria ponte, por exemplo) entra com ela; quem
   * continua sem mesa, sem mesa livre, não tem mais o que escolher.
   */
  function settleChoosers(): void {
    for (const [ws, chooser] of [...choosers]) {
      if (world.deskIdOf(chooser.userId) !== null) chooser.enter();
      else if (!hasFreeDesk()) ws.close(CLOSE_CODES.officeFull, "office full");
    }
  }
  /** Cotas por pessoa (não por conexão): reconectar não zera nada. */
  const ratesByUser = new Map<number, { total: MessageRate; move: MessageRate; watch: MessageRate; chat: MessageRate; typing: MessageRate; status: MessageRate; reaction: MessageRate; note: MessageRate; nudge: MessageRate; agentPr: MessageRate; meeting: MessageRate; schedule: MessageRate; board: MessageRate; decor: MessageRate; music: MessageRate; stats: MessageRate; cursor: MessageRate; voice: MessageRate; connect: MessageRate; voiceConnect: MessageRate; screen: MessageRate; screenConnect: MessageRate; input: ByteBudget; mouse: MessageRate }>();
  const nudges = new NudgeGate();
  /** O intervalo entre dois convites à mesma pessoa (#122): encerrar e começar outra reunião não o zera. */
  const invites = new NudgeGate();
  const meetings = new Meetings();
  meetings.openChanged = (open) => stats.meetings(open);
  world.onlineChanged = (people) => stats.people(people);
  hub.workingChanged = (working) => stats.agents(working);
  world.roomShut = (userId, room) => meetings.shuts(userId, room);
  const personName = (userId: number) => world.nameOf({ id: userId, name: accounts.users.byId(userId)?.name ?? "?" });
  /** A reunião como a pessoa a vê; quem conduz também sabe se o quadro reservado tem algo a perder (#119). */
  const meetingFor = (userId: number, room: string): MeetingInfo | null => {
    const meeting = meetings.viewFor(userId, room, personName);
    return meeting?.closed && meeting.hostId === userId && boards.secretUsed(room) ? { ...meeting, boardUsed: true } : meeting;
  };
  /** Conta a todos como está a reunião da sala, cada um com o que pode saber (#122). */
  const sendMeeting = (room: string) => {
    for (const [userId, { link }] of clients) link.send({ type: "meetingUpdated", room, meeting: meetingFor(userId, room) });
  };
  const isAdminUser = (userId: number) => {
    const account = accounts.users.byId(userId);
    return account !== null && roleOf(account) !== null;
  };
  /** Em qual sala cada pessoa está com o quadro branco aberto (#119). */
  const boardRoomByUser = new Map<number, string>();
  const canClearFor = (userId: number, room: string) => canClearBoard(meetings.hostOf(room), userId, isAdminUser(userId));
  /** Segue a mesma regra do Hub para quem está atrasado (`SLOW_CLIENT_BYTES`). */
  const sendChecked = (link: ClientLink, message: ServerToClient) => {
    if (link.bufferedAmount() > SLOW_CLIENT_BYTES) {
      link.close(CLOSE_CODES.rateLimited, "connection too slow");
      return;
    }
    link.send(message);
  };
  /** Envia uma atualização do quadro só a quem está com ele aberto e dentro da sala agora (#119). */
  const sendToBoard = (room: string, message: ServerToClient) => {
    for (const [userId, openRoom] of [...boardRoomByUser]) {
      if (openRoom !== room || world.roomOf(userId) !== room) continue;
      const client = clients.get(userId);
      if (client) sendChecked(client.link, message);
    }
  };
  /** O ponteiro de uma pessoa, para os outros com o quadro aberto. Quem está atrasado fica sem este: o próximo já traz a posição nova. */
  const sendCursor = (room: string, person: { id: number; name: string }, at: BoardCursorPoint | null) => {
    for (const [userId, openRoom] of boardRoomByUser) {
      if (userId === person.id || openRoom !== room || world.roomOf(userId) !== room) continue;
      const link = clients.get(userId)?.link;
      if (link && (at === null || link.bufferedAmount() < SLOW_CLIENT_BYTES / 4)) link.send({ type: "boardCursor", person, at });
    }
  };
  /** Envia o quadro inteiro (com `secret` e `canClear` certos para esta pessoa). */
  const sendBoardSnapshot = (userId: number, room: string, clearedBy?: { id: number; name: string }) => {
    if (boardRoomByUser.get(userId) !== room || world.roomOf(userId) !== room) return;
    const client = clients.get(userId);
    if (!client) return;
    const board = boards.of(room);
    const { notes, strokes } = board.snapshot();
    sendChecked(client.link, {
      type: "board",
      room,
      board: board.id,
      secret: boards.isSecret(room),
      canClear: canClearFor(userId, room),
      notes,
      strokes,
      ...(clearedBy && { clearedBy }),
    });
  };
  /** Reenvia o quadro para todos com ele aberto na sala (porta abriu/fechou, reunião mudou, limpeza). */
  const syncBoardRoom = (room: string, clearedBy?: { id: number; name: string }) => {
    for (const [userId, openRoom] of [...boardRoomByUser]) {
      if (openRoom === room) sendBoardSnapshot(userId, room, clearedBy);
    }
  };
  /** Caminho único para encerrar o quadro reservado quando a porta abre ou a reunião acaba (#119). */
  const endSecretBoard = (room: string, alwaysSync = false) => {
    if (boards.endSecret(room) || alwaysSync) syncBoardRoom(room);
  };
  /** Tira a pessoa da lista do quadro, solta o que segurava e, se saiu da sala, avisa `boardClosed`. */
  const closeBoardFor = (userId: number, notifyLeft: boolean, link?: ClientLink) => {
    const room = boardRoomByUser.get(userId);
    if (room === undefined) return;
    boardRoomByUser.delete(userId);
    sendCursor(room, { id: userId, name: "" }, null);
    for (const event of boards.release(room, userId)) sendToBoard(room, event);
    if (notifyLeft) {
      const target = link ?? clients.get(userId)?.link;
      if (target) sendChecked(target, { type: "boardClosed" });
    }
  };
  /** Faz a mudança e, se o quadro reservado passou a ter algo (ou ficou vazio), conta a quem conduz. */
  const trackSecretUse = <T>(room: string, act: () => T): T => {
    const before = boards.secretUsed(room);
    const result = act();
    const hostId = boards.secretUsed(room) === before ? null : meetings.hostOf(room);
    if (hostId !== null) clients.get(hostId)?.link.send({ type: "meetingUpdated", room, meeting: meetingFor(hostId, room) });
    return result;
  };
  /** Aplica o resultado de uma ação com `ref`: responde `boardResult` antes do repasse para o app ligar `ref` ao `id`. */
  const applyBoardAction = (room: string, link: ClientLink, ref: number, act: () => BoardActionResult) => {
    const outcome = trackSecretUse(room, act);
    if (outcome.changed) boards.markDirty(room);
    sendChecked(link, {
      type: "boardResult",
      ref,
      result: outcome.result,
      ...(outcome.id !== undefined ? { id: outcome.id } : {}),
      ...(outcome.rev !== undefined ? { rev: outcome.rev } : {}),
    });
    for (const event of outcome.events) sendToBoard(room, event);
  };
  /** Envia a lista de reuniões marcadas a uma pessoa; `people` só vem em resposta a `scheduleOpen` (#124). */
  const sendScheduleList = (userId: number, withPeople = false) => {
    const client = clients.get(userId);
    if (!client || !world.isOnline(userId)) return;
    const { mine, busy } = schedule.viewFor(userId, ctx.now(), isAdminUser(userId));
    client.link.send(withPeople ? { type: "scheduleList", mine, busy, people: accounts.users.active() } : { type: "scheduleList", mine, busy });
  };
  /** Atualiza a lista sem `people` para os conectados afetados (ou todos online, quando `userIds` é omitido). */
  const broadcastScheduleList = (userIds?: Iterable<number>) => {
    const targets = userIds ?? clients.keys();
    for (const userId of new Set(targets)) sendScheduleList(userId, false);
  };
  /** Manda aviso de reunião marcada a quem marcou e aos convidados ativos que não recusaram (exceto `excludeUserId`). */
  const sendScheduleAlert = (kind: ScheduleAlertKind, meeting: ScheduledMeeting, excludeUserId?: number, by?: string) => {
    const recipients = new Set<number>([meeting.host.id, ...meeting.guests.filter((g) => !g.declined).map((g) => g.id)]);
    if (excludeUserId !== undefined) recipients.delete(excludeUserId);
    for (const id of recipients) {
      if (!world.isOnline(id)) continue;
      clients.get(id)?.link.send({ type: "scheduleAlert", kind, meeting, ...(by !== undefined ? { by } : {}) });
    }
  };
  /** Dispara avisos vencidos (`soon`, `now` e `cancelled` de contas desativadas); devolve os ids que receberam `now`. */
  const flushScheduleDue = (): Set<number> => {
    const events = schedule.due(ctx.now());
    const alertedNow = new Set<number>();
    let cancelledAny = false;
    for (const event of events) {
      if (event.kind === "cancelled") {
        cancelledAny = true;
        sendScheduleAlert("cancelled", event.meeting, event.meeting.host.id);
      } else {
        if (event.kind === "now") alertedNow.add(event.meeting.id);
        sendScheduleAlert(event.kind, event.meeting);
        // Quem marcou já esperava dentro da sala: começa na hora, sem precisar sair e entrar.
        const { host, room } = event.meeting;
        if (event.kind === "now" && roomByUser.get(host.id) === room && tryAutoStartScheduled(host.id, room)) {
          sendMeeting(room);
          syncBoardRoom(room);
        }
      }
    }
    if (cancelledAny) broadcastScheduleList();
    return alertedNow;
  };
  const scheduledGuestsFor = (meeting: ScheduledMeeting): number[] => [
    meeting.host.id,
    ...meeting.guests.filter((g) => !g.declined).map((g) => g.id),
  ];
  /** Quem marcou entra na sala na hora (de 5 min antes até o fim): inicia a reunião com os convidados que não recusaram (#124). */
  const tryAutoStartScheduled = (userId: number, room: string): boolean => {
    const scheduled = schedule.current(room, ctx.now());
    if (!scheduled || scheduled.host.id !== userId) return false;
    return meetings.start(userId, room, scheduledGuestsFor(scheduled));
  };
  /** Convidados herdados ao clicar em Iniciar reunião na hora marcada (só para quem marcou ou foi convidado sem recusar). */
  const startScheduledGuests = (userId: number, room: string): number[] => {
    const scheduled = schedule.current(room, ctx.now());
    if (!scheduled) return [];
    const participant = scheduled.host.id === userId || scheduled.guests.some((g) => g.id === userId && !g.declined);
    return participant ? scheduledGuestsFor(scheduled) : [];
  };
  const typing = new TypingTracker(ctx.now);
  /** Onde a pessoa estava digitando (#78): id da sala, ou null para o chat geral. */
  const typingRoom = new Map<number, string | null>();
  /** Última sala conhecida de quem está online (#78), para detectar entrada e saída. */
  const roomByUser = new Map<number, string>();
  const roomLog = new RoomLog();
  const privateLog = new PrivateLog();
  let nextPrivateId = 1;
  /** Manda só a quem está dentro da sala neste instante (#78). */
  const sendToRoom = (room: string, message: ServerToClient, exceptUserId?: number) => {
    for (const userId of world.inRoom(room)) {
      if (userId === exceptUserId) continue;
      clients.get(userId)?.link.send(message);
    }
  };
  /** Limpa o estado de sala quando a pessoa sai do escritório; se a sala esvaziou, apaga o histórico (#78). */
  const leaveRoom = (userId: number) => {
    closeBoardFor(userId, false);
    for (const room of meetings.cancelKnocks(userId)) sendMeeting(room);
    const previous = roomByUser.get(userId) ?? null;
    roomByUser.delete(userId);
    typingRoom.delete(userId);
    if (previous === null) return;
    if (world.inRoom(previous).length === 0) roomLog.clear(previous);
    if (meetings.left(userId, previous, ctx.now())) {
      endSecretBoard(previous);
      sendMeeting(previous);
    }
  };
  /** Detecta troca de sala no movimento: encerra o "digitando" antigo, limpa sala vazia e envia histórico da nova (#78). */
  const onRoomChange = (userId: number, link: ClientLink) => {
    const previous = roomByUser.get(userId) ?? null;
    const current = world.roomOf(userId);
    if (previous === current) return;
    if (current !== null) roomByUser.set(userId, current);
    else roomByUser.delete(userId);
    if (typing.stop(userId)) sendTypingStop(userId, typingRoom.get(userId) ?? null, link);
    typingRoom.delete(userId);
    if (previous !== null) {
      closeBoardFor(userId, true, link);
      // Os pontinhos de quem segue digitando lá dentro não chegariam mais a quem saiu: apaga agora.
      for (const [playerId, scope] of typingRoom) {
        if (scope === previous && playerId !== userId) link.send({ type: "playerTyping", playerId, active: false });
      }
      link.send({ type: "roomLeft", room: previous });
      if (world.inRoom(previous).length === 0) roomLog.clear(previous);
      if (meetings.left(userId, previous, ctx.now())) {
        endSecretBoard(previous);
        sendMeeting(previous);
      }
    }
    if (current !== null) {
      meetings.entered(userId, current);
      if (tryAutoStartScheduled(userId, current)) {
        sendMeeting(current);
        syncBoardRoom(current);
      }
      link.send({ type: "roomHistory", room: current, chat: roomLog.history(current) });
    }
  };
  /** O fim do "digitando" de quem estava em `scope` (sala ou null = geral), para quem via. */
  const sendTypingStop = (userId: number, scope: string | null, link?: ClientLink) => {
    const stopped: ServerToClient = { type: "playerTyping", playerId: userId, active: false };
    if (scope !== null) sendToRoom(scope, stopped, userId);
    else hub.broadcast(stopped, link);
  };
  const ratesFor = (userId: number) => {
    let rates = ratesByUser.get(userId);
    if (!rates) {
      rates = {
        total: new MessageRate(CLIENT_MESSAGES_PER_SECOND, 1000, ctx.now),
        move: new MessageRate(MOVES_PER_SECOND, 1000, ctx.now),
        input: new ByteBudget(REMOTE_INPUT_BYTES_PER_SECOND, 1000, ctx.now),
        mouse: new MessageRate(REMOTE_MOUSE_PER_SECOND, 1000, ctx.now),
        watch: new MessageRate(WATCHES_PER_SECOND, 1000, ctx.now),
        chat: new MessageRate(CHATS_PER_SECOND, 1000, ctx.now),
        typing: new MessageRate(TYPINGS_PER_SECOND, 1000, ctx.now),
        status: new MessageRate(STATUS_PER_SECOND, 1000, ctx.now),
        reaction: new MessageRate(REACTIONS_PER_SECOND, 1000, ctx.now),
        note: new MessageRate(NOTES_PER_SECOND, 1000, ctx.now),
        nudge: new MessageRate(NUDGES_PER_SECOND, 1000, ctx.now),
        agentPr: new MessageRate(AGENT_PRS_PER_SECOND, 1000, ctx.now),
        meeting: new MessageRate(MEETING_REQUESTS_PER_SECOND, 1000, ctx.now),
        schedule: new MessageRate(SCHEDULE_REQUESTS_PER_SECOND, 1000, ctx.now),
        board: new MessageRate(BOARD_MESSAGES_PER_SECOND, 1000, ctx.now),
        decor: new MessageRate(DECOR_REQUESTS_PER_SECOND, 1000, ctx.now),
        music: new MessageRate(MUSIC_SKIPS_PER_SECOND, 1000, ctx.now),
        stats: new MessageRate(STATS_REQUESTS_PER_SECOND, 1000, ctx.now),
        cursor: new MessageRate(BOARD_CURSORS_PER_SECOND, 1000, ctx.now),
        voice: new MessageRate(VOICE_STATES_PER_SECOND, 1000, ctx.now),
        connect: new MessageRate(CONNECTIONS_PER_MINUTE, 60_000, ctx.now),
        voiceConnect: new MessageRate(CONNECTIONS_PER_MINUTE, 60_000, ctx.now),
        screen: new MessageRate(SCREEN_REQUESTS_PER_SECOND, 1000, ctx.now),
        screenConnect: new MessageRate(CONNECTIONS_PER_MINUTE, 60_000, ctx.now),
      };
      ratesByUser.set(userId, rates);
    }
    return rates;
  };

  app.server.on("upgrade", (request: IncomingMessage, socket, head) => {
    let path: string;
    try {
      path = new URL(request.url ?? "/", "http://localhost").pathname;
    } catch {
      // Alvo malformado que o parser HTTP aceita: sem isto, o processo cairia.
      return socket.destroy();
    }
    try {
      if (path === "/ws/bridge") bridgeServer.handleUpgrade(request, socket, head, (ws) => onBridge(ws, request));
      else if (path === "/ws/client") clientServer.handleUpgrade(request, socket, head, (ws) => onClient(ws, request));
      else if (path === "/ws/voice") voiceServer.handleUpgrade(request, socket, head, (ws) => onSide(ws, request, "voiceConnect", voice));
      else if (path === "/ws/screen") screenServer.handleUpgrade(request, socket, head, (ws) => onSide(ws, request, "screenConnect", screens));
      else socket.destroy();
    } catch (error) {
      // Erro do servidor ao abrir a conexão (banco fora do ar, por exemplo): registra e derruba só esta conexão.
      ctx.log(`error opening the connection ${path}: ${(error as Error).message}`);
      socket.destroy();
    }
  });

  /** Garante a mesa da pessoa (primeiro acesso pelo navegador ou pela ponte) e avisa quem está online. */
  function ensureDesk(person: Person): string | null {
    try {
      const { deskId } = accounts.desks.ensure(person.id, world.map.desks.map((desk) => desk.id));
      const changed = world.setDesk(person, deskId);
      for (const desk of changed) hub.broadcast({ type: "deskUpdated", desk });
      if (changed.length > 0) settleChoosers();
      return deskId;
    } catch (error) {
      // Nunca derruba a conexão: a pessoa segue com a mesa que o servidor já conhecia (ou sem mesa).
      ctx.log(`couldn't save the desk: ${(error as Error).message}`);
      return world.deskIdOf(person.id);
    }
  }

  /**
   * Trocar de mesa (#63): grava antes (é o banco que decide quem fica com a mesa disputada), depois avisa todo mundo das
   * duas mesas e encerra quem assistia os agentes da pessoa e ficou fora da zona nova. A mesa fechada segue a pessoa.
   */
  function claimDesk(person: Person, link: ClientLink, deskId: string, onDesk?: () => void): void {
    let result: ReturnType<typeof accounts.desks.claim>;
    try {
      result = accounts.desks.claim(person.id, deskId, world.map.desks.map((desk) => desk.id));
    } catch (error) {
      // O índice único de `desk_id` barrou uma corrida pela mesma mesa: quem chegou depois fica sem ela.
      ctx.log(`couldn't change the desk: ${(error as Error).message}`);
      result = "taken";
    }
    // "same" só acontece para quem escolhe se uma ponte já lhe deu essa mesa: entra do mesmo jeito.
    if (result === "same") return onDesk?.();
    if (result !== "ok") {
      link.send({ type: "deskClaimFailed", deskId, reason: result });
      return settleChoosers();
    }
    for (const desk of world.setDesk(person, deskId)) hub.broadcast({ type: "deskUpdated", desk });
    onDesk?.();
    hub.recheckOwner(person.id);
    settleChoosers();
  }

  /** Mesa fechada (spec 9, regra 3): fecha em memória antes de tudo, encerra quem assiste e avisa todo mundo. */
  function setDeskClosed(person: Person, closed: boolean): void {
    const changed = world.setClosed(person, closed);
    if (closed) hub.closeDesk(person.id);
    for (const desk of changed) hub.broadcast({ type: "deskUpdated", desk });
    try {
      accounts.desks.setClosed(person.id, closed);
    } catch (error) {
      // A mesa continua como a pessoa pediu até o servidor reiniciar.
      ctx.log(`couldn't save the closed desk: ${(error as Error).message}`);
    }
  }

  function onBridge(ws: WebSocket, request: IncomingMessage): void {
    ws.on("error", () => {});
    trackAlive(ws);
    const auth = accounts.tokens.verify(bearerToken(request.headers.authorization));
    // Fecha depois do upgrade: a ponte entende 4001 como fatal e para de tentar.
    if (!auth) return ws.close(CLOSE_CODES.unauthorized, "invalid token");
    accounts.tokens.touch(auth.tokenId);
    const connection: BridgeConnection = { ws, tokenId: auth.tokenId, userId: auth.user.id };
    bridges.add(connection);
    const link: BridgeLink = {
      tokenId: auth.tokenId,
      sendViewers: (n) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "viewers", n }));
      },
      sendRemoteInput: (userId, data) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "remoteInput", userId, data }));
      },
      sendRemoteMouse: (userId, mouse) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "remoteMouse", userId, mouse }));
      },
      sendShareRevoked: () => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "shareRevoked" }));
      },
      close: (code, reason) => ws.close(code, reason),
    };
    const rate = new MessageRate(BRIDGE_MESSAGES_PER_SECOND, 1000, ctx.now);
    let agentId: string | null = null;
    const helloTimer = setTimeout(() => {
      if (agentId === null) ws.close(CLOSE_CODES.invalidMessage, "hello not received");
    }, helloTimeoutMs);

    ws.on("message", (data, isBinary) => {
      if (ws.readyState !== ws.OPEN) return;
      if (!rate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many messages");
      const text = isBinary ? null : data.toString();
      if (agentId === null) {
        const hello = text === null ? null : parseJson(BridgeHello, text);
        if (!hello) return ws.close(CLOSE_CODES.invalidMessage, "expected hello");
        if (hello.protocol !== AGENT_PROTOCOL_VERSION) return ws.close(CLOSE_CODES.protocolMismatch, "incompatible protocol version");
        // Token revogado entre o upgrade e o hello: o hub ainda não conhece esta ponte.
        if (!accounts.tokens.isValid(auth.tokenId)) return ws.close(CLOSE_CODES.unauthorized, "token revoked");
        // A conta lida agora, e não a do upgrade: o nome pode ter mudado com a ponte já conectada (#49).
        const owner = accounts.users.byId(auth.user.id) ?? auth.user;
        ensureDesk(owner);
        const result = hub.registerAgent({ id: owner.id, name: owner.name }, hello, link);
        if (!result.ok) return ws.close(CLOSE_CODES.invalidMessage, "agentId in use");
        agentId = hello.agentId;
        clearTimeout(helloTimer);
        return;
      }
      const message = text === null ? null : parseJson(AgentToServer, text);
      if (!message) return ws.close(CLOSE_CODES.invalidMessage, "invalid message");
      if (message.type === "frame") hub.agentFrame(link, agentId!, message);
      else if (message.type === "status") hub.agentStatus(link, agentId!, message.state);
      else if (message.type === "shareChanged") hub.share(link, agentId!, message.userId);
      else if (message.type === "renamed") hub.agentRenamed(link, agentId!, message.label);
      else ws.close(CLOSE_CODES.invalidMessage, "repeated hello");
    });

    ws.on("close", (code) => {
      clearTimeout(helloTimer);
      bridges.delete(connection);
      if (agentId === null) return;
      // 1000: a ponte fechou de propósito (a IA terminou); queda de rede chega como 1006.
      if (code === 1000) hub.agentEnded(link, agentId);
      else hub.agentDisconnected(link, agentId);
    });
  }

  /**
   * A voz (#89) e a tela (#118) são conexões a mais de quem já está no escritório, com a mesma sessão. Elas não abrem nada
   * sozinhas e caem junto com a conexão principal.
   */
  function onSide(ws: WebSocket, request: IncomingMessage, quota: "voiceConnect" | "screenConnect", relay: { attach(userId: number, ws: WebSocket): void }): void {
    ws.on("error", () => {});
    trackAlive(ws);
    if (!originAllowed(request.headers, origin)) return ws.close(CLOSE_CODES.originNotAllowed, "origin not allowed");
    const sessionId = sessionIdOf(request.headers);
    const user = accounts.sessions.lookup(sessionId, { renew: false });
    if (!user) return ws.close(CLOSE_CODES.unauthorized, "log in");
    if (clients.get(user.id)?.sessionId !== sessionId || !world.isOnline(user.id)) return ws.close(CLOSE_CODES.unauthorized, "enter the office first");
    if (!ratesFor(user.id)[quota].allow()) return ws.close(CLOSE_CODES.rateLimited, "too many connections");
    relay.attach(user.id, ws);
  }

  function onClient(ws: WebSocket, request: IncomingMessage): void {
    ws.on("error", () => {});
    trackAlive(ws);
    if (!originAllowed(request.headers, origin)) return ws.close(CLOSE_CODES.originNotAllowed, "origin not allowed");
    const sessionId = sessionIdOf(request.headers);
    // Abrir a página já renova a sessão via /api/me, que também reenvia o cookie; renovar aqui só faria o banco durar mais que o cookie.
    const user = accounts.sessions.lookup(sessionId, { renew: false });
    if (!user || !sessionId) return ws.close(CLOSE_CODES.unauthorized, "log in");

    const rates = ratesFor(user.id);
    if (!rates.connect.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many connections");

    // O app novo escolhe a mesa ao entrar (#68); o antigo (sem o parâmetro) recebe a primeira livre, como antes.
    const picks = pickDeskRequested(request.url);
    // Sem mesa e sem mesa livre: o escritório está cheio para quem chega. Antes de derrubar a outra aba da pessoa.
    if (picks && world.deskIdOf(user.id) === null && !hasFreeDesk()) return ws.close(CLOSE_CODES.officeFull, "office full");

    const previous = clients.get(user.id);
    previous?.ws.close(CLOSE_CODES.replacedByNewTab, "opened in another tab");
    const link: ClientLink = {
      userId: user.id,
      send: (message: ServerToClient) => {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
      },
      bufferedAmount: () => ws.bufferedAmount,
      close: (code, reason) => ws.close(code, reason),
    };
    const connection: ClientConnection = { ws, sessionId, link };
    clients.set(user.id, connection);
    if (!picks) ensureDesk(user);
    /** Ainda escolhendo: vê o escritório e recebe as novidades, mas não está no mapa (os outros não a veem). */
    let entered = world.deskIdOf(user.id) !== null || !picks;
    const agents = hub.addClient(link);
    // A aba antiga sai do Hub já, sem esperar o fechamento terminar (rede caída leva dezenas de segundos): ela para de
    // assistir e a permissão de digitar (#73) não passa para a aba nova. O `close` dela depois não muda nada.
    if (previous) {
      closeBoardFor(user.id, false);
      decor.release(user.id);
      hub.removeClient(previous.link);
      voice.drop(user.id);
      screens.drop(user.id);
      // O app que entra no lugar conta a própria voz; um antigo, sem ela, não conta nada, e de fato não ouve.
      const silent = { hearing: false, mic: false };
      if (world.voiceOf(user.id) && world.setVoice(user.id, silent)) hub.broadcast({ type: "playerVoice", playerId: user.id, state: silent }, link);
    }
    const sendWelcome = (choosing: boolean) =>
      link.send({
        type: "welcome",
        protocol: PROTOCOL_VERSION,
        // A conta lida agora: o papel pode ter mudado enquanto a pessoa escolhia a mesa (#71).
        me: { ...toMe(accounts.users.byId(user.id) ?? user), deskId: world.deskIdOf(user.id) },
        players: world.online(user.id),
        agents: choosing ? agents : hub.agentInfos(),
        desks: world.desks(),
        chat: world.chat(),
        privateChats: privateLog.forUser(user.id),
        features: [FEATURE_TYPING, FEATURE_STATUS, FEATURE_REACTIONS, FEATURE_CLAIM_DESK, FEATURE_ADMIN, FEATURE_STATUS_NOTE, FEATURE_PRIVATE_CHAT, FEATURE_ROOMS, FEATURE_SHARE, FEATURE_AGENT_MOUSE, FEATURE_AGENT_RENAME, FEATURE_VOICE, FEATURE_NUDGE, FEATURE_DESK_BUBBLE, FEATURE_MEETING, FEATURE_KNOCK, FEATURE_SCHEDULE, FEATURE_BOARD, FEATURE_SCREEN, FEATURE_AGENT_PR, FEATURE_DECOR, FEATURE_MUSIC, FEATURE_STATS],
        meetings: meetings.rooms().map((room) => meetingFor(user.id, room)!),
        ...(choosing ? { choosing: true } : {}),
        map: deps.mapMark,
        decor: decor.state(),
        music: music.state(),
      });
    /** Entra no mapa e avisa os outros (na primeira aba da pessoa). */
    const enter = () => {
      const firstTab = !world.isOnline(user.id);
      // O papel lido agora, e não o da conexão: pode ter mudado enquanto a pessoa escolhia a mesa (#71).
      const player = world.join(user, accounts.appearances.get(user.id), roleOf(accounts.users.byId(user.id) ?? user));
      const room = world.roomOf(user.id);
      let autoStartedRoom: string | null = null;
      if (room !== null) {
        roomByUser.set(user.id, room);
        meetings.entered(user.id, room);
        if (tryAutoStartScheduled(user.id, room)) autoStartedRoom = room;
      } else roomByUser.delete(user.id);
      return () => {
        if (room !== null) link.send({ type: "roomHistory", room, chat: roomLog.history(room) });
        screens.recheck(user.id);
        if (firstTab) hub.broadcast({ type: "playerJoined", player }, link);
        if (autoStartedRoom !== null) {
          sendMeeting(autoStartedRoom);
          syncBoardRoom(autoStartedRoom);
        }
        // Lista inicial sem `people` e aviso `now` só para quem entra durante a reunião (#124).
        sendScheduleList(user.id, false);
        const justAlerted = flushScheduleDue();
        for (const meeting of schedule.ongoingFor(user.id, ctx.now())) {
          if (!justAlerted.has(meeting.id)) link.send({ type: "scheduleAlert", kind: "now", meeting });
        }
      };
    };
    /** A escolha terminou (a mesa escolhida, ou uma que a ponte da pessoa ganhou): entra de fato. */
    const finishEntry = () => {
      if (entered) return;
      entered = true;
      choosers.delete(ws);
      const announce = enter();
      sendWelcome(false);
      announce();
    };
    if (entered) {
      const announce = enter();
      sendWelcome(false);
      announce();
    } else {
      choosers.set(ws, { userId: user.id, enter: finishEntry });
      sendWelcome(true);
    }
    const { total: rate, move: moveRate, watch: watchRate, chat: chatRate, typing: typingRate, status: statusRate, reaction: reactionRate, note: noteRate, nudge: nudgeRate, agentPr: agentPrRate, meeting: meetingRate, schedule: scheduleRate, board: boardRate, decor: decorRate, music: musicRate, stats: statsRate, cursor: cursorRate, voice: voiceRate, screen: screenRate, input: inputBudget, mouse: mouseRate } = rates;

    ws.on("message", (data, isBinary) => {
      if (ws.readyState !== ws.OPEN) return;
      if (!rate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many messages");
      const message = isBinary ? null : parseJson(ClientToServer, data.toString());
      if (!message) return ws.close(CLOSE_CODES.invalidMessage, "invalid message");
      if (!entered) {
        // Escolhendo a mesa (#68): só a escolha vale; o resto (andar, chat, reações) é ignorado sem derrubar.
        if (message.type !== "claimDesk") return;
        if (!watchRate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many messages");
        return claimDesk(user, link, message.deskId, finishEntry);
      }
      if (message.type === "move") {
        if (!moveRate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too much movement");
        const moved = world.move(user.id, message.x, message.y, message.dir, message.moving);
        if (moved) {
          const { id: playerId, x, y, dir, moving } = moved.player;
          // Recusado na porta de uma mesa fechada (#109): quem andou também recebe, para voltar à posição que vale.
          hub.broadcast({ type: "playerMoved", playerId, x, y, dir, moving }, moved.refused ? undefined : link);
          onRoomChange(user.id, link);
          screens.recheck(user.id);
        }
        hub.recheckWatch(link);
        return;
      }
      if (message.type === "chat") {
        if (!chatRate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many chat messages");
        // Com `room`, é para a sala: só se o servidor também vê a pessoa nela (senão descarta, nunca manda ao geral).
        const room = message.room ?? null;
        if (room !== null && world.roomOf(user.id) !== room) return;
        // Quem manda a mensagem parou de digitar: quem recebe a mensagem apaga os pontinhos sozinho; quem os via noutro
        // lugar (digitava no geral e mandou na sala, ou o contrário) recebe o fim.
        const wasTypingIn = typingRoom.get(user.id) ?? null;
        typingRoom.delete(user.id);
        if (typing.stop(user.id) && wasTypingIn !== room) sendTypingStop(user.id, wasTypingIn, link);
        if (room !== null) {
          stats.message();
          const entry: ChatEntry = { id: world.allocateChatId(), fromId: user.id, name: world.nameOf(user), text: message.text, at: ctx.now(), room };
          roomLog.add(room, entry);
          sendToRoom(room, { type: "chat", ...entry });
          return;
        }
        stats.message();
        hub.broadcast({ type: "chat", ...world.addChat(user, message.text, ctx.now()) });
        return;
      }
      if (message.type === "privateChat") {
        // Mesma cota do chat geral; não mexe no "digitando" do chat geral (#76).
        if (!chatRate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many chat messages");
        const target = message.toId !== user.id && world.isOnline(message.toId) ? clients.get(message.toId) : undefined;
        if (!target) {
          link.send({ type: "privateFailed", toId: message.toId, reason: "offline" });
          return;
        }
        const now = ctx.now();
        privateLog.sweep(now, PRIVATE_IDLE_MS);
        const entry: PrivateEntry = { id: nextPrivateId++, fromId: user.id, toId: message.toId, name: world.nameOf(user), text: message.text, at: now };
        privateLog.add(entry);
        const posted: ServerToClient = { type: "privateChat", ...entry };
        target.link.send(posted);
        link.send(posted);
        return;
      }
      if (message.type === "typing") {
        // Um aviso de digitando não vale uma desconexão: o excesso é só descartado.
        if (!typingRate.allow()) return;
        const room = message.room ?? null;
        if (message.active) {
          if (room !== null && world.roomOf(user.id) !== room) return;
          const previous = typingRoom.get(user.id) ?? null;
          const started = typing.start(user.id);
          if (!started && previous === room) return;
          typingRoom.set(user.id, room);
          if (!started && previous !== room) sendTypingStop(user.id, previous, link);
          const startedMsg: ServerToClient = { type: "playerTyping", playerId: user.id, active: true };
          if (room !== null) sendToRoom(room, startedMsg, user.id);
          else hub.broadcast(startedMsg, link);
          return;
        }
        const previous = typingRoom.get(user.id) ?? null;
        typingRoom.delete(user.id);
        if (typing.stop(user.id)) sendTypingStop(user.id, previous, link);
        return;
      }
      if (message.type === "setStatus") {
        // Trocar o status além do limite é só descartado, sem derrubar a conexão (#60).
        if (!statusRate.allow()) return;
        const noteBefore = world.visibleNote(user.id);
        const asked = message.focus && { until: message.focus.leftMs === null ? null : ctx.now() + message.focus.leftMs };
        if (!world.setStatus(user.id, message.status, asked)) return;
        const focus = world.focusOf(user.id);
        hub.broadcast({ type: "playerStatus", playerId: user.id, status: message.status, ...(focus ? { focus } : {}) }, link);
        // O recado aparece ao ficar Ausente ou Ocupado e some ao voltar (#105).
        const note = world.visibleNote(user.id);
        if (note !== noteBefore) hub.broadcast({ type: "playerStatusNote", playerId: user.id, note }, link);
        return;
      }
      if (message.type === "setStatusNote") {
        // Recados além do limite são descartados sem derrubar a conexão (#77). Quem escreveu recebe sempre: é a confirmação.
        // Os outros, só com ela Ausente ou Ocupada (#105).
        if (!noteRate.allow()) return;
        const visibleBefore = world.visibleNote(user.id);
        if (!world.setStatusNote(user.id, message.note)) return;
        link.send({ type: "playerStatusNote", playerId: user.id, note: message.note });
        const visible = world.visibleNote(user.id);
        if (visible !== visibleBefore) hub.broadcast({ type: "playerStatusNote", playerId: user.id, note: visible }, link);
        return;
      }
      if (message.type === "nudge") {
        if (!nudgeRate.allow()) return;
        const { toId } = message;
        const target = toId !== user.id && world.isOnline(toId) ? clients.get(toId) : undefined;
        const result: NudgeOutcome = !target ? "offline" : world.statusOf(toId) === "busy" ? "busy" : nudges.allow(user.id, toId, ctx.now()) ? "sent" : "tooSoon";
        if (result === "sent") target?.link.send({ type: "nudged", fromId: user.id, name: world.nameOf(user) });
        link.send({ type: "nudgeResult", toId, result });
        return;
      }
      if (message.type === "setAgentPr") {
        if (agentPrRate.allow()) hub.setPr(user.id, message.agentId, message.pr);
        return;
      }
      if (message.type === "meetingStart" || message.type === "meetingInvite" || message.type === "meetingDecline" || message.type === "meetingClose" || message.type === "meetingEnd") {
        // A reunião (#122): quem conduz, quem está na sala e quem tem convite, só o servidor diz.
        if (!meetingRate.allow()) return;
        const { room } = message;
        if (message.type === "meetingInvite") {
          const { toId } = message;
          if (!meetings.isHost(user.id, room) || toId === user.id || meetings.hasInvite(toId, room)) return;
          const target = world.isOnline(toId) ? clients.get(toId) : undefined;
          const result: MeetingInviteOutcome = !target ? "offline" : !invites.allow(user.id, toId, ctx.now()) ? "tooSoon" : world.statusOf(toId) === "busy" ? "busy" : "sent";
          if (target && result !== "tooSoon") {
            meetings.invite(user.id, room, toId);
            sendMeeting(room);
            target.link.send({ type: "meetingInvited", room, fromId: user.id, name: world.nameOf(user) });
          }
          link.send({ type: "meetingInviteResult", toId, result });
          return;
        }
        if (message.type === "meetingDecline") {
          const hostId = meetings.hostOf(room);
          if (hostId === null || !meetings.decline(user.id, room)) return;
          sendMeeting(room);
          clients.get(hostId)?.link.send({ type: "meetingInviteResult", toId: user.id, result: "declined" });
          return;
        }
        // O que se disse com a sala fechada não vai para quem entrar depois de ela abrir.
        const secret = meetings.isClosed(room);
        const isAdmin = () => roleOf(accounts.users.byId(user.id) ?? user) !== null;
        const changed =
          message.type === "meetingStart"
            ? meetings.start(user.id, room, startScheduledGuests(user.id, room))
            : message.type === "meetingClose"
              ? meetings.setClosed(user.id, room, message.closed)
              : meetings.end(user.id, room, isAdmin());
        if (!changed) return;
        if (secret) roomLog.clear(room);
        sendMeeting(room);
        if (message.type === "meetingClose" && message.closed) {
          boards.startSecret(room);
          syncBoardRoom(room);
        } else if (message.type === "meetingClose") {
          endSecretBoard(room);
        } else if (message.type === "meetingEnd") {
          endSecretBoard(room, true);
        } else {
          syncBoardRoom(room);
        }
        return;
      }
      if (message.type === "knock") {
        // Bater na porta (#123): só de perto dela, e com a sala fechada para a pessoa.
        if (!meetingRate.allow()) return;
        const { room } = message;
        const at = world.position(user.id);
        const hostId = meetings.hostOf(room);
        if (hostId === null || !at || !atDoorOf(world.map, room, at) || !meetings.canKnock(user.id, room)) return;
        const result = world.isOnline(hostId) && world.statusOf(hostId) === "busy" ? "busy" : meetings.knock(user.id, room, ctx.now());
        if (result === null) return;
        if (result === "sent") {
          sendMeeting(room);
          const knocked: ServerToClient = { type: "knocked", room, fromId: user.id, name: world.nameOf(user) };
          for (const id of new Set([...world.inRoom(room), hostId])) clients.get(id)?.link.send(knocked);
        }
        link.send({ type: "knockResult", room, result });
        return;
      }
      if (message.type === "knockAnswer") {
        if (!meetingRate.allow()) return;
        const { room, fromId, letIn } = message;
        if (!meetings.answer(user.id, room, fromId, letIn)) return;
        sendMeeting(room);
        clients.get(fromId)?.link.send({ type: "knockResult", room, result: letIn ? "letIn" : "notNow" });
        return;
      }
      if (message.type === "scheduleOpen" || message.type === "scheduleCreate" || message.type === "scheduleCancel" || message.type === "scheduleDecline") {
        // Reunião marcada (#124): cota de 5/s como nas reuniões; excesso é descartado sem derrubar.
        if (!scheduleRate.allow()) return;
        if (!accounts.users.isActive(user.id)) return;
        if (message.type === "scheduleOpen") {
          sendScheduleList(user.id, true);
          return;
        }
        if (message.type === "scheduleCreate") {
          // A sala tem de existir no mapa atual.
          if (!world.map.rooms.some((r) => r.id === message.room)) return;
          const outcome = schedule.create(
            user.id,
            { room: message.room, title: message.title, startsAt: message.startsAt, minutes: message.minutes, guests: message.guests },
            ctx.now(),
          );
          link.send({ type: "scheduleResult", result: outcome.result, ...(outcome.result === "clash" ? { clash: outcome.clash } : {}) });
          if (outcome.result === "created") broadcastScheduleList();
          return;
        }
        if (message.type === "scheduleCancel") {
          const cancelled = schedule.cancel(user.id, message.id, isAdminUser(user.id), ctx.now());
          if (!cancelled) return;
          sendScheduleAlert("cancelled", cancelled, user.id, user.id === cancelled.host.id ? undefined : world.nameOf(user));
          broadcastScheduleList();
          return;
        }
        const now = ctx.now();
        if (!schedule.decline(user.id, message.id, now)) return;
        const meeting = schedule.get(message.id, now);
        if (meeting) broadcastScheduleList([meeting.host.id, ...meeting.guests.map((g) => g.id)]);
        return;
      }
      if (message.type === "decorOpen" || message.type === "decorClose" || message.type === "decorSave") {
        // Decorar (#127): só o dono e os admins, e uma pessoa por vez.
        // Fechar não gasta a cota: um fechar ignorado deixaria a vez presa.
        if (message.type === "decorClose") return void decor.release(user.id);
        if (!decorRate.allow()) return;
        if (message.type === "decorOpen") {
          if (!isAdminUser(user.id)) return;
          const before = decor.turn;
          const holder = decor.open(user.id, message.take ?? false);
          const turn: ServerToClient = { type: "decorTurn", by: { id: holder, name: personName(holder) } };
          if (before !== null && before !== holder) clients.get(before)?.link.send(turn);
          link.send(turn);
          return;
        }
        const result = isAdminUser(user.id) ? decor.save(user.id, message.rev, message.pieces) : "turn";
        if (result === "saved") hub.broadcast({ type: "decorUpdated", ...decor.state(), by: { id: user.id, name: world.nameOf(user) } });
        else link.send({ type: "decorRefused", reason: result });
        return;
      }
      if (message.type === "musicSkip") {
        // Passar a música (#125): só quem a ouve, no lounge; no modo Ocupado ela fica muda, mas em foco não (#177).
        if (!musicRate.allow() || !world.hearsMusic(user.id) || (world.statusOf(user.id) === "busy" && !world.focusOf(user.id))) return;
        const changed = music.skip(message.to, message.from);
        if (changed) hub.broadcast({ type: "musicChanged", ...changed });
        return;
      }
      if (message.type === "getStats") {
        if (statsRate.allow()) link.send({ type: "stats", ...stats.read() });
        return;
      }
      if (message.type === "boardCursorMove") {
        if (!cursorRate.allow()) return;
        const room = boardRoomByUser.get(user.id);
        if (room === undefined || world.roomOf(user.id) !== room || message.board !== boards.of(room).id) return;
        sendCursor(room, { id: user.id, name: world.nameOf(user) }, message.at);
        return;
      }
      if (message.type === "boardClose") {
        closeBoardFor(user.id, false);
        return;
      }
      if (
        message.type === "boardOpen" ||
        message.type === "boardNoteAdd" ||
        message.type === "boardNoteHold" ||
        message.type === "boardNoteDrop" ||
        message.type === "boardNoteSet" ||
        message.type === "boardNoteRemove" ||
        message.type === "boardStroke" ||
        message.type === "boardErase" ||
        message.type === "boardClear"
      ) {
        // Quadro branco (#119): cota própria de 30/s dentro das 50 gerais; excesso descartado sem derrubar.
        if (!boardRate.allow()) return;
        if (message.type === "boardOpen") {
          if (!world.map.rooms.some((r) => r.id === message.room) || world.roomOf(user.id) !== message.room) return;
          if (boardRoomByUser.get(user.id) !== message.room) closeBoardFor(user.id, false);
          boardRoomByUser.set(user.id, message.room);
          boards.of(message.room).clearDeadRefs(user.id);
          sendBoardSnapshot(user.id, message.room);
          return;
        }
        // A regra de sala e o número do quadro são conferidos em TODA ação, não só em boardOpen.
        const room = boardRoomByUser.get(user.id);
        if (room === undefined || world.roomOf(user.id) !== room) return;
        const board = boards.of(room);
        if (message.board !== board.id) {
          if ("ref" in message) sendChecked(link, { type: "boardResult", ref: message.ref, result: "changed" });
          return;
        }
        if (message.type === "boardNoteAdd") {
          return applyBoardAction(room, link, message.ref, () => board.add({ x: message.x, y: message.y, color: message.color, text: message.text }));
        }
        if (message.type === "boardNoteHold") {
          for (const event of board.hold({ id: user.id, name: world.nameOf(user) }, message.id, ctx.now())) sendToBoard(room, event);
          return;
        }
        if (message.type === "boardNoteDrop") {
          for (const event of board.drop(user.id, message.id)) sendToBoard(room, event);
          return;
        }
        if (message.type === "boardNoteSet") {
          return applyBoardAction(room, link, message.ref, () => board.set(user.id, message, ctx.now()));
        }
        if (message.type === "boardNoteRemove") {
          return applyBoardAction(room, link, message.ref, () => board.remove(user.id, message.id, message.rev));
        }
        if (message.type === "boardStroke") {
          return applyBoardAction(room, link, message.ref, () => board.stroke(user.id, message));
        }
        if (message.type === "boardErase") {
          return applyBoardAction(room, link, message.ref, () => board.erase(message.id));
        }
        if (!canClearFor(user.id, room)) return;
        trackSecretUse(room, () => boards.clear(room));
        syncBoardRoom(room, { id: user.id, name: world.nameOf(user) });
        return;
      }
      if (message.type === "setVoice") {
        if (!voiceRate.allow()) return;
        if (world.setVoice(user.id, message.state)) hub.broadcast({ type: "playerVoice", playerId: user.id, state: message.state }, link);
        return;
      }
      if (message.type === "react") {
        // Reações além do limite são descartadas sem derrubar a conexão (#59).
        if (!reactionRate.allow()) return;
        stats.reacted(message.reaction);
        hub.broadcast({ type: "playerReacted", playerId: user.id, reaction: message.reaction }, link);
        return;
      }
      if (message.type === "screenStart" || message.type === "screenStop" || message.type === "screenWatch" || message.type === "screenPreview") {
        if (!screenRate.allow()) return;
        if (message.type === "screenWatch") return screens.watch(user.id, message.id, message.active);
        if (message.type === "screenPreview") return screens.preview(user.id, message.id, message.image);
        if (message.type === "screenStart") {
          const result = screens.start(user.id, message.place);
          if (typeof result === "string") link.send({ type: "screenRefused", reason: result });
          return;
        }
        const share = screens.find(message.id);
        if (!share) return;
        if (share.userId === user.id) return screens.stop(message.id, "stopped");
        // A tela de outra pessoa (#118): quem conduz a reunião, de dentro da sala, o dono e os admins do escritório.
        const hosting = share.place.kind === "room" && meetings.isHost(user.id, share.place.id) && world.screenPlaceOf(user.id)?.id === share.place.id;
        if (hosting || isAdminUser(user.id)) screens.stop(message.id, "byHost", world.nameOf(user));
        return;
      }
      if (message.type === "agentInput") {
        // O colega liberado digitando (#73): o excesso (mais de 4096 bytes, mais de 16 KB/s) se perde sem derrubar.
        const bytes = Buffer.byteLength(message.data, "utf8");
        if (bytes > LOCAL_INPUT_MAX || !inputBudget.allow(bytes)) return;
        hub.input(link, message.agentId, message.data);
        return;
      }
      if (message.type === "agentMouse") {
        // Como na digitação, o excesso se perde sem derrubar.
        if (mouseRate.allow()) hub.mouse(link, message.agentId, message.mouse);
        return;
      }
      if (!watchRate.allow()) return ws.close(CLOSE_CODES.rateLimited, "too many messages");
      if (message.type === "setDeskClosed") return setDeskClosed(user, message.closed);
      if (message.type === "unwatch") return hub.unwatch(link);
      if (message.type === "claimDesk") return claimDesk(user, link, message.deskId);
      const result = hub.watch(link, message.agentId);
      if (result !== "ok") link.send({ type: "watchEnded", agentId: message.agentId, reason: WATCH_END_REASON[result] });
    });

    ws.on("close", () => {
      choosers.delete(ws);
      hub.removeClient(link);
      if (clients.get(user.id) !== connection) return; // trocado por outra aba: a pessoa continua no mapa
      clients.delete(user.id);
      decor.release(user.id);
      voice.drop(user.id);
      screens.drop(user.id);
      // Saiu ainda escolhendo a mesa: não há o que avisar, a não ser que a pessoa já estivesse no mapa por uma aba
      // anterior (sem mesa, pelo app antigo num escritório lotado), que esta substituiu.
      if (!entered && !world.isOnline(user.id)) return;
      world.leave(user.id);
      typing.stop(user.id); // os apps apagam os pontinhos com o playerLeft
      leaveRoom(user.id);
      hub.broadcast({ type: "playerLeft", playerId: user.id });
    });
  }

  const sweep = setInterval(() => {
    stats.tick();
    for (const bridge of bridges) {
      if (!accounts.tokens.isValid(bridge.tokenId)) {
        hub.closeBridgesForToken(bridge.tokenId);
        bridge.ws.close(CLOSE_CODES.unauthorized, "token revoked");
      }
    }
    for (const client of clients.values()) {
      // Só confere: renovar aqui manteria viva para sempre a sessão de uma aba esquecida aberta.
      if (!accounts.sessions.lookup(client.sessionId, { renew: false })) {
        if (!accounts.users.isActive(client.link.userId)) {
          privateLog.forget(client.link.userId);
          broadcastScheduleList(schedule.affectedByGuest(client.link.userId, ctx.now()));
        }
        voice.drop(client.link.userId);
        screens.drop(client.link.userId);
        client.ws.close(CLOSE_CODES.unauthorized, "session ended");
      }
    }
    // Conta desativada por outro processo (CLI): a mesa fica livre na tela também (spec 6.5).
    for (const desk of world.desks()) {
      if (desk.ownerId === null || accounts.users.isActive(desk.ownerId)) continue;
      privateLog.forget(desk.ownerId);
      broadcastScheduleList(schedule.affectedByGuest(desk.ownerId, ctx.now()));
      for (const changed of world.setDesk({ id: desk.ownerId, name: desk.ownerName ?? "" }, null)) hub.broadcast({ type: "deskUpdated", desk: changed });
    }
  }, options.sweepMs ?? 30_000);
  sweep.unref();

  // Quem parou de digitar sem avisar (fechou o app, perdeu a rede): os pontinhos somem para quem os viu.
  const typingSweep = setInterval(() => {
    const now = ctx.now();
    for (const room of meetings.tick(now)) {
      sendMeeting(room);
      // Condução passou para outra pessoa: o quadro reservado continua; só atualiza canClear.
      syncBoardRoom(room);
    }
    for (const { room, userId } of meetings.expireKnocks(now)) {
      sendMeeting(room);
      clients.get(userId)?.link.send({ type: "knockResult", room, result: "noAnswer" });
    }
    for (const { room, events } of boards.expire(now)) {
      for (const event of events) sendToBoard(room, event);
    }
    boards.flushDue(now);
    flushScheduleDue();
    for (const playerId of typing.expired()) {
      const room = typingRoom.get(playerId) ?? null;
      typingRoom.delete(playerId);
      const msg: ServerToClient = { type: "playerTyping", playerId, active: false };
      if (room !== null) sendToRoom(room, msg, playerId);
      else hub.broadcast(msg);
    }
  }, options.typingSweepMs ?? 1000);
  typingSweep.unref();

  const screenTick = setInterval(() => screens.tick(), options.screenTickMs ?? 1000);
  screenTick.unref();

  const heartbeat = setInterval(() => {
    for (const ws of [...bridgeServer.clients, ...clientServer.clients, ...voiceServer.clients, ...screenServer.clients]) {
      if (ws.readyState !== ws.OPEN) continue;
      if (alive.get(ws) === false) {
        ws.terminate(); // 1006: o navegador sai do mapa; a ponte fica "reconectando" e some depois do prazo
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, options.heartbeatMs ?? HEARTBEAT_MS);
  heartbeat.unref();

  app.addHook("preClose", async () => {
    clearInterval(sweep);
    clearInterval(heartbeat);
    clearInterval(typingSweep);
    clearInterval(screenTick);
    boards.flush();
    for (const ws of [...bridgeServer.clients, ...clientServer.clients, ...voiceServer.clients, ...screenServer.clients]) ws.terminate();
    bridgeServer.close();
    clientServer.close();
    voiceServer.close();
    screenServer.close();
  });

  return {
    removeUser(userId: number, code: number): void {
      if (code === CLOSE_CODES.banned) privateLog.forget(userId);
      const client = clients.get(userId);
      if (client) {
        // Sai do mapa agora, sem esperar o fechamento: o `close` da aba vê que ela já não é a da pessoa e não repete.
        clients.delete(userId);
        decor.release(userId);
        voice.drop(userId);
        screens.drop(userId);
        if (world.isOnline(userId)) {
          world.leave(userId);
          typing.stop(userId);
          leaveRoom(userId);
          hub.broadcast({ type: "playerLeft", playerId: userId });
        }
        client.ws.close(code, code === CLOSE_CODES.banned ? "banned" : "kicked");
        setTimeout(() => client.ws.terminate(), REMOVE_TERMINATE_MS).unref();
      }
      if (code === CLOSE_CODES.banned) {
        const now = ctx.now();
        const cancelled = schedule.purgeDisabledHosts(now);
        for (const meeting of cancelled) sendScheduleAlert("cancelled", meeting, meeting.host.id);
        if (cancelled.length > 0) broadcastScheduleList();
        else {
          const affected = schedule.affectedByGuest(userId, now);
          if (affected.length > 0) broadcastScheduleList(affected);
        }
      }
      for (const bridge of [...bridges]) {
        if (bridge.userId !== userId) continue;
        hub.endBridgesForToken(bridge.tokenId);
        bridge.ws.close(CLOSE_CODES.unauthorized, "token revoked");
      }
      const deskId = world.deskIdOf(userId);
      if (deskId === null) return;
      const owner = world.desks().find((desk) => desk.id === deskId);
      for (const desk of world.setDesk({ id: userId, name: owner?.ownerName ?? "" }, null)) hub.broadcast({ type: "deskUpdated", desk });
      settleChoosers();
    },
    setRole(userId: number, role: PlayerRole | null): void {
      world.setRole(userId, role);
      // Vai a todos mesmo se a pessoa ainda escolhe a mesa: é por aqui que o app dela sabe que virou (ou deixou de ser) admin.
      hub.broadcast({ type: "playerRole", playerId: userId, role });
      // Dono/admin recebe ou perde o `id` opcional nos BusySlots (#124).
      sendScheduleList(userId, false);
      // Só o dono e os admins decoram (#127): quem deixou de ser um sai do modo.
      if (role === null && decor.release(userId)) clients.get(userId)?.link.send({ type: "decorTurn", by: null });
      // Quem virou ou deixou de ser admin pode ganhar ou perder permissão de limpar o quadro (#119).
      const openRoom = boardRoomByUser.get(userId);
      if (openRoom !== undefined) sendBoardSnapshot(userId, openRoom);
    },
  };
}

/** O app pediu para escolher a mesa ao entrar (#68): `/ws/client?pickDesk=1`. */
function pickDeskRequested(url: string | undefined): boolean {
  try {
    return new URL(url ?? "/", "http://localhost").searchParams.get(PICK_DESK_PARAM) === "1";
  } catch {
    return false;
  }
}
