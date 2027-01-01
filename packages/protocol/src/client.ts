import { z } from "zod";
import { aiField } from "./ai.js";
import { AgentState } from "./bridge.js";
import { LIMITS, LOCAL_INPUT_MAX } from "./constants.js";
import { frameBoundsError, frameShape } from "./frame.js";
import { DESK_ID_PATTERN } from "./map.js";
import { TerminalMouse } from "./mouse.js";
import { Knock, KnockAnswer, Knocked, KnockResult, MeetingClose, MeetingDecline, MeetingEnd, MeetingInfo, MeetingInvite, MeetingInvited, MeetingInviteResult, MeetingStart, MeetingUpdated } from "./meeting.js";
import { BoardClear, BoardClose, BoardClosed, BoardCursorAt, BoardCursorMove, BoardErase, BoardNoteAdd, BoardNoteDrop, BoardNoteGone, BoardNoteHold, BoardNoteRemove, BoardNoteSet, BoardNoteUpdated, BoardOpen, BoardResult, BoardSnapshot, BoardStrokeGone, BoardStrokePart, BoardStrokeSend } from "./board.js";
import { DecorClose, DecorOpen, DecorRefused, DecorSave, DecorState, DecorTurn, DecorUpdated } from "./decor.js";
import { MusicChanged, MusicSkip, MusicState } from "./music.js";
import { GetStats, OfficeStatsSent } from "./stats.js";
import { ScheduleAlert, ScheduleCancel, ScheduleCreate, ScheduleDecline, ScheduleList, ScheduleOpen, ScheduleResult } from "./schedule.js";
import { PullRequest } from "./pull-request.js";
import { ScreenAccepted, ScreenEnded, ScreenPreview, ScreenRefused, ScreenStart, ScreenState, ScreenStop, ScreenTune, ScreenWatch } from "./screen.js";
import { PlayerVoice, SetVoice, VoiceState } from "./voice.js";

export const AgentInfo = z.object({
  id: z.uuid(),
  ownerId: z.number().int().min(1),
  ownerName: z.string(),
  label: z.string().min(1).max(LIMITS.maxLabelLength),
  status: AgentState,
  connected: z.boolean(),
  ownerAway: z.boolean(),
  /** Qual IA roda neste agente (#9); ausente numa ponte ou num servidor antigos: Claude. */
  ai: aiField,
  /** A ponte sabe deixar um colega digitar (#73); ausente numa ponte antiga (o app esconde "Deixar digitar…"). */
  canShare: z.boolean().optional(),
  /** Quem o dono deixou digitar neste agente agora (#73); null ou ausente = ninguém. */
  sharedWith: z.number().int().min(1).nullable().optional(),
  /** Quem assiste este agente agora (#73), em ordem de id; só para uma ponte com `canShare` (o dono escolhe daqui quem libera). */
  watchers: z.array(z.number().int().min(1)).max(1000).optional(),
  /** O PR aberto do agente (#120), só quando o dono deixou os colegas verem. */
  pr: PullRequest.nullable().optional().catch(undefined),
});
export type AgentInfo = z.infer<typeof AgentInfo>;

/** `isOwner`: admin da configuração do escritório, intocável pelos outros admins (#71). Servidor antigo não manda: false. */
export const Me = z.object({ id: z.number().int().min(1), name: z.string(), isAdmin: z.boolean(), isOwner: z.boolean().default(false) });
export type Me = z.infer<typeof Me>;

/**
 * Mesa do mapa e quem é o dono (null = livre). Fechada: ninguém assiste os agentes dela (spec 9, regra 3).
 * `style` é o estilo da mesa do dono (#63) e `robotStyle` o estilo dos robôs dele (#75), ausentes para quem nunca escolheu;
 * o cliente confere com `parseDeskStyle` e `parseRobotStyle`. São `unknown` de propósito: um estilo que este app não entende
 * não derruba o `welcome`.
 */
export const DeskInfo = z.object({
  id: z.string().regex(DESK_ID_PATTERN),
  ownerId: z.number().int().min(1).nullable(),
  ownerName: z.string().nullable(),
  closed: z.boolean(),
  style: z.unknown().optional(),
  robotStyle: z.unknown().optional(),
});
export type DeskInfo = z.infer<typeof DeskInfo>;

/** Quem está conectado, com a mesa (null = sem mesa livre). */
export const WelcomeMe = Me.extend({ deskId: z.string().regex(DESK_ID_PATTERN).nullable() });
export type WelcomeMe = z.infer<typeof WelcomeMe>;

export const Direction = z.enum(["up", "down", "left", "right"]);
export type Direction = z.infer<typeof Direction>;

/** Status da pessoa no escritório (#60): quem não mandou nada é "available". */
export const PlayerStatus = z.enum(["available", "busy", "away"]);
export type PlayerStatus = z.infer<typeof PlayerStatus>;

/** O foco mais longo com hora para acabar (#177). */
export const FOCUS_MAX_MS = 24 * 60 * 60_000;

/**
 * Em foco (#177): um Ocupado em que a pessoa continua usando o app. Vai sempre junto de `busy`, e quem não conhece o campo lê só
 * o Ocupado. `until` é pelo relógio do servidor; null = sem hora para acabar.
 */
export const Focus = z.object({ until: z.number().int().nullable() });
export type Focus = z.infer<typeof Focus>;

/** Reações rápidas no mapa (#59), na ordem das teclas 1 a 5. */
export const REACTIONS = ["thumbs", "heart", "laugh", "party", "coffee"] as const;
export const Reaction = z.enum(REACTIONS);
export type Reaction = z.infer<typeof Reaction>;

/** Posição em pixels do mapa (centro do avatar). O servidor limita aos limites do mapa. */
const position = { x: z.number(), y: z.number(), dir: Direction, moving: z.boolean() };

/**
 * `appearance` é a aparência como o servidor a guardou (null para quem nunca escolheu); o cliente confere com
 * `parseAppearance`. É `unknown` de propósito: uma aparência que este catálogo não entende não derruba o `welcome`.
 */
/** O papel de alguém no escritório (#71): o dono (admin da configuração) ou um admin promovido pelo app. */
export const PlayerRole = z.enum(["owner", "admin"]);
export type PlayerRole = z.infer<typeof PlayerRole>;

export const PlayerInfo = z.object({
  id: z.number().int().min(1),
  name: z.string(),
  ...position,
  appearance: z.unknown().optional(),
  status: PlayerStatus.optional(),
  /** Em foco (#177); ausente = não. */
  focus: Focus.optional(),
  /** Dono ou admin do escritório (#71); ausente = pessoa comum. */
  role: PlayerRole.optional(),
  /** O recado junto do status (#77); ausente = sem recado. Texto de fora: mostrado só como texto. */
  statusNote: z.string().max(400).optional(),
  /** O headset e o microfone dela (#89); ausente = sem voz (um app antigo). */
  voice: VoiceState.optional(),
  /** Está compartilhando a tela (#118); ausente = não. */
  sharing: z.boolean().optional(),
});
export type PlayerInfo = z.infer<typeof PlayerInfo>;

export const Move = z.object({ type: z.literal("move"), ...position });
export type Move = z.infer<typeof Move>;

/** Caracteres que o chat recusa: controle (C0, DEL, C1), quebra de linha Unicode e controles bidi. */
export const CHAT_FORBIDDEN = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const LONE_SURROGATE = /\p{Cs}/u;
/** Algum caractere que aparece na tela: mensagem só de espaços ou de invisíveis (U+200B, U+3164, U+2800…) não vale. */
export const CHAT_VISIBLE = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\u2800]/u;

/** Texto do chat: 1 a 1000 caracteres, sem espaços nas pontas nem caracteres de controle (é mostrado como texto puro). */
export const ChatText = z
  .string()
  .min(1)
  .max(LIMITS.maxChatLength)
  .refine((text) => text === text.trim(), "sem espaços nas pontas")
  .refine((text) => !CHAT_FORBIDDEN.test(text) && !LONE_SURROGATE.test(text), "sem caracteres de controle")
  .refine((text) => CHAT_VISIBLE.test(text), "precisa de algum caractere visível");

/**
 * `room` (#78): a mensagem é para a sala em que a pessoa está. O servidor confere pela posição dele: se ela não está
 * nessa sala, descarta (nunca manda ao geral). Sem `room`, vai ao chat geral, de onde quer que a pessoa esteja. Só vale
 * num servidor que anunciou `FEATURE_ROOMS`.
 */
export const ChatSend = z.object({ type: z.literal("chat"), text: ChatText, room: z.string().max(40).optional() });

/** Até quantos caracteres (code points) cabe o recado do status (#77). */
export const STATUS_NOTE_MAX = 60;

/** Recado junto do status (#77): uma linha curta, com as mesmas regras do chat (texto puro, sem controle nem invisível só). */
export const StatusNote = z
  .string()
  .min(1)
  .refine((text) => Array.from(text).length <= STATUS_NOTE_MAX, "até 60 caracteres")
  .refine((text) => text === text.trim(), "sem espaços nas pontas")
  .refine((text) => !CHAT_FORBIDDEN.test(text) && !LONE_SURROGATE.test(text), "sem caracteres de controle")
  .refine((text) => CHAT_VISIBLE.test(text), "precisa de algum caractere visível");

/** O que a pessoa digitou, pronto para mandar: sem os espaços das pontas; vazio vira null (apagar o recado). */
export function normalizeStatusNote(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === "" ? null : trimmed;
}

/** Escreve ou apaga (null) o recado (#77). Só vai a um servidor que anunciou `FEATURE_STATUS_NOTE`. */
export const SetStatusNote = z.object({ type: z.literal("setStatusNote"), note: StatusNote.nullable() });

/** O servidor anuncia no `welcome` que entende o `typing` (#57): um servidor antigo derruba quem manda mensagem desconhecida. */
export const FEATURE_TYPING = "typing";

/** O servidor anuncia no `welcome` que entende o status da pessoa (#60): um servidor antigo derruba quem manda `setStatus`. */
export const FEATURE_STATUS = "status";

/** O servidor anuncia no `welcome` que entende reações rápidas (#59): um servidor antigo derruba quem manda `react`. */
export const FEATURE_REACTIONS = "reactions";

/** O servidor anuncia no `welcome` que entende o `claimDesk` (#63): um servidor antigo derruba quem manda mensagem desconhecida. */
export const FEATURE_CLAIM_DESK = "claimDesk";
/** O servidor tem a administração pelo app (#71): `/api/admin/*` e o `playerRole`. */
export const FEATURE_ADMIN = "admin";
/** O servidor entende o recado no status (#77): um servidor antigo derruba quem manda `setStatusNote`. */
export const FEATURE_STATUS_NOTE = "statusNote";
/** O servidor entende mensagens privadas (#76): `privateChat` e o histórico de cada par no `welcome`. */
export const FEATURE_PRIVATE_CHAT = "privateChat";
/** Quantas privadas o servidor guarda por par de pessoas (só na memória). */
export const PRIVATE_HISTORY = 50;
/** O servidor entende salas com chat próprio (#78): `room` no chat e `roomHistory` ao entrar. */
export const FEATURE_ROOMS = "rooms";
/** O servidor leva ao agente o que o colega liberado digita (#73): `agentInput` e `AgentInfo.sharedWith`. */
export const FEATURE_SHARE = "share";
/** O servidor leva ao agente o mouse do colega liberado (#170): um servidor antigo derruba quem manda `agentMouse`. */
export const FEATURE_AGENT_MOUSE = "agentMouse";
/** O servidor entende o agente mudar de nome (#83): um servidor antigo derruba a ponte que manda `renamed`. */
export const FEATURE_AGENT_RENAME = "agentRename";
/** O servidor entende o cutucar (#107): um servidor antigo derruba quem manda `nudge`. */
export const FEATURE_NUDGE = "nudge";
/** O servidor entende o PR do agente (#120): um servidor antigo derruba quem manda `setAgentPr`. */
export const FEATURE_AGENT_PR = "agentPr";
/** O servidor garante a bolha da mesa (#109): a voz contida e a mesa fechada sem entrada. Sem isto, o app não as aplica. */
export const FEATURE_DESK_BUBBLE = "deskBubble";
/** De quanto em quanto tempo a mesma pessoa pode cutucar a mesma pessoa (#107). */
export const NUDGE_GAP_MS = 30_000;
/** Quantas mensagens o servidor guarda por sala (só na memória, e só enquanto há alguém nela). */
export const ROOM_HISTORY = 100;

/**
 * Mensagem só para uma pessoa que está no escritório (#76). Só vai a um servidor que anunciou `FEATURE_PRIVATE_CHAT`.
 * Quem manda é a conexão, nunca o corpo; para si mesmo ou para quem não está no mapa volta `privateFailed`.
 */
export const PrivateSend = z.object({ type: z.literal("privateChat"), toId: z.number().int().min(1), text: ChatText });

/** Chama alguém que pode estar fora do app (#107). Só vai a um servidor que anunciou `FEATURE_NUDGE`. */
export const Nudge = z.object({ type: z.literal("nudge"), toId: z.number().int().min(1) });

/** O dono mostra aos colegas o PR de um agente seu, ou tira (null) (#120). Só vai a um servidor que anunciou `FEATURE_AGENT_PR`. */
export const SetAgentPr = z.object({ type: z.literal("setAgentPr"), agentId: z.uuid(), pr: PullRequest.nullable() });

/** A pessoa começou (ou continua) a digitar no chat, ou parou. Só vai a um servidor que anunciou `FEATURE_TYPING`. */
export const Typing = z.object({ type: z.literal("typing"), active: z.boolean(), room: z.string().max(40).optional() });

/** A pessoa trocou o próprio status (ou ficou ausente sozinha). Só vai a um servidor que anunciou `FEATURE_STATUS`. */
export const SetStatus = z.object({
  type: z.literal("setStatus"),
  status: PlayerStatus,
  /** Em foco (#177), só com `busy`: quanto falta, e não a hora, porque os relógios dos computadores não batem. */
  focus: z.object({ leftMs: z.number().int().min(1).max(FOCUS_MAX_MS).nullable() }).optional(),
});

/** A pessoa mandou uma reação rápida (#59). Só vai a um servidor que anunciou `FEATURE_REACTIONS`. */
export const React = z.object({ type: z.literal("react"), reaction: Reaction });

export const ChatEntry = z.object({
  id: z.number().int().min(1),
  fromId: z.number().int().min(1),
  name: z.string(),
  text: z.string(),
  at: z.number(),
  /** Dita dentro desta sala (#78): só quem estava nela recebe. Ausente = chat geral. */
  room: z.string().max(40).optional(),
});
export type ChatEntry = z.infer<typeof ChatEntry>;

export const ChatPosted = ChatEntry.extend({ type: z.literal("chat") });

/** Uma privada guardada (#76): como a do chat, mais o destinatário. */
export const PrivateEntry = ChatEntry.extend({ toId: z.number().int().min(1) });
export type PrivateEntry = z.infer<typeof PrivateEntry>;
/** Privada entregue: vai só às duas pontas (a quem mandou, como confirmação). Um cliente antigo ignora. */
export const PrivatePosted = PrivateEntry.extend({ type: z.literal("privateChat") });
/** Você entrou numa sala (#78): a conversa dela até agora (vazia se a sala estava vazia). Um cliente antigo ignora. */
export const RoomHistory = z.object({ type: z.literal("roomHistory"), room: z.string().max(40), chat: z.array(ChatEntry) });

/** O servidor viu você sair da sala (#78): a conversa dela some do app. Um cliente antigo ignora. */
export const RoomLeft = z.object({ type: z.literal("roomLeft"), room: z.string().max(40) });

/** A privada não foi entregue: o destinatário não está no escritório (ou é você). */
export const PrivateFailed = z.object({ type: z.literal("privateFailed"), toId: z.number().int().min(1), reason: z.enum(["offline"]) });

/** Cliente → servidor. Não existe mensagem que leve entrada a um agente. */
export const Watch = z.object({ type: z.literal("watch"), agentId: z.uuid() });
export const Unwatch = z.object({ type: z.literal("unwatch") });
/** Abre ou fecha a própria mesa (vale para a pessoa, não para a mesa: segue com ela se a mesa mudar). */
export const SetDeskClosed = z.object({ type: z.literal("setDeskClosed"), closed: z.boolean() });
/** A pessoa fica com uma mesa livre do mapa no lugar da sua (#63). Só vai a um servidor que anunciou `FEATURE_CLAIM_DESK`. */
export const ClaimDesk = z.object({ type: z.literal("claimDesk"), deskId: z.string().regex(DESK_ID_PATTERN) });
/**
 * O colega que o dono liberou digita no agente que está assistindo (#73). Só vai a um servidor que anunciou
 * `FEATURE_SHARE`. O servidor e a ponte do dono conferem a permissão; o excesso (mais de 4096 bytes, mais de 16 KB/s) se perde.
 */
export const AgentInput = z.object({ type: z.literal("agentInput"), agentId: z.uuid(), data: z.string().min(1).max(LOCAL_INPUT_MAX) });
export type AgentInput = z.infer<typeof AgentInput>;
/** O colega liberado rola ou clica no agente que está assistindo (#170). Só vai a um servidor que anunciou `FEATURE_AGENT_MOUSE`. */
export const AgentMouse = z.object({ type: z.literal("agentMouse"), agentId: z.uuid(), mouse: TerminalMouse });
export type AgentMouse = z.infer<typeof AgentMouse>;

export const ClientToServer = z.discriminatedUnion("type", [Watch, Unwatch, Move, ChatSend, SetDeskClosed, Typing, SetStatus, React, ClaimDesk, SetStatusNote, PrivateSend, AgentInput, AgentMouse, SetVoice, Nudge, SetAgentPr, MeetingStart, MeetingInvite, MeetingDecline, MeetingClose, MeetingEnd, Knock, KnockAnswer, ScheduleOpen, ScheduleCreate, ScheduleCancel, ScheduleDecline, BoardOpen, BoardClose, BoardNoteAdd, BoardNoteHold, BoardNoteDrop, BoardNoteSet, BoardNoteRemove, BoardStrokeSend, BoardErase, BoardClear, BoardCursorMove, ScreenStart, ScreenStop, ScreenWatch, ScreenPreview, DecorOpen, DecorClose, DecorSave, MusicSkip, GetStats]);
export type ClientToServer = z.infer<typeof ClientToServer>;

export const Welcome = z.object({
  type: z.literal("welcome"),
  protocol: z.number().int(),
  me: WelcomeMe,
  players: z.array(PlayerInfo),
  agents: z.array(AgentInfo),
  desks: z.array(DeskInfo),
  chat: z.array(ChatEntry),
  /** As privadas guardadas em que a pessoa está, de qualquer par, em ordem de chegada (#76). Um servidor antigo não manda. */
  privateChats: z.array(PrivateEntry).optional(),
  /** As reuniões em andamento (#122). Um servidor antigo não manda. */
  meetings: z.array(MeetingInfo).optional(),
  /** O que este servidor entende além do básico (`FEATURE_TYPING`, `FEATURE_STATUS`, `FEATURE_REACTIONS`, `FEATURE_CLAIM_DESK`, `FEATURE_ADMIN`, `FEATURE_STATUS_NOTE`, `FEATURE_PRIVATE_CHAT`). Um servidor antigo não manda. */
  features: z.array(z.string()).optional(),
  /**
   * A pessoa ainda escolhe a mesa (#68): ela vê o escritório mas não está nele (não está em `players`, os outros não a
   * veem). Só vem para quem abriu com `PICK_DESK_PARAM`; o `welcome` seguinte, depois da `claimDesk`, vem sem ele.
   */
  choosing: z.boolean().optional(),
  /** A marca do mapa que o servidor serve (`mapMark`, #126): se não é a da página, a planta mudou. Um servidor antigo não manda. */
  map: z.string().max(16).optional(),
  /** A decoração em uso (#127). Um servidor antigo não manda. */
  decor: DecorState.optional(),
  /** A música do lounge agora (#125). Um servidor antigo não manda. */
  music: MusicState.optional(),
});
export const AgentAdded = z.object({ type: z.literal("agentAdded"), agent: AgentInfo });
export const AgentUpdated = z.object({ type: z.literal("agentUpdated"), agent: AgentInfo });
export const AgentRemoved = z.object({ type: z.literal("agentRemoved"), agentId: z.uuid() });
export const ClientFrame = z.object({ type: z.literal("frame"), agentId: z.uuid(), ...frameShape }).superRefine((frame, ctx) => {
  const error = frameBoundsError(frame);
  if (error) ctx.addIssue({ code: "custom", message: error });
});
export const WatchEnded = z.object({ type: z.literal("watchEnded"), agentId: z.uuid(), reason: z.enum(["left-zone", "desk-closed", "agent-gone"]) });

/** Servidor → cliente. */
export const DeskUpdated = z.object({ type: z.literal("deskUpdated"), desk: DeskInfo });
export const PlayerJoined = z.object({ type: z.literal("playerJoined"), player: PlayerInfo });
export const PlayerLeft = z.object({ type: z.literal("playerLeft"), playerId: z.number().int().min(1) });
export const PlayerMoved = z.object({ type: z.literal("playerMoved"), playerId: z.number().int().min(1), ...position });

/** A aparência de um jogador mudou. Um cliente antigo ignora. */
export const PlayerAppearance = z.object({ type: z.literal("playerAppearance"), playerId: z.number().int().min(1), appearance: z.unknown() });

/** Um jogador trocou de nome (a conta é a mesma): jogador, mesa e agentes dele passam a mostrar o nome novo. Um cliente antigo ignora. */
export const PlayerRenamed = z.object({ type: z.literal("playerRenamed"), playerId: z.number().int().min(1), name: z.string() });

/** Um jogador começou ou parou de digitar no chat (#57). Um cliente antigo ignora. */
export const PlayerTyping = z.object({ type: z.literal("playerTyping"), playerId: z.number().int().min(1), active: z.boolean() });

/** O status de um jogador mudou (#60). Um cliente antigo ignora. */
export const PlayerStatusChanged = z.object({ type: z.literal("playerStatus"), playerId: z.number().int().min(1), status: PlayerStatus, focus: Focus.optional() });

/** Um jogador começou ou parou de compartilhar a tela (#118): todos sabem, mas só quem está no lugar pode ver. Um cliente antigo ignora. */
export const PlayerSharing = z.object({ type: z.literal("playerSharing"), playerId: z.number().int().min(1), active: z.boolean() });

/** Um jogador mandou uma reação rápida (#59). Um cliente antigo ignora. */
export const PlayerReacted = z.object({ type: z.literal("playerReacted"), playerId: z.number().int().min(1), reaction: Reaction });

/** O `claimDesk` foi recusado: outra pessoa tem a mesa, ou ela não existe no mapa; a mesa de quem pediu não muda (#63). Um cliente antigo ignora. */
export const DeskClaimFailed = z.object({ type: z.literal("deskClaimFailed"), deskId: z.string().regex(DESK_ID_PATTERN), reason: z.enum(["taken", "unknown"]) });

/** O recado de um jogador mudou (#77), também para quem escreveu. Um cliente antigo ignora. */
export const PlayerStatusNoteChanged = z.object({ type: z.literal("playerStatusNote"), playerId: z.number().int().min(1), note: z.string().max(400).nullable() });

/** Alguém cutucou você (#107). Um cliente antigo ignora. */
export const Nudged = z.object({ type: z.literal("nudged"), fromId: z.number().int().min(1), name: z.string() });

/** O que houve com o seu `nudge` (#107): ninguém Ocupado é cutucado, e há um intervalo (`NUDGE_GAP_MS`) por pessoa. */
export const NudgeOutcome = z.enum(["sent", "tooSoon", "busy", "offline"]);
export type NudgeOutcome = z.infer<typeof NudgeOutcome>;
export const NudgeResult = z.object({ type: z.literal("nudgeResult"), toId: z.number().int().min(1), result: NudgeOutcome });

/** O papel de um jogador mudou (#71): promovido, rebaixado (null). Um cliente antigo ignora. */
export const PlayerRoleChanged = z.object({ type: z.literal("playerRole"), playerId: z.number().int().min(1), role: PlayerRole.nullable() });

export const ServerToClient = z.discriminatedUnion("type", [Welcome, AgentAdded, AgentUpdated, AgentRemoved, ClientFrame, WatchEnded, DeskUpdated, PlayerJoined, PlayerLeft, PlayerMoved, PlayerVoice, PlayerSharing, PlayerAppearance, PlayerRenamed, ChatPosted, PlayerTyping, PlayerStatusChanged, PlayerReacted, DeskClaimFailed, PlayerRoleChanged, PlayerStatusNoteChanged, PrivatePosted, PrivateFailed, RoomHistory, RoomLeft, Nudged, NudgeResult, MeetingUpdated, MeetingInvited, MeetingInviteResult, Knocked, KnockResult, ScheduleList, ScheduleResult, ScheduleAlert, BoardSnapshot, BoardNoteUpdated, BoardNoteGone, BoardStrokePart, BoardStrokeGone, BoardResult, BoardClosed, BoardCursorAt, ScreenState, ScreenAccepted, ScreenRefused, ScreenTune, ScreenEnded, DecorTurn, DecorUpdated, DecorRefused, MusicChanged, OfficeStatsSent]);
export type ServerToClient = z.infer<typeof ServerToClient>;
