import { FEATURE_ADMIN, FEATURE_AGENT_PR, FEATURE_BOARD, FEATURE_CLAIM_DESK, FEATURE_DESK_BUBBLE, FEATURE_STATUS, FEATURE_STATUS_NOTE, FEATURE_PRIVATE_CHAT,
  FEATURE_AGENT_MOUSE, FEATURE_AGENT_RENAME, FEATURE_SHARE, FEATURE_MEETING, FEATURE_MUSIC, FEATURE_ROOMS, FEATURE_SCHEDULE, FEATURE_SCREEN, FEATURE_TYPING, FEATURE_VOICE, canShareAt, inMusic, mapMark, parseOfficeMap, screenPlaceAt, type BannedUser, type Focus, type Me, type OfficeMap, type OfficeStatsSent, type PlayerStatus, type Point, type Reaction, type TerminalMouse } from "@workforces/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ApiError, api, errorText } from "../api";
import { createMusic, type Music } from "../audio/music";
import { uiSound } from "../audio/ui-sound";
import { BoardModal, noticeText as boardNoticeText } from "../board/board-modal";
import { BoardState } from "../board/board-state";
import { bridge } from "../bridge";
import { cornerRight, focusBarBesideChat, focusBarCenter, screenPanelSpot, topWidth, voiceBarCenter, voiceBarRaised, zoomNoteBesideChat } from "../game/camera";
import { ZoomNote } from "../game/zoom-note";
import { savedZoom, saveZoom } from "../game/zoom-pref";
import { freeDeskClicked, ownDeskClicked } from "../game/desk-click";
import { Aviso } from "../office/aviso";
import { ClaimDeskModal } from "../office/claim-desk-modal";
import { GameView } from "../game/game-view";
import { meetingTvs } from "../game/meeting-tv";
import { MoveSender } from "../game/move-sender";
import { RemoteInput } from "../office/remote-input";
import { RemoteMouse } from "../office/remote-mouse";
import type { OfficeScene, OfficeSceneDeps, WalkRequest } from "../game/office-scene";
import { ReactionGate, canSendReactions, dispatchReaction } from "../game/reaction-keys";
import { isTypingTarget, useTyping } from "../game/typing";
import { OfficeConnection } from "../office/connection";
import { IpcSocket } from "../office/ipc-socket";
import { BusyMissed, missedText } from "../office/busy-missed";
import { BusyOverlay } from "../office/busy-overlay";
import { FocusBar } from "../office/focus-bar";
import { FocusDesk, deskNote, focusOver, focusUntil, unreachableText } from "../office/focus";
import { ChatBox } from "../office/chat-box";
import { shouldAlert } from "../office/mention-alert";
import type { ChatTabId } from "../office/chat-tabs";
import { MusicCard } from "../office/music-card";
import { StatsCard } from "../office/stats-card";
import { AgentContextMenu, type AgentMenuTarget } from "../office/agent-context-menu";
import { AgentMenu } from "../office/agent-menu";
import { ComputersModal } from "../office/computers-modal";
import { CornerStack } from "../office/corner-stack";
import { DiscordAsk } from "../office/discord-ask";
import { CustomizeModal } from "../customize/customize-modal";
import { DeskPanel } from "../office/desk-panel";
import { MapWatch } from "../office/map-watch";
import { menuAfterKey, menuAfterStackClick, toggleMenu, type OpenMenu } from "../office/menu-state";
import { OfficeState, useOfficeVersion } from "../office/office-state";
import { StatusSender, StatusSignal, NoteKeeper, statusToResend, type ChosenStatus } from "../office/status-signal";
import { StatusNoteField } from "../office/status-note-field";
import { TypingSignal } from "../office/typing-signal";
import { OfficeCard } from "../office/office-card";
import { OfficeMenu } from "../office/office-menu";
import { OfficeStatus } from "../office/office-status";
import { OwnPanel } from "../office/own-panel";
import { PrOrder, prsToSend } from "../office/pr";
import { QuotaTip } from "../office/quota-text";
import { createVoice, gainBetween, voiceMark, type Voice } from "../voice";
import { usePushToTalk } from "../voice/push-to-talk";
import { KnockBar, KnockRequests, MeetingBar, MeetingCard, MeetingInvite, ScheduleAlerts } from "../office/meeting-bar";
import { ScheduleModal } from "../office/schedule-modal";
import { minutesUntil } from "../office/schedule-time";
import { VoiceBar } from "../office/voice-bar";
import { createScreen, useScreenVersion } from "../screen";
import { ScreenButton } from "../screen/screen-button";
import { OwnShareNotice, ScreenFull, ScreenPanel } from "../screen/screen-panel";
import { placeKey, shareButtonState } from "../screen/share-button";
import { ShareDialog } from "../screen/share-dialog";
import { PeopleVoicePanel } from "../office/people-voice-panel";
import { PauseMenu } from "../office/pause-menu";
import { canOpenPause, pauseAfterKey, type PauseView } from "../office/pause-state";
import { adminButtons, type AdminButton } from "../office/admin-actions";
import { ConfirmAdminModal } from "../office/confirm-admin-modal";
import { DeskContextMenu } from "../office/desk-context-menu";
import { mapMenuAt, type DeskTarget } from "../office/map-menu";
import { BannedModal } from "../office/banned-modal";
import type { PersonRow } from "../office/people-list";
import { canNudge, meetingNames, peopleRows } from "../office/people-list";
import { appearanceOf } from "../game/people";
import { sendProfileAppearance, sendProfileDeskStyle, sendProfileRobotStyle } from "../office/send-appearance";
import { sendProfileName } from "../office/send-name";
import { tabAction } from "../office/tab-key";
import { DecorMode, DecorTakenModal, DecorTitle, LeaveDecorModal } from "../decor/decor-mode";
import { DecorSession } from "../decor/session";
import { Toast, useToast } from "../office/toast";
import { watchTarget } from "../office/watch-target";
import type { TerminalHandle } from "../terminal/terminal-panel";
import { Logo } from "../theme/logo";
import { PostIt } from "../theme/postit";
import { navigate } from "../router";
import { localize, t } from "../i18n";

interface LoadedMap {
  map: OfficeMap;
  json: unknown;
}

/** A marca do mapa que já fez esta janela recarregar (#126). */
const MAP_TRIED_KEY = "wf-map-tried";

const MENTION_TOAST_MS = 8_000;
/** O texto de como o CI do PR acabou (#120). */
const CI_ENDED = { passed: "pr.ciPassed", failed: "pr.ciFailed", cancelled: "pr.ciCancelled" } as const;
/** O aviso de "sem caminho" ao escolher alguém na lista (#62) fica o mesmo tempo. */
const NO_PATH_TOAST_MS = 8_000;

export function OfficePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [office, setOffice] = useState<LoadedMap | null>(null);
  /** Por que o escritório não carregou (o 502 do processo principal diz o que fazer), ou null. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  /** O nome do perfil é de outra pessoa neste escritório: aqui a conta continua com o nome de antes (#49). */
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<"computers" | "customize" | "note" | "schedule" | "board" | "share" | "screen" | null>(null);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  const [boardNotice, setBoardNotice] = useState<{ text: string; nonce: number } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  /** Relógio local (em ms) para atualizar minutos faltando e horários na janela Reuniões (#124). */
  const [scheduleNow, setScheduleNow] = useState(() => Date.now());
  /** O menu do botão direito num agente seu (#83). */
  const [agentMenu, setAgentMenu] = useState<AgentMenuTarget | null>(null);
  /** O menu do botão direito na mesa de alguém (#164). */
  const [deskMenu, setDeskMenu] = useState<{ desk: DeskTarget; at: Point } | null>(null);
  const closeMapMenus = () => {
    setAgentMenu(null);
    setDeskMenu(null);
  };
  const [zoom, setZoom] = useState(savedZoom);
  /** Menu de pausa no Esc (#80): fechado, nos itens ou nas configurações. */
  const [pause, setPause] = useState<PauseView>(null);
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const paused = pause !== null;
  // Quem fica no escritório não troca de tela: abrir a pausa também procura versão nova (#167).
  useEffect(() => {
    if (paused) bridge.update.check();
  }, [paused]);
  /** Quantos computadores têm acesso à conta, relido ao abrir a pausa: com um só, Computadores não aparece (#82). */
  const [computerCount, setComputerCount] = useState(0);
  useEffect(() => {
    if (pause !== "main") return;
    let active = true;
    // Sem resposta, fica o último número: a lista é só um atalho.
    api.listTokens().then((tokens) => active && setComputerCount(tokens.length), () => {});
    return () => {
      active = false;
    };
  }, [pause]);
  /** Um modal aberto pelo teclado a partir do menu Escritório devolve o foco a ele ao fechar. */
  const returnToOffice = useRef(false);
  const focusOfficeMenu = () => {
    if (!returnToOffice.current) return;
    returnToOffice.current = false;
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.corner-stack [aria-label="${t("office.menu")}"]`)?.focus());
  };
  const closePause = useCallback(() => {
    if (pauseRef.current !== null) uiSound.play("close");
    setPause(null);
    focusOfficeMenu();
  }, []);
  /** A pausa some sem a pessoa fechar (notificação, fim da sessão): Computadores, que abre dela, vai junto, e o foco não volta ao menu. */
  const dropPause = useCallback(() => {
    setPause(null);
    setModal((current) => (current === "computers" ? null : current));
    returnToOffice.current = false;
  }, []);
  /** O painel "Meus agentes" (com digitação) e se o terminal dele tem o foco. */
  const [ownOpen, setOwnOpen] = useState(false);
  const ownOpenRef = useRef(ownOpen);
  ownOpenRef.current = ownOpen;
  /** O agente a abrir em "Meus agentes" (o clique na notificação dele, #72). */
  const [focusAgent, setFocusAgent] = useState<{ agentId: string; nonce: number } | null>(null);
  /** O agente aberto agora em "Meus agentes": um aviso dele já chega visto (#72). */
  const viewingRef = useRef<string | null>(null);
  /** Avisos dos agentes ligados (#72); atualizado na hora pelas Configurações da pausa (#80). */
  const [agentAlerts, setAgentAlerts] = useState(true);
  const agentAlertsRef = useRef(true);
  agentAlertsRef.current = agentAlerts;
  const [ownFocused, setOwnFocused] = useState(false);
  /** O terminal da mesa de outra pessoa em foco, digitando com a permissão do dono (#73). */
  const [deskFocused, setDeskFocused] = useState(false);
  /** Largura do palco, para a pilha do canto encostar no painel do terminal (o mesmo cálculo da câmera). */
  const [stageWidth, setStageWidth] = useState(0);
  const stageObserver = useRef<ResizeObserver | null>(null);
  /** Qual menu da pilha do canto está aberto (só um por vez). */
  const [menu, setMenu] = useState<OpenMenu>(null);
  const state = useMemo(() => new OfficeState(), []);
  useOfficeVersion(state);
  const mapWatch = useMemo(
    () =>
      new MapWatch({
        reload: () => location.reload(),
        tried: () => sessionStorage.getItem(MAP_TRIED_KEY),
        setTried: (mark) => (mark === null ? sessionStorage.removeItem(MAP_TRIED_KEY) : sessionStorage.setItem(MAP_TRIED_KEY, mark)),
      }),
    [],
  );
  const scene = useRef<OfficeScene | null>(null);
  const connection = useRef<OfficeConnection | null>(null);
  /** Decorar o escritório (#127): a vez, e o rascunho de quem está decorando. */
  const officeRef = useRef(office);
  officeRef.current = office;
  const showChatToastRef = useRef<(text: string) => void>(() => {});
  const [, redrawDecor] = useState(0);
  const decor = useMemo(
    () =>
      new DecorSession({
        state,
        map: () => officeRef.current?.map ?? null,
        send: (message) => connection.current?.decor(message) ?? false,
        onNotice: (key, params) => showChatToastRef.current(t(key, params)),
      }),
    [state],
  );
  useEffect(() => {
    const off = decor.subscribe(() => redrawDecor((n) => n + 1));
    return () => {
      off();
      decor.dispose();
    };
  }, [decor]);
  const decorating = decor.draft !== null;
  /** O que fazer depois de sair da decoração, com a pergunta na tela porque há mudanças por salvar. */
  const [leavingDecor, setLeavingDecor] = useState<{ after?: () => void } | null>(null);
  const leaveDecor = (after?: () => void) => {
    if (decor.draft?.changed) return setLeavingDecor({ after });
    decor.close();
    after?.();
  };
  const sceneNow = useCallback(() => scene.current, []);
  const boardState = useMemo(() => {
    const board = new BoardState({
      me: () => ({ id: state.me?.id ?? 0, name: state.me?.name ?? "" }),
      send: (message) => connection.current?.board(message) ?? false,
      onNotice: (item) => setBoardNotice((current) => ({ text: boardNoticeText(item), nonce: (current?.nonce ?? 0) + 1 })),
      onClosedByServer: () => {
        if (modalRef.current === "board") {
          uiSound.play("close");
          setModal(null);
        }
      },
    });
    return board;
  }, [state]);
  const reactionGate = useMemo(() => new ReactionGate(), []);
  const sendReaction = useCallback(
    (reaction: Reaction) => {
      if (!canSendReactions(state.features) || !reactionGate.allow(Date.now())) return;
      dispatchReaction(
        state.features,
        reaction,
        (value) => scene.current?.showOwnReaction(value),
        (value) => connection.current?.react(value) ?? false,
      );
    },
    [state, reactionGate],
  );
  const typingSignal = useRef<TypingSignal | null>(null);
  const statusSignal = useMemo(() => new StatusSignal(Date.now()), []);
  const [chosenStatus, setChosenStatus] = useState<ChosenStatus>("available");
  /** Em foco (#177): para os colegas é um Ocupado, mas o app continua inteiro e os agentes avisam. */
  const [focus, setFocus] = useState<Focus | null>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  /** Modo Ocupado (#106): uma camada cobre o escritório, e nada anda, toca nem avisa até a pessoa voltar. */
  const busy = chosenStatus === "busy" && focus === null;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  /** Ocupado ou em foco: nada do que vem dos colegas chama a atenção. */
  const unreachable = chosenStatus === "busy";
  const unreachableRef = useRef(unreachable);
  unreachableRef.current = unreachable;
  const missed = useMemo(() => new BusyMissed(), []);
  const focusDesk = useMemo(() => new FocusDesk((closed) => connection.current?.setDeskClosed(closed) ?? false), []);
  /** O fim do foco, para o relógio da conexão, que não vê o render de agora. */
  const endFocusRef = useRef<(timeUp: boolean) => void>(() => {});
  // O status vai ao servidor sem passar do limite dele: o que vier rápido demais espera e sai o último (#60).
  const statusFlush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusSender = useMemo(() => new StatusSender<{ status: PlayerStatus; focus: Focus | undefined }>(({ status, focus }) => connection.current?.setStatus(status, focus)), []);
  /** O seu status, na hora para você e pelo servidor para os outros. O foco (#177) só existe em Ocupado. */
  const tellStatus = useCallback(
    (status: PlayerStatus) => {
      const focus = (status === "busy" && focusRef.current) || undefined;
      state.setMyStatus(status, focus);
      if (!state.features.includes(FEATURE_STATUS)) return;
      const wait = statusSender.push({ status, focus }, Date.now());
      if (wait === null || statusFlush.current !== null) return;
      statusFlush.current = setTimeout(() => {
        statusFlush.current = null;
        statusSender.flush(Date.now());
      }, wait);
    },
    [state, statusSender],
  );
  // O aviso dos seus agentes (#72): vem do app (a ponte de cada agente), não do escritório.
  /** O dono viu o aviso: some aqui, no app e na ponte (não volta ao reabrir). */
  const markSeen = useCallback(
    (agentId: string) => {
      if (!state.attention.has(agentId)) return;
      state.setAttention(agentId, null);
      bridge?.agents?.seen(agentId);
    },
    [state],
  );
  const onViewing = useCallback(
    (agentId: string | null) => {
      viewingRef.current = agentId;
      if (agentId !== null) markSeen(agentId);
    },
    [markSeen],
  );
  // A preferência primeiro; ligada, os avisos que já estavam no app (ao abrir a página ou ao religar).
  // Fechar esquece o agente do último clique: o botão "Meus agentes" volta a abrir no primeiro.
  const closeOwn = useCallback(() => {
    if (ownOpenRef.current) uiSound.play("close");
    setOwnOpen(false);
    setFocusAgent(null);
  }, []);
  /** "Meus agentes" aberto neste agente: o clique na notificação do sistema (#72) ou no aviso do topo (#9). */
  const openAgent = (agentId: string) => {
    if (busyRef.current) return;
    setFocusAgent((current) => ({ agentId, nonce: (current?.nonce ?? 0) + 1 }));
    setOwnOpen(true);
    setMenu(null);
    dropPause();
  };
  const loadSounds = useCallback(() => {
    void bridge?.prefs?.sounds
      ?.get()
      .then((prefs) => uiSound.setPrefs(prefs))
      .catch(() => {});
  }, []);
  useEffect(() => {
    loadSounds();
  }, [loadSounds]);
  useEffect(() => state.onDoor(() => {
    if (!busyRef.current) uiSound.play("door");
  }), [state]);
  const applyAgentAlerts = useCallback(
    async (on: boolean) => {
      agentAlertsRef.current = on;
      setAgentAlerts(on);
      if (!on) {
        for (const id of [...state.attention.keys()]) state.setAttention(id, null);
        return;
      }
      const list = (await bridge?.agents?.list()) ?? [];
      if (!agentAlertsRef.current) return;
      for (const agent of list) {
        if (!agent.attention) continue;
        if (agent.agentId === viewingRef.current) bridge?.agents?.seen(agent.agentId);
        else state.setAttention(agent.agentId, agent.attention);
      }
    },
    [state],
  );
  /** Os colegas veem os PRs dos seus agentes (#120)? null: ainda lendo do app, e nada sai daqui. */
  const sharePrs = useRef<boolean | null>(null);
  const sendPrs = useCallback(() => {
    if (sharePrs.current === null || !state.me || !state.features.includes(FEATURE_AGENT_PR)) return;
    for (const { agentId, pr } of prsToSend(state.agents.values(), state.me.id, state.prs, sharePrs.current)) connection.current?.setAgentPr(agentId, pr);
  }, [state]);
  const applySharePrs = useCallback(
    (on: boolean) => {
      sharePrs.current = on;
      sendPrs();
    },
    [sendPrs],
  );
  const prOrder = useMemo(() => new PrOrder(), []);
  const loadPrs = useCallback(() => {
    const asked = prOrder.ask();
    void bridge?.agents
      ?.list()
      .then((list) => {
        const open = new Map(list.map((agent) => [agent.agentId, agent.pr]));
        for (const agentId of new Set([...state.prs.keys(), ...open.keys()])) if (!prOrder.isOld(agentId, asked)) state.setPr(agentId, open.get(agentId));
        sendPrs();
      })
      .catch(() => {});
  }, [state, sendPrs, prOrder]);
  useEffect(() => {
    void bridge?.prefs?.sharePrs
      ?.get()
      .then(applySharePrs)
      .catch(() => {});
    loadPrs();
  }, [applySharePrs, loadPrs]);
  const loadAgentAlerts = useCallback(() => {
    void bridge?.prefs?.agentAlerts
      .get()
      .then((on) => applyAgentAlerts(on))
      .catch(() => {});
  }, [applyAgentAlerts]);
  useEffect(() => {
    if (!bridge?.agents) return;
    loadAgentAlerts();
    return bridge.agents.onEvent((event) => {
      if (event.type === "attention") {
        if (event.kind === null) state.setAttention(event.agentId, null);
        else if (!agentAlertsRef.current) return;
        // Com a aba dele aberta, o dono já está vendo: nada de "!".
        else if (event.agentId === viewingRef.current) bridge?.agents?.seen(event.agentId);
        else {
          const had = state.attention.get(event.agentId);
          state.setAttention(event.agentId, event.kind);
          if (had !== event.kind && !busyRef.current) uiSound.play("bloop");
        }
      } else if (event.type === "focus") {
        openAgent(event.agentId);
      } else if (event.type === "pr") {
        prOrder.tell(event.agentId);
        state.setPr(event.agentId, event.pr);
        sendPrs();
      } else if (event.type === "changed") {
        loadPrs();
      }
    });
  }, [state, loadAgentAlerts, loadPrs, sendPrs, prOrder]);

  // O recado (#77): o que a pessoa escolheu (o servidor esquece ao reconectar), enviado no mesmo ritmo do status.
  const noteKeeper = useMemo(() => new NoteKeeper(), []);
  const noteFlush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteSender = useMemo(() => new StatusSender<string | null>((note) => connection.current?.setStatusNote(note)), []);
  const sendNote = useCallback(
    (note: string | null) => {
      if (!state.features.includes(FEATURE_STATUS_NOTE)) return;
      const wait = noteSender.push(note, Date.now());
      if (wait === null || noteFlush.current !== null) return;
      noteFlush.current = setTimeout(() => {
        noteFlush.current = null;
        noteSender.flush(Date.now());
      }, wait);
    },
    [state, noteSender],
  );
  useEffect(() => () => {
    if (noteFlush.current !== null) clearTimeout(noteFlush.current);
  }, []);
  useEffect(() => () => {
    if (statusFlush.current !== null) clearTimeout(statusFlush.current);
  }, []);
  const endedRef = useRef(false);
  // O que se digita no agente de outra pessoa (#73): juntado e no ritmo do servidor.
  const remoteInput = useMemo(() => new RemoteInput((agentId, data) => connection.current?.agentInput(agentId, data) ?? false), []);
  // A roda e o clique dele (#170).
  const remoteMouse = useMemo(() => new RemoteMouse((agentId, mouse) => connection.current?.agentMouse(agentId, mouse)), []);
  const moves = useMemo(() => new MoveSender((move) => connection.current?.move(move.x, move.y, move.dir, move.moving) ?? false, () => performance.now()), []);
  const typing = useTyping();
  const [zone, setZone] = useState<string | null>(null);
  /** A sala em que o seu avatar está, pela cena (#78); anda na frente do servidor. */
  const [myRoom, setMyRoom] = useState<string | null>(null);
  /** A sala em cuja porta fechada você está (#123). */
  const [knockable, setKnockable] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const terminal = useRef<TerminalHandle | null>(null);
  const watchingRef = useRef<string | null>(null);
  /** Aviso curto quando outra pessoa menciona o usuário com o chat fechado (#61). */
  const [mentionToast, setMentionToast] = useState<string | null>(null);
  const mentionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatOpenRef = useRef(false);
  /** Aviso curto do chat (menção, privada nova, privada não entregue), some sozinho. */
  const showChatToast = useCallback((text: string) => {
    if (mentionTimer.current) clearTimeout(mentionTimer.current);
    setMentionToast(text);
    mentionTimer.current = setTimeout(() => setMentionToast(null), MENTION_TOAST_MS);
  }, []);
  showChatToastRef.current = showChatToast;
  // A voz (#89): o controlador vive com a página; a conexão do escritório diz quando ligar e desligar.
  const mapRef = useRef<OfficeMap | null>(null);
  mapRef.current = office?.map ?? null;
  /** Onde o seu avatar está, pela cena: o estado do escritório só guarda a posição dos outros. */
  const myPosition = useRef<Point | null>(null);
  const voice = useMemo<Voice>(
    () =>
      createVoice(bridge, {
        sendState: (next) => {
          state.setMyVoice(next);
          return connection.current?.setVoice(next) ?? false;
        },
        gainOf: (playerId) => {
          const speaker = state.players.get(playerId);
          // Antes do primeiro quadro da cena, a posição com que o servidor recebeu você.
          const me = myPosition.current ?? (state.me ? state.players.get(state.me.id) : undefined);
          const desks = state.features.includes(FEATURE_DESK_BUBBLE) ? state.desks : null;
          return speaker && mapRef.current && me ? gainBetween(mapRef.current, desks, speaker, me) : 0;
        },
        onFellBack: () => showChatToast(t("voice.fellBack")),
      }),
    [],
  );
  useEffect(() => () => voice.dispose(), [voice]);
  // A música do lounge (#125): a cena diz onde a pessoa está, e o servidor, qual é a faixa.
  const inLounge = useRef(false);
  const windowHidden = useRef(document.visibilityState === "hidden");
  const music = useMemo<Music>(
    () =>
      createMusic(bridge?.prefs?.music, () => ({
        inside: inLounge.current,
        speaking: voice.controller.hearingSomeone || voice.controller.talking,
        quiet: busyRef.current || windowHidden.current || !voice.controller.prefs.hearing,
        outputId: voice.controller.prefs.outputId,
      })),
    [voice],
  );
  useEffect(() => () => music.dispose(), [music]);
  /** O cartão da música, em cima do aparelho de som. */
  const [musicCard, setMusicCard] = useState(false);
  const musicCardRef = useRef(musicCard);
  musicCardRef.current = musicCard;
  const closeMusicCard = useCallback(() => setMusicCard(false), []);
  /** O painel de números com o cartão aberto (#176), pelo ponto dele no mapa, e a última resposta do servidor. */
  const [statsCard, setStatsCard] = useState<Point | null>(null);
  const statsCardRef = useRef(statsCard);
  statsCardRef.current = statsCard;
  const closeStatsCard = useCallback(() => setStatsCard(null), []);
  const askStats = useCallback(() => void connection.current?.askStats(), []);
  const [stats, setStats] = useState<OfficeStatsSent | null>(null);
  /** A sala com o cartão da reunião aberto na TV dela (#150). */
  const [tvCard, setTvCard] = useState<string | null>(null);
  const tvCardRef = useRef(tvCard);
  tvCardRef.current = tvCard;
  const closeTvCard = useCallback(() => setTvCard(null), []);
  useEffect(() => {
    if (!busy && !decorating) return;
    closeMusicCard();
    closeStatsCard();
    closeTvCard();
  }, [busy, decorating]);
  /** Um aviso que espera a pessoa estar na janela; outro com a mesma chave toma o lugar dele. */
  const tellWhenHere = useRef<(key: string, text: string) => void>(() => {});
  // Como o CI do PR acabou (#120) e o fim do foco (#177): aparecem com a pessoa na janela, ou quando ela volta, pela notificação ou não.
  useEffect(() => {
    let here = document.hasFocus();
    const waiting = new Map<string, string>();
    const show = () => {
      if (waiting.size === 0 || !here) return;
      showChatToast([...waiting.values()].join("; "));
      waiting.clear();
    };
    tellWhenHere.current = (key, text) => {
      waiting.set(key, text);
      show();
    };
    const off = bridge?.agents?.onEvent((event) => {
      if (event.type !== "ciEnd" || busyRef.current) return;
      uiSound.play("bloop");
      tellWhenHere.current(`ci ${event.number}`, t(CI_ENDED[event.end], { number: event.number }));
    });
    const offFocus = bridge?.windowState?.onFocus((focused) => {
      here = focused;
      show();
    });
    const offHidden = bridge?.windowState?.onHidden((hidden) => {
      if (hidden) here = false;
    });
    return () => {
      off?.();
      offFocus?.();
      offHidden?.();
    };
  }, [showChatToast]);
  const screenToast = useToast();
  // A tela compartilhada (#118): a sua, ou a de quem está no mesmo lugar.
  const screen = useMemo(
    () =>
      createScreen({
        bridge: bridge.screen,
        send: (message) => {
          // O servidor confere onde você está: a posição chega antes do pedido.
          if (message.type === "screenStart") moves.flush();
          return connection.current?.screen(message) ?? false;
        },
        isMe: (userId) => userId === state.me?.id,
        sound: { play: (seq, opus) => voice.controller.playScreen(seq, opus), stop: () => voice.controller.stopScreen() },
        onEnded: (reason, place, by) =>
          showChatToast(
            reason === "byHost" ? t("screen.stoppedBy", { name: by ?? "?" }) : t(reason === "connection" ? "screen.dropped" : place.kind === "room" ? "screen.leftRoom" : "screen.leftDesk"),
          ),
      }),
    [],
  );
  useEffect(() => () => screen.dispose(), [screen]);
  useScreenVersion(screen);
  /** Muda quando você entra ou sai de um lugar onde se compartilha a tela: o botão muda junto. */
  const [, setShareSpot] = useState("");
  const [systemPicks, setSystemPicks] = useState(false);
  useEffect(() => {
    void bridge?.screen
      ?.picker()
      .then((picker) => setSystemPicks(picker === "system"))
      .catch(() => {});
  }, []);
  /** As conversas privadas abertas no chat (#76): as escolhidas, mais as que têm mensagens, menos as que a pessoa fechou. */
  const [chosenTabs, setChosenTabs] = useState<number[]>([]);
  const [closedTabs, setClosedTabs] = useState<ReadonlySet<number>>(() => new Set());
  const [activeTab, setActiveTab] = useState<ChatTabId>("office");
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  /** A aba em que o chat está de fato (a do render), para o aviso de digitando saber para onde vai (#78). */
  const chatTabRef = useRef<ChatTabId>("office");
  const [chatOpenNonce, setChatOpenNonce] = useState(0);
  /** A última privada enviada a cada pessoa: volta ao rascunho se o servidor recusar (a pessoa saiu). */
  const lastPrivate = useRef(new Map<number, string>());
  const [restoreDraft, setRestoreDraft] = useState<{ tab: number; text: string; nonce: number } | null>(null);
  const openPrivate = useCallback((personId: number) => {
    setChosenTabs((tabs) => (tabs.includes(personId) ? tabs : [...tabs, personId]));
    setClosedTabs((closed) => (closed.has(personId) ? new Set([...closed].filter((id) => id !== personId)) : closed));
    setActiveTab(personId);
    setChatOpenNonce((nonce) => nonce + 1);
    setPeopleOpen(false);
  }, []);
  const closeTab = useCallback((personId: number) => {
    setClosedTabs((closed) => new Set(closed).add(personId));
    setChosenTabs((tabs) => tabs.filter((id) => id !== personId));
    setActiveTab((tab) => (tab === personId ? "office" : tab));
  }, []);
  /** A lista "Quem está aqui" aberta pelo "N online" (#62). */
  const [peopleOpen, setPeopleOpen] = useState(false);
  /** O último pedido de ir até alguém: cada `nonce` novo a cena anda de novo. */
  const [walkTo, setWalkTo] = useState<{ target: WalkRequest; nonce: number } | null>(null);
  /** Aviso curto quando não há caminho até quem foi escolhido na lista (#62). */
  const [noPathToast, setNoPathToast] = useState(false);
  const noPathTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (noPathTimer.current) clearTimeout(noPathTimer.current);
  }, []);
  /** A mesa livre clicada, esperando a confirmação para ficar com ela (#63). */
  const [claimDeskId, setClaimDeskId] = useState<string | null>(null);
  /** O escritório acabou para você sem volta automática: cheio (#68), expulsa ou banida por um admin (#71), ou de outra versão (#126). */
  const [endScreen, setEndScreen] = useState<"full" | "kicked" | "banned" | "outdated" | null>(null);
  // Expulsa ou banida em Ocupado, a pessoa vê a tela de fim: os avisos dos agentes dela voltam.
  const quiet = busy && endScreen === null;
  useEffect(() => {
    if (!quiet) return;
    scene.current?.halt();
    screen.setBusy(true);
    bridge?.attention?.setBusy(true);
    return () => {
      screen.setBusy(false);
      bridge?.attention?.setBusy(false);
    };
  }, [quiet, screen]);
  // Em foco (#177), a voz também se cala; a tela compartilhada e os avisos dos agentes, não.
  const voiceless = unreachable && endScreen === null;
  useEffect(() => voice.controller.setBusy(voiceless), [voiceless, voice]);
  /** Administração (#71): a confirmação de expulsar/banir, a lista de banidos e o aviso de erro de uma ação. */
  const [adminConfirm, setAdminConfirm] = useState<{ kind: "kick" | "ban"; id: number; name: string; away: boolean } | null>(null);
  const [bannedOpen, setBannedOpen] = useState(false);
  const [banned, setBanned] = useState<BannedUser[] | null>(null);
  const [bannedError, setBannedError] = useState<string | null>(null);
  const [adminToast, setAdminToast] = useState<string | null>(null);
  const adminTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const claimRef = useRef(claimDeskId);
  claimRef.current = claimDeskId;
  /** O servidor recusou a troca (alguém pegou antes, ou a mesa saiu do mapa): aviso curto (#63). */
  const [claimToast, setClaimToast] = useState<string | null>(null);
  const claimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const off = state.onDeskClaimFailed((_deskId, reason) => {
      if (claimTimer.current) clearTimeout(claimTimer.current);
      setClaimToast(t(reason === "taken" ? "desk.claimTaken" : "desk.claimUnknown"));
      claimTimer.current = setTimeout(() => setClaimToast(null), NO_PATH_TOAST_MS);
    });
    return () => {
      off();
      if (claimTimer.current) clearTimeout(claimTimer.current);
    };
  }, [state]);

  useEffect(() => {
    const off = state.onLiveChat((entry) => {
      if (!shouldAlert(entry, state.me)) return;
      // Em foco, com o chat aberto, a pessoa já está vendo a mensagem.
      if (unreachableRef.current) return focusRef.current && chatOpenRef.current ? undefined : missed.mention();
      if (!chatOpenRef.current) showChatToast(t("chat.mentionedYou", { name: entry.name }));
      if (!document.hasFocus()) bridge?.attention?.request();
      uiSound.play("bloop");
    });
    // Privada nova de outra pessoa (#76): a aba dela volta, e o aviso aparece se o chat não está nela.
    const offPrivate = state.onLivePrivate((entry) => {
      if (entry.fromId === state.me?.id) return;
      setClosedTabs((closed) => (closed.has(entry.fromId) ? new Set([...closed].filter((id) => id !== entry.fromId)) : closed));
      if (unreachableRef.current) return focusRef.current && chatOpenRef.current && activeTabRef.current === entry.fromId ? undefined : missed.privateMessage();
      if (!chatOpenRef.current || activeTabRef.current !== entry.fromId) showChatToast(t("chat.privateFrom", { name: entry.name }));
      if (!document.hasFocus()) bridge?.attention?.request();
      uiSound.play("bloop");
    });
    // Cutucaram você (#107). Fora de foco, quem avisa é o app: a notificação toca o som do sistema mesmo com o escritório mudo.
    const offNudged = state.onNudged((_fromId, name) => {
      if (unreachableRef.current) return;
      void bridge.attention
        .nudge(name)
        .catch(() => false)
        .then((notified) => {
          if (notified || unreachableRef.current) return;
          showChatToast(t("nudge.received", { name }));
          uiSound.play("bloop");
        });
    });
    // O convite para uma reunião (#122) fica no alto até a resposta; aqui é só chamar a atenção.
    const offInvited = state.onMeetingInvited((name) => {
      if (unreachableRef.current) return;
      void bridge.attention
        .meeting(name)
        .catch(() => false)
        .then((notified) => {
          if (!notified && !unreachableRef.current) uiSound.play("bloop");
        });
    });
    const offInviteResult = state.onInviteResult((toId, result) => {
      const name = state.privateName(toId);
      showChatToast(result === "busy" ? unreachableText("meeting", name, state.players.get(toId)?.focus) : t(result === "offline" ? "nudge.offline" : `meeting.${result}`, { name }));
    });
    // Bateram na porta (#123): todos na sala ouvem; só quem conduz recebe a notificação, fora de foco.
    const offKnocked = state.onKnocked((name, mine) => {
      if (unreachableRef.current) return;
      if (!mine) return uiSound.play("knock");
      void bridge.attention
        .knock(name)
        .catch(() => false)
        .then((notified) => {
          if (!notified && !unreachableRef.current) uiSound.play("knock");
        });
    });
    const offKnockResult = state.onKnockResult((result, name, hostId) => {
      if (result === "sent") uiSound.play("knock");
      else if (result === "letIn") uiSound.play("bloop");
      else showChatToast(result === "busy" ? unreachableText("nudge", name, state.players.get(hostId ?? -1)?.focus) : t(`knock.${result}`, { name }));
    });
    // Aviso de reunião marcada (#124): em Ocupado, silêncio total; fora de foco, notificação do sistema com o assunto.
    const offScheduleAlert = state.onScheduleAlert((kind, meeting, by) => {
      const cancelledBy = by ?? meeting.host.name;
      if (busyRef.current) return;
      const now = Date.now();
      setScheduleNow(now);
      if (kind === "cancelled") {
        showChatToast(t("schedule.cancelled", { name: cancelledBy, title: meeting.title }));
      }
      const minutes = kind === "soon" ? minutesUntil(meeting.startsAt, now) : undefined;
      void bridge.attention
        .schedule({
          kind,
          title: meeting.title,
          ...(kind === "cancelled" ? { name: cancelledBy } : {}),
          ...(minutes !== undefined ? { minutes } : {}),
        })
        .catch(() => false)
        .then((notified) => {
          if (!notified && !busyRef.current) uiSound.play("bloop");
        });
    });
    const offNudgeResult = state.onNudgeResult((toId, result) => {
      const name = state.privateName(toId);
      showChatToast(result === "busy" ? unreachableText("nudge", name, state.players.get(toId)?.focus) : t(`nudge.${result}`, { name }));
    });
    const offFailed = state.onPrivateFailed((toId) => {
      showChatToast(t("chat.privateNotSent", { name: state.privateName(toId) }));
      const text = lastPrivate.current.get(toId);
      if (text) setRestoreDraft((current) => ({ tab: toId, text, nonce: (current?.nonce ?? 0) + 1 }));
    });
    return () => {
      off();
      offPrivate();
      offNudged();
      offNudgeResult();
      offInvited();
      offInviteResult();
      offKnocked();
      offKnockResult();
      offScheduleAlert();
      offFailed();
      if (mentionTimer.current) clearTimeout(mentionTimer.current);
    };
  }, [state, missed, showChatToast]);

  useEffect(() => {
    setLoadError(null);
    api.me().then(setMe, (failure: unknown) => {
      if (failure instanceof ApiError && failure.status === 401) navigate("/login", { replace: true });
      else setLoadError(errorText(failure));
    });
    api
      .map()
      .then((json) => {
        setOffice({ map: parseOfficeMap(json), json });
        mapWatch.loaded(mapMark(json));
      })
      .catch((failure: unknown) => setLoadError(errorText(failure)));
  }, [attempt]);

  const openBoard = useCallback(
    (room: string) => {
      if (busyRef.current || state.choosing || endedRef.current) return;
      if (!state.features.includes(FEATURE_BOARD)) return;
      if (modalRef.current === "board" && boardState.room === room) return;
      uiSound.play("open");
      setMenu(null);
      setPeopleOpen(false);
      closeMapMenus();
      dropPause();
      moves.flush();
      setBoardNotice(null);
      setModal("board");
      boardState.open(room);
    },
    [state, boardState, dropPause, moves],
  );
  const closeBoard = useCallback(() => boardState.close(), [boardState]);
  useEffect(() => () => boardState.close(), [boardState]);

  useEffect(() => {
    if (!me) return;
    const end = (text: string) => {
      endedRef.current = true;
      closeBoard();
      setModal((current) => (current === "board" ? null : current));
      dropPause();
      setNotice(text);
    };
    const conn = new OfficeConnection({
      onMessage: (message) => {
        if (message.type === "welcome" && mapWatch.announced(message.map)) return;
        state.apply(message);
        if (message.type === "welcome" || message.type === "agentAdded" || message.type === "agentUpdated") sendPrs();
        if (message.type === "welcome") {
          // Depois de reconectar, o servidor não sabe onde o avatar está: manda a posição antes de voltar a assistir.
          moves.resend();
          const mine = state.players.get(state.me?.id ?? -1);
          const resend = statusToResend(statusSignal, state.features, mine?.status, focusRef.current !== null || mine?.focus !== undefined);
          if (resend) tellStatus(resend);
          focusDesk.welcome(focusRef.current !== null);
          const note = noteKeeper.welcome(state.features, state.players.get(state.me?.id ?? -1)?.statusNote);
          if (note) sendNote(note.note);
          if (watchingRef.current) conn.watch(watchingRef.current);
          decor.reconnected();
          if (state.features.includes(FEATURE_VOICE) && !state.choosing) voice.enter();
          music.sync(message.music ?? null);
          if (modalRef.current === "schedule") {
            if (state.features.includes(FEATURE_SCHEDULE)) conn.schedule({ type: "scheduleOpen" });
            else setModal(null);
          }
          if (modalRef.current === "board") {
            if (state.features.includes(FEATURE_BOARD) && !state.choosing) boardState.onReconnect();
            else {
              closeBoard();
              setModal(null);
            }
          }
        } else if (message.type === "roomLeft") {
          if (modalRef.current === "board" && boardState.room === message.room) {
            closeBoard();
            setModal(null);
          }
        } else if (
          message.type === "board" ||
          message.type === "boardNote" ||
          message.type === "boardNoteGone" ||
          message.type === "boardStrokePart" ||
          message.type === "boardStrokeGone" ||
          message.type === "boardResult" ||
          message.type === "boardCursor" ||
          message.type === "boardClosed"
        ) {
          boardState.apply(message);
        } else if (
          message.type === "screenState" ||
          message.type === "screenAccepted" ||
          message.type === "screenRefused" ||
          message.type === "screenTune" ||
          message.type === "screenEnded"
        ) {
          screen.apply(message);
        } else if (message.type === "musicChanged") {
          music.sync(message);
        } else if (message.type === "stats") {
          setStats(message);
        } else if (message.type === "playerLeft") {
          voice.controller.left(message.playerId);
        } else if (message.type === "playerStatusNote" && message.playerId === state.me?.id) {
          noteKeeper.heard(message.note);
        } else if (message.type === "watchEnded" && message.agentId === watchingRef.current && message.reason === "left-zone") {
          setBlocked(message.agentId);
        } else if (
          message.type === "frame" &&
          message.agentId === watchingRef.current &&
          terminal.current?.agentId === message.agentId &&
          terminal.current.apply(message) === "gap"
        ) {
          // Só "gap" pede a tela de novo (o apply já espaça os pedidos).
          conn.watch(message.agentId);
        }
      },
      onStatus: (status) => {
        setReconnecting(status === "reconnecting");
        if (status === "reconnecting") {
          voice.leave();
          music.sync(null);
          closeMusicCard();
          closeStatsCard();
          closeTvCard();
          screen.disconnected();
        }
        if (endedRef.current) return;
        setNotice(status === "reconnecting" ? t("office.reconnecting") : null);
      },
      onEnd: (reason) => {
        voice.leave();
        music.sync(null);
        closeMusicCard();
        closeStatsCard();
        closeTvCard();
        screen.disconnected();
        closeBoard();
        decor.drop();
        if (reason === "unauthorized") navigate("/login", { replace: true });
        else if (reason === "origin") end(t("office.end.origin"));
        else if (reason === "full" || reason === "kicked" || reason === "banned" || reason === "outdated") {
          endedRef.current = true;
          setPause(null);
          setModal(null);
          setEndScreen(reason);
        }
        else end(t("office.end.elsewhere"));
      },
    }, () => new IpcSocket(bridge.socket));
    connection.current = conn;
    // O aviso de digitando só vai a um servidor que o entende: um antigo derrubaria a conexão (#57).
    const typing = new TypingSignal((active) => {
      // Na aba da sala (#78), o aviso vai só a quem está nela; nas outras, ao geral.
      if (state.features.includes(FEATURE_TYPING)) conn.typing(active, chatTabRef.current === "room" ? (state.room ?? undefined) : undefined);
    });
    typingSignal.current = typing;
    const applyStatus = (next: PlayerStatus | null) => {
      if (next) tellStatus(next);
    };
    const onActivity = () => applyStatus(statusSignal.activity(Date.now()));
    const activityEvents = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    for (const event of activityEvents) document.addEventListener(event, onActivity, { passive: true });
    // Minimizar o app ou fechá-lo na bandeja deixa a página oculta: ausente na hora; ao voltar, disponível de novo.
    const onHidden = (hidden: boolean) => {
      applyStatus(statusSignal.hidden(hidden, Date.now()));
      screen.setWindowHidden(hidden);
      windowHidden.current = hidden;
    };
    const onVisibility = () => onHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    // No app, a janela avisa direto ao minimizar, restaurar, ir para a bandeja e voltar (não depende da visibilidade da página).
    const offWindow = bridge?.windowState?.onHidden(onHidden);
    const offFocus = bridge?.windowState?.onFocus((focused) => screen.setFocused(focused));
    const signalTick = setInterval(() => {
      const now = Date.now();
      typing.tick(now);
      if (focusOver(focusRef.current, now)) endFocusRef.current(true);
      applyStatus(statusSignal.tick(now));
      state.pruneExpiredSchedules(now);
      if (modalRef.current === "schedule" || state.scheduleAlerts.size > 0) setScheduleNow(now);
    }, 1000);
    let cancelled = false;
    // A aparência do perfil vai antes do socket, para o welcome já trazê-la; falha ou demora não seguram a entrada.
    // O nome do perfil também (#49): é o nome da conta em todo escritório; ocupado aqui por outra pessoa, fica o de antes.
    void sendProfileAppearance({
      get: () => bridge.appearance.get(),
      put: (appearance) => api.setAppearance(appearance),
      log: (message) => console.warn(message),
    })
      // O estilo da mesa também (#63): o welcome já traz a mesa da pessoa com ele.
      .then(() => sendProfileDeskStyle({ get: () => bridge.deskStyle.get(), put: (style) => api.setDeskStyle(style), log: (message) => console.warn(message) }))
      // O estilo do robô também (#75): o welcome já traz a mesa da pessoa com ele.
      .then(() => sendProfileRobotStyle({ get: () => bridge.robotStyle.get(), put: (style) => api.setRobotStyle(style), log: (message) => console.warn(message) }))
      .then(() => sendProfileName({ get: () => bridge.name.get(), current: me.name, put: (name) => api.setName(name), log: (message) => console.warn(message) }))
      .then(async ({ result, name }) => {
        // A mesa fechada pelo foco numa visita anterior (#177): a anotação é deste escritório, e vem antes do welcome.
        const here = await bridge.offices.current().catch(() => null);
        if (cancelled) return;
        if (here) focusDesk.load(deskNote(here.id ?? here.url));
        setNameNotice(result === "taken" ? t("office.nameTaken", { old: name }) : null);
        conn.start();
      });
    return () => {
      cancelled = true;
      clearInterval(signalTick);
      for (const event of activityEvents) document.removeEventListener(event, onActivity);
      document.removeEventListener("visibilitychange", onVisibility);
      offWindow?.();
      offFocus?.();
      typingSignal.current = null;
      voice.leave();
      conn.stop();
      connection.current = null;
    };
  }, [me]);

  // Estável durante a vida da página: a cena lê o estado direto do OfficeState.
  // A cota da IA na dica do robô (#92): vem do app deste computador, nunca do escritório.
  const quotaTip = useMemo(() => (bridge?.agents ? new QuotaTip((agentId) => bridge.agents.quota(agentId)) : null), []);
  const sceneDeps = useMemo<OfficeSceneDeps | null>(
    () =>
      office && {
        state,
        map: office.map,
        tiledJson: office.json,
        tilesUrl: `/map/${office.map.tilesetImage}`,
        onMove: (move) => {
          myPosition.current = move;
          inLounge.current = inMusic(office.map, move, inLounge.current);
          // Fora do lounge não se passa a faixa: o cartão fecha com a música.
          if (!inLounge.current) closeMusicCard();
          setShareSpot(placeKey(screenPlaceAt(office.map, state.desks, move)));
          moves.update(move);
        },
        voiceMark: (playerId) =>
          voiceMark(state.players.get(playerId)?.voice, playerId === state.me?.id ? voice.controller.talking : voice.controller.isSpeaking(playerId)),
        quotaTip: (agent) => (agent.ownerId === state.me?.id && quotaTip ? quotaTip.text(agent.id) : null),
        onPrClick: (pr) => void window.open(pr.url),
        zoom: savedZoom,
        onView: (next) => {
          saveZoom(next);
          setZoom(next);
          // O menu do robô ficaria longe dele.
          closeMapMenus();
        },
        onZone: setZone,
        onRoom: (room) => {
          // A conversa só some com o roomLeft do servidor; aqui a aba se esconde (fora) ou é escolhida (ao entrar).
          setMyRoom(room);
          setTvCard((open) => (open === room ? open : null));
          if (room !== null) setActiveTab("room");
        },
        onKnockable: setKnockable,
        onDoorClick: (doorId) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          setWalkTo((previous) => ({ target: { knockOn: doorId }, nonce: (previous?.nonce ?? 0) + 1 }));
        },
        onKnock: (room) => connection.current?.meeting({ type: "knock", room }),
        onBoardClick: (boardId) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          setWalkTo((previous) => ({ target: { board: boardId }, nonce: (previous?.nonce ?? 0) + 1 }));
        },
        onBoard: openBoard,
        onTvClick: (room) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          if (tvCardRef.current === room) return closeTvCard();
          setWalkTo((previous) => ({ target: { tv: room }, nonce: (previous?.nonce ?? 0) + 1 }));
        },
        onTv: setTvCard,
        onMusicClick: () => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          if (musicCardRef.current) return closeMusicCard();
          setWalkTo((previous) => ({ target: { music: true }, nonce: (previous?.nonce ?? 0) + 1 }));
        },
        onMusic: () => setMusicCard(music.now() !== null),
        onStatsClick: (at) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          const open = statsCardRef.current;
          setStatsCard(open?.x === at.x && open.y === at.y ? null : at);
        },
        onShutRoom: (room) => showChatToast(t("meeting.shut", { name: state.hostName(room) })),
        // Cutucar no mapa (#110): os avisos são os mesmos do botão em "N online".
        onPersonClick: (playerId) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null || busyRef.current) return;
          connection.current?.nudge(playerId);
        },
        // Os deps são criados uma vez: o estado de agora vem de refs.
        onDeskClick: (point) => {
          if (modalRef.current !== null || claimRef.current !== null || pauseRef.current !== null) return;
          // Escolhendo a mesa ao entrar (#68): o clique numa mesa livre já é a escolha, sem confirmação.
          if (state.choosing) {
            const free = freeDeskClicked(office.map, state.desks, point);
            if (free !== null) connection.current?.claimDesk(free);
            return;
          }
          if (ownDeskClicked(office.map, point, state.me?.deskId ?? null)) {
            if (!ownOpenRef.current) uiSound.play("open");
            setOwnOpen(true);
          }
          // Mesa livre: oferece ficar com ela (#63), só num servidor que entende a troca.
          else if (state.features.includes(FEATURE_CLAIM_DESK)) setClaimDeskId(freeDeskClicked(office.map, state.desks, point));
        },
        onReact: sendReaction,
      },
    [office, openBoard, sendReaction, showChatToast],
  );

  /** As teclas do jogo: desligadas com um campo, um terminal ou um modal na frente. */
  const gameKeys = !busy && !typing && !ownFocused && !deskFocused && modal === null && pause === null && claimDeskId === null && !state.choosing && !endedRef.current && !decorating && decor.takenBy === null;
  /** Falar por tecla também funciona com a tela de alguém em tela cheia (#118) e com o quadro branco aberto, menos enquanto a pessoa escreve num post-it (#119). */
  const pttKeys = !busy && !typing && !ownFocused && !deskFocused && (modal === null || modal === "board" || modal === "screen") && pause === null && claimDeskId === null && !state.choosing && !endedRef.current;
  usePushToTalk(voice.controller, state.features.includes(FEATURE_VOICE) && pttKeys && adminConfirm === null && !bannedOpen && agentMenu === null && deskMenu === null);

  const hasScreen = state.features.includes(FEATURE_SCREEN);
  const at = myPosition.current ?? (state.me ? state.players.get(state.me.id) : undefined);
  const sharePlace = hasScreen && office && at ? screenPlaceAt(office.map, state.desks, at) : null;
  const canShare = state.me !== null && canShareAt(sharePlace, state.desks, state.me.id);
  const watchedScreen = hasScreen ? screen.others : null;
  // A tela acabou, ou a mesa deixou de ser sua, com a janela dela na frente. Uma tela nova espera a pessoa pedir para assistir, e a cópia da sua para fora do app.
  const orphanModal = (modal === "screen" && screen.view !== "playing") || (modal === "share" && !canShare);
  useEffect(() => {
    if (!orphanModal) return;
    if (modal === "share") screen.stop();
    setModal(null);
  }, [orphanModal]);

  // Ao trocar de mesa (ou sair de todas), recomeça: sem aba escolhida, sem recusa, painel não fechado.
  useEffect(() => {
    setSelected(null);
    setBlocked(null);
    setDismissed(null);
  }, [zone]);

  // Mesa fechada não abre o painel (spec 9, regra 3); se fechar durante a visita, o painel some.
  const zoneClosed = zone !== null && state.desks.get(zone)?.closed === true;
  // A própria mesa não abre o painel de visitante (o dono usa "Meus agentes"), e os dois painéis não aparecem juntos.
  const deskAgents =
    zone !== null && zone !== dismissed && zone !== state.me?.deskId && !zoneClosed && !ownOpen && !decorating && !endedRef.current ? state.agentsAtDesk(zone) : [];
  const watched = watchTarget(deskAgents, selected);
  const isBlocked = watched !== null && blocked === watched;
  // A permissão acabou ou o painel mudou de agente: nada do que esperava para sair vai mais (#73).
  const typingIn = watched !== null && !isBlocked && state.me !== null && state.agents.get(watched)?.sharedWith === state.me.id ? watched : null;
  useEffect(() => {
    if (typingIn !== null) return;
    remoteInput.clear();
    remoteMouse.clear();
  }, [typingIn]);

  // Fixa a aba quando o painel abre: um agente novo na mesa não troca o terminal no meio da visita.
  useEffect(() => {
    if (selected === null && watched !== null) setSelected(watched);
  }, [selected, watched]);

  // O servidor só deixa de mandar quadros com `unwatch` (ou quando percebe que saímos da zona).
  useEffect(() => {
    const previous = watchingRef.current;
    watchingRef.current = isBlocked ? null : watched;
    if (previous !== null && watchingRef.current === null) connection.current?.unwatch();
  }, [watched, isBlocked]);

  // Botão clicado com o mouse não fica com o foco: o Enter seguinte abre o chat em vez de repetir o clique, e o Espaço não aperta
  // o botão de novo. Clique vindo do teclado (detail 0) mantém o foco; os modais cuidam do próprio foco.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.detail === 0) return;
      const button = event.target instanceof Element ? event.target.closest("button") : null;
      if (button && !button.closest(".modal") && document.activeElement === button) button.blur();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const startWatching = (agentId: string) => {
    moves.flush(); // a posição chega ao servidor antes do watch (regra de proximidade)
    connection.current?.watch(agentId);
  };

  const isAdmin = (state.me?.isAdmin ?? false) && state.features.includes(FEATURE_ADMIN);
  const ready = me !== null && sceneDeps !== null && state.me !== null && loadError === null && endScreen === null;

  // A decoração acabou (salva, cancelada ou perdida): a pergunta de sair some, e quem abriu pelo teclado volta ao "Escritório".
  useEffect(() => {
    if (decorating) return;
    setLeavingDecor(null);
    focusOfficeMenu();
  }, [decorating]);

  // Os menus da pilha e a lista "Quem está aqui": um clique fora fecha.
  useEffect(() => {
    if (menu === null && !peopleOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (menu !== null && !target?.closest(".corner-stack")) {
        uiSound.play("close");
        setMenu(null);
      }
      // O "N online" fica de fora: o clique dele alterna a lista (fechar aqui e reabrir no clique deixaria sempre aberta).
      if (!target?.closest(".people-panel, .office-online")) setPeopleOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [menu, peopleOpen]);

  // Esc no escritório: fecha o menu da pilha ou "Quem está aqui" (menos com foco num campo);
  // se nada mais estiver aberto (nem chat, painel, modal ou escolha de mesa), abre o menu de pausa (#80).
  // O listener entra uma vez e lê o estado de agora por uma ref, atualizada a cada render: um listener refeito por efeito
  // só seria trocado depois da pintura, e no Linux do CI o Esc chegava ao antigo (com a lista "N online" já aberta, ou a
  // pausa já fechada).
  const escState = useRef({ ready: ready && !decorating && decor.takenBy === null, menu, peopleOpen, ownFocused, claimDeskId, adminConfirm, isAdmin, bannedOpen, endScreen, deskFocused, choosing: state.choosing });
  escState.current = { ready: ready && !decorating && decor.takenBy === null, menu, peopleOpen, ownFocused, claimDeskId, adminConfirm, isAdmin, bannedOpen, endScreen, deskFocused, choosing: state.choosing };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.repeat || event.isComposing || event.defaultPrevented) return;
      // Com um modal na frente, o Esc é dele: nada atrás fecha junto.
      if (busyRef.current || pauseRef.current !== null || modalRef.current !== null) return;
      const now = escState.current;
      // Olha o alvo do evento e o foco atual: o Esc do chat tira o foco do campo antes de o evento chegar aqui.
      const typingInField =
        isTypingTarget(event.target as HTMLElement | null) ||
        isTypingTarget(document.activeElement as HTMLElement | null);
      if (now.menu !== null || now.peopleOpen) {
        const next = menuAfterKey(now.menu, event.key, typingInField);
        if (now.menu !== null && next === null) uiSound.play("close");
        setMenu(next);
        if (!typingInField) setPeopleOpen(false);
        return;
      }
      const canOpen = canOpenPause({
        ready: now.ready,
        menu: false,
        modal: modalRef.current !== null,
        // Painéis e chat abertos sem o foco não seguram o Esc; com o foco, o Esc é deles (o terminal do agente, o campo do chat).
        ownOpen: now.ownFocused,
        peopleOpen: false,
        chatOpen: chatOpenRef.current && (event.target as HTMLElement | null)?.closest?.("section.chat") != null,
        claimDesk: now.claimDeskId !== null,
        adminConfirm: now.adminConfirm !== null && now.isAdmin,
        bannedOpen: now.bannedOpen && now.isAdmin,
        endScreen: now.endScreen !== null,
        deskPanelOpen: now.deskFocused,
        choosing: now.choosing,
        pauseOpen: pauseRef.current !== null,
        typingInField,
      });
      if (pauseRef.current === null && pauseAfterKey(null, event.key, canOpen) === "main") {
        // Marcado: o modal da pausa, se já ouvir o teclado neste mesmo evento, não o toma como o Esc de fechar.
        event.preventDefault();
        uiSound.play("open");
        returnToOffice.current = false;
        setPause("main");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** Abre ou fecha "Quem está aqui" pelo teclado (#117); os menus dão lugar a ela. */
  const togglePeople = useCallback(() => {
    if (escState.current.menu !== null) uiSound.play("close");
    setMenu(null);
    closeMapMenus();
    setPeopleOpen((open) => !open);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const now = escState.current;
      const action = tabAction(event, {
        ready: now.ready,
        choosing: now.choosing,
        modal: document.querySelector(".modal") !== null,
        typing: isTypingTarget(event.target as HTMLElement | null) || isTypingTarget(document.activeElement as HTMLElement | null),
      });
      if (action === null || action === "pass") return;
      event.preventDefault();
      if (action === "toggle") togglePeople();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [togglePeople]);

  // O palco só existe depois de carregar: a ref de callback liga e desliga a medição junto com ele.
  const stageRef = useCallback((element: HTMLElement | null) => {
    stageObserver.current?.disconnect();
    stageObserver.current = null;
    if (!element) return;
    const observer = new ResizeObserver(() => setStageWidth(element.clientWidth));
    observer.observe(element);
    stageObserver.current = observer;
    setStageWidth(element.clientWidth);
  }, []);
  /** A lista de banidos (#71): ao abrir o painel ou o modal, como admin; o rodapé mostra quantos são. */
  const loadBanned = useCallback(() => {
    setBannedError(null);
    api.admin
      .banned()
      .then((list) => setBanned(list.users))
      .catch((failure: unknown) => {
        setBanned(null);
        setBannedError(errorText(failure));
      });
  }, []);
  useEffect(() => {
    if ((peopleOpen || bannedOpen) && isAdmin) loadBanned();
  }, [peopleOpen, bannedOpen, isAdmin, loadBanned]);
  /** Uma ação de admin: o servidor confere tudo; se recusar, o motivo aparece num aviso curto. */
  const runAdmin = (action: Promise<void>, after?: () => void) => {
    action.then(after, (failure: unknown) => {
      if (adminTimer.current) clearTimeout(adminTimer.current);
      setAdminToast(errorText(failure));
      adminTimer.current = setTimeout(() => setAdminToast(null), MENTION_TOAST_MS);
    });
  };
  useEffect(() => () => {
    if (adminTimer.current) clearTimeout(adminTimer.current);
  }, []);
  // Quem deixa de ser admin perde o que só o admin abre: escondido, mas ainda aberto, seguraria o falar por tecla e voltaria sozinho.
  useEffect(() => {
    if (isAdmin) return;
    setDeskMenu(null);
    setAdminConfirm(null);
    setBannedOpen(false);
  }, [isAdmin]);
  const onAdminAction = (button: AdminButton, row: PersonRow) => {
    if (button === "kick" || button === "ban") setAdminConfirm({ kind: button, id: row.id, name: row.name, away: false });
    else runAdmin(api.admin.setAdmin(row.id, button === "promote"));
  };

  /** `nextFocus`: em foco (#177), sempre com "busy". `timeUp`: o foco acabou sozinho, na hora marcada. */
  const chooseStatus = (next: ChosenStatus, nextFocus: Focus | null = null, timeUp = false) => {
    const wasFocusing = focusRef.current !== null;
    const changed = statusSignal.choose(next, Date.now());
    setChosenStatus(statusSignal.chosen);
    setFocus(nextFocus);
    focusRef.current = nextFocus;
    if (changed || wasFocusing || nextFocus) tellStatus(statusSignal.effective);
    // Numa reunião, a mesa fica como está, e a pessoa também: ela não está na mesa.
    if (nextFocus && !(myRoom !== null && state.meetings.has(myRoom))) {
      focusDesk.start(state.desks.get(state.me?.deskId ?? ""));
      if (!wasFocusing) walk({ myDesk: true });
    } else if (!nextFocus && wasFocusing) focusDesk.end();
    if (nextFocus) return;
    if (next === "busy") {
      // Nada fica aberto por cima ou atrás da camada (#106); o chat e os painéis só se escondem, com o que tinham.
      if (modalRef.current === "board") closeBoard();
      setMenu(null);
      setPeopleOpen(false);
      setModal(null);
      setPause(null);
      closeMapMenus();
      setAdminConfirm(null);
      setBannedOpen(false);
      setClaimDeskId(null);
      return;
    }
    const now = Date.now();
    state.pruneExpiredSchedules(now);
    setScheduleNow(now);
    const text = missedText(missed.take(), timeUp ? "timeUp" : wasFocusing ? "focus" : "busy");
    if (text === null) return;
    if (!timeUp) return showChatToast(text);
    uiSound.play("bloop");
    void bridge?.attention?.focusOver().catch(() => {});
    tellWhenHere.current("focus", text);
  };
  const endFocus = (timeUp: boolean) => chooseStatus("available", null, timeUp);
  endFocusRef.current = endFocus;

  /** Um modal aberto pelo teclado a partir do menu Escritório: ao fechar, o foco volta ao "Escritório" (o mini sumiu com o menu). */
  const closeModal = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (modal === "board") closeBoard();
    if (modal !== null) uiSound.play("close");
    setModal(null);
    // Computadores abre das Configurações do Esc (#82) e volta para elas.
    if (modal === "computers") setPause("settings");
    else focusOfficeMenu();
  };

  if (endScreen !== null) {
    return (
      <div class="office">
        <main class="stage">
          <OfficeCard title={t("office.outTitle")} text={t(`office.end.${endScreen}`)}>
            <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("common.backToOffices")} hint={null} onClick={() => navigate("/")}>
              {t("common.backToOffices")}
            </PostIt>
          </OfficeCard>
        </main>
      </div>
    );
  }

  if (loadError !== null) {
    // Com o escritório fora do ar, os agentes deste computador continuam rodando: "Meus agentes" segue ao alcance (#19).
    return (
      <div class="office">
        <main class="stage">
          <OfficeCard title={t("office.loadFailedTitle")} text={localize(loadError)}>
            <PostIt paper="amarelo" size="grande" class="cz-acao" label={t("common.tryAgain")} hint={null} onClick={() => setAttempt((n) => n + 1)}>
              {t("common.tryAgain")}
            </PostIt>
            <PostIt
              paper="laranja"
              size="pequeno"
              class="wf-botao"
              label={t("office.myAgents")}
              hint={null}
              onClick={() => {
                // Mesmo som da pilha do canto: abrir aqui toca "open", e o X do painel ("closeOwn") toca "close".
                if (ownOpen) closeOwn();
                else {
                  uiSound.play("open");
                  setOwnOpen(true);
                }
              }}
            >
              {t("office.myAgents")}
            </PostIt>
            <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("common.backToOffices")} hint={null} onClick={() => navigate("/")}>
              {t("common.backToOffices")}
            </PostIt>
          </OfficeCard>
          {ownOpen && <OwnPanel onClose={closeOwn} onFocusChange={setOwnFocused} focusAgent={focusAgent} onViewing={onViewing} />}
        </main>
      </div>
    );
  }
  if (!me || !sceneDeps || !state.me) {
    return (
      <div class="office-fora office-carregando">
        <Logo size={96} title={false} />
        <p role="status">{notice ? localize(notice) : t("common.loading")}</p>
      </div>
    );
  }

  const myDesk = state.me.deskId === null ? undefined : state.desks.get(state.me.deskId);
  const hasPrivateChat = state.features.includes(FEATURE_PRIVATE_CHAT);
  const hasShare = state.features.includes(FEATURE_SHARE);
  const nameOf = (userId: number) => state.players.get(userId)?.name ?? "?";
  const openTabs = [...new Set([...chosenTabs, ...state.privates.keys()])].filter((id) => !closedTabs.has(id) && id !== state.me!.id);
  /** A aba fechada (ou sem conversa) volta para a geral. */
  const hasRooms = state.features.includes(FEATURE_ROOMS);
  /** A conversa da sala só aparece com o avatar dentro dela: um histórico que chegou atrasado, depois de sair, fica guardado. */
  const roomChat = hasRooms && state.room !== null && state.room === myRoom ? state.roomChat : null;
  const hasMeetings = state.features.includes(FEATURE_MEETING);
  const hasSchedule = state.features.includes(FEATURE_SCHEDULE);
  const hasBoard = state.features.includes(FEATURE_BOARD);
  const roomMeeting = myRoom === null ? null : (state.meetings.get(myRoom) ?? null);
  /** A reunião da sala em que você está, para a TV dela (#150). */
  const roomControls =
    hasMeetings && myRoom !== null && state.room === myRoom && state.me
      ? {
          meeting: roomMeeting,
          mine: roomMeeting?.hostId === state.me.id,
          hostName: state.hostName(myRoom),
          onStart: () => connection.current?.meeting({ type: "meetingStart", room: myRoom }),
          people: peopleRows(state).flatMap(({ id, name, me }) => (me ? [] : [{ id, name, invited: roomMeeting?.guests.includes(id) === true }])),
          onInvite: (toId: number) => connection.current?.meeting({ type: "meetingInvite", room: myRoom, toId }),
          onClose: (closed: boolean) => connection.current?.meeting({ type: "meetingClose", room: myRoom, closed }),
          onEnd: () => connection.current?.meeting({ type: "meetingEnd", room: myRoom }),
        }
      : null;
  /** Um mapa próprio pode ter uma sala sem TV ou sem quadro na parede: ali, os botões ficam no alto. */
  const barMeeting = office && !meetingTvs(office.map).some(({ room }) => room === myRoom) ? roomControls : null;
  const barBoard = hasBoard && office && myRoom !== null && state.room === myRoom && !office.map.boards.some(({ room }) => room === myRoom) ? () => openBoard(myRoom) : undefined;
  const hosted = [...state.meetings.values()].find((meeting) => meeting.hostId === state.me?.id);
  const othersMeeting = [...state.meetings.values()].find((meeting) => meeting.hostId !== state.me?.id);
  const goTo = (target: WalkRequest) => {
    if (decorating) return leaveDecor(() => walk(target));
    walk(target);
  };
  const walk = (target: WalkRequest) => {
    if (noPathTimer.current) clearTimeout(noPathTimer.current);
    setNoPathToast(false);
    setWalkTo((previous) => ({ target, nonce: (previous?.nonce ?? 0) + 1 }));
  };
  const chatTab: ChatTabId =
    activeTab === "room" ? (roomChat && hasPrivateChat ? "room" : "office") : hasPrivateChat && activeTab !== "office" && openTabs.includes(activeTab) ? activeTab : "office";
  chatTabRef.current = chatTab;
  const ownShown = ownOpen && !decorating;
  const panelOpen = ownShown || deskAgents.length > 0;
  const hasVoice = state.features.includes(FEATURE_VOICE);
  /** O meio da barrinha da voz, e do que fica em cima dela. */
  const voiceCenter = voiceBarCenter(stageWidth, panelOpen, menu !== null, hasScreen);
  const voiceRaised = hasVoice && voiceBarRaised(stageWidth, panelOpen, menu !== null, hasScreen);
  const spot = screenPanelSpot(stageWidth, panelOpen);
  const showsScreen = hasScreen && screen.tile !== null && !state.choosing && !decorating;
  const beside = showsScreen && spot.beside;
  const canStopScreen = watchedScreen !== null && (isAdmin || (watchedScreen.place.kind === "room" && hosted?.room === watchedScreen.place.id));
  const screenView =
    !showsScreen || modal === "screen" ? null : (
      <ScreenPanel
        screen={screen}
        width={spot.width}
        right={beside ? spot.right : null}
        canStop={canStopScreen}
        onOpenFull={() => {
          uiSound.play("open");
          setMenu(null);
          setPeopleOpen(false);
          setModal("screen");
        }}
      />
    );

  return (
    <div class={`office${busy ? " is-ocupado" : decorating ? " is-decorando" : focus ? " is-em-foco" : ""}${voiceRaised ? " is-voz-alta" : ""}`} inert={busy}>
      <main class="stage" ref={stageRef}>
        <GameView
          deps={sceneDeps}
          keyboardEnabled={gameKeys}
          panelOpen={panelOpen}
          sceneRef={scene}
          walkTo={walkTo}
          onMapMenu={(agent, deskId, at) => {
            const found = mapMenuAt(state, agent, deskId);
            if (found?.kind === "agent") setAgentMenu({ agentId: found.agent.id, label: found.agent.label, mine: found.mine, pr: found.pr, ...at });
            else if (found) setDeskMenu({ desk: found.desk, at });
          }}
          onWalkFailed={() => {
            if (noPathTimer.current) clearTimeout(noPathTimer.current);
            setNoPathToast(true);
            noPathTimer.current = setTimeout(() => setNoPathToast(false), NO_PATH_TOAST_MS);
          }}
        />
        <div class="office-top" style={decorating ? undefined : { maxWidth: `${Math.min(topWidth(stageWidth, panelOpen), beside ? stageWidth - spot.right - spot.width - 24 : Infinity)}px` }}>
          {decor.draft ? (
            <DecorTitle draft={decor.draft} />
          ) : (
            <OfficeStatus name={state.me.name} online={state.players.size} peopleOpen={peopleOpen && !state.choosing} onTogglePeople={() => setPeopleOpen(!peopleOpen)} disabled={state.choosing} />
          )}
          {/* Um agente seu parado à sua espera: também dentro do app, porque a notificação do sistema pode estar desligada (#9). */}
          {[...state.attention].map(([agentId, kind]) => {
            const agent = state.agents.get(agentId);
            if (kind !== "waiting" || !agent || decorating) return null;
            return (
              <button key={agentId} type="button" class="notice agent-waiting" title={t("agent.alertBody")} onClick={() => openAgent(agentId)}>
                {t("agent.waiting", { name: agent.label })}
              </button>
            );
          })}
          {nameNotice && (
            <p class="notice" role="status">
              {nameNotice}
            </p>
          )}
          {notice && (
            <p class="notice" role="status">
              {localize(notice)}
            </p>
          )}
          {state.choosing && (
            <div class="notice choose-desk" role="status">
              <span>{t("office.choose")}</span>
              {/* Sem os menus durante a escolha, a saída fica aqui (#68). */}
              <PostIt paper="azul" size="pequeno" class="wf-botao" label={t("common.backToOffices")} hint={null} onClick={() => navigate("/")}>
                {t("common.backToOffices")}
              </PostIt>
            </div>
          )}
          {state.me.deskId === null && !state.choosing && !decorating && (
            <p class="notice" role="status">
              {t("office.noDesk")}
            </p>
          )}
          {/* O convite de uma reunião (#122): no modo Ocupado ou em foco ele espera a volta. */}
          {state.invite && !unreachable && !state.choosing && (
            <MeetingInvite
              name={state.invite.name}
              letIn={state.invite.letIn}
              onGo={() => {
                goTo({ room: state.invite!.room });
                state.dismissInvite();
              }}
              onDecline={() => {
                connection.current?.meeting({ type: "meetingDecline", room: state.invite!.room });
                state.dismissInvite();
              }}
            />
          )}
          {/* Avisos de reuniões marcadas (#124): no modo Ocupado esperam a volta, se a reunião ainda não acabou. */}
          {hasSchedule && state.scheduleAlerts.size > 0 && !busy && !state.choosing && (
            <ScheduleAlerts
              alerts={[...state.scheduleAlerts.values()].filter((alert) => !(alert.kind === "now" && myRoom === alert.meeting.room))}
              meId={state.me.id}
              now={scheduleNow}
              otherHostInRoom={(room) => {
                const active = state.meetings.get(room);
                // Com convite para ela, é a sua própria reunião, que um convidado começou antes de você.
                return active && active.hostId !== state.me!.id && !active.invited ? state.hostName(room) : null;
              }}
              onGo={(meeting) => {
                goTo({ room: meeting.room });
                state.dismissScheduleAlert(meeting.id);
              }}
              onDecline={(id) => {
                if (hasSchedule) connection.current?.schedule({ type: "scheduleDecline", id });
                state.dismissScheduleAlert(id);
              }}
              onDismiss={(id) => state.dismissScheduleAlert(id)}
            />
          )}
          {knockable !== null && state.isShut(knockable) && !busy && !state.choosing && !decorating && (
            <KnockBar hostName={state.hostName(knockable)} waiting={state.knocking === knockable} onKnock={() => connection.current?.meeting({ type: "knock", room: knockable })} />
          )}
          {hosted?.knocks && !unreachable && !state.choosing && (
            <KnockRequests people={hosted.knocks} onAnswer={(fromId, letIn) => connection.current?.meeting({ type: "knockAnswer", room: hosted.room, fromId, letIn })} />
          )}
          {(barMeeting || barBoard) && !state.choosing && !decorating && <MeetingBar meeting={barMeeting} onBoard={barBoard} />}
          {peopleOpen && !state.choosing && (
            <PeopleVoicePanel
              voice={hasVoice ? voice.controller : null}
              stateOf={(id) => state.players.get(id)?.voice}
              meId={state.me.id}
              rows={peopleRows(state)}
              meeting={hasRooms && office ? meetingNames(state, office.map, myRoom) : []}
              appearanceOf={(id) => appearanceOf(state.players.get(id) ?? { id })}
              showStatus={state.features.includes(FEATURE_STATUS)}
              onMessage={hasPrivateChat ? openPrivate : undefined}
              canNudge={(row) => canNudge(row, state.features)}
              onNudge={(row) => connection.current?.nudge(row.id)}
              invites={
                hosted && {
                  has: (id) => hosted.guests.includes(id),
                  onInvite: (toId) => connection.current?.meeting({ type: "meetingInvite", room: hosted.room, toId }),
                }
              }
              onEndMeeting={isAdmin && othersMeeting ? () => connection.current?.meeting({ type: "meetingEnd", room: othersMeeting.room }) : undefined}
              endMeetingLabel={othersMeeting && t("meeting.endOf", { name: state.hostName(othersMeeting.room) })}
              onPick={(personId) => {
                goTo({ personId });
                setPeopleOpen(false);
              }}
              admin={
                isAdmin && state.me
                  ? {
                      buttonsFor: (row) => adminButtons(state.me!, row, state.features),
                      onAction: onAdminAction,
                      bannedCount: banned === null ? null : banned.length,
                      onOpenBanned: () => {
                        setPeopleOpen(false);
                        setBannedOpen(true);
                      },
                    }
                  : undefined
              }
            />
          )}
          {systemPicks && screen.sharing && !decorating && <OwnShareNotice screen={screen} viewers={screen.share?.viewers ?? 0} />}
          {!beside && screenView}
        </div>
        {beside && screenView}
        {/* Escolhendo a mesa ao entrar (#68): ainda fora do escritório, sem menus, painéis nem chat. */}
        {!state.choosing && (
          <>
            {!decorating && (
              <CornerStack
                right={cornerRight(stageWidth, panelOpen)}
                ownOpen={ownOpen}
                onToggleOwn={() => {
                  setMenu(menuAfterStackClick(menu, "own"));
                  setOwnOpen(!ownOpen);
                }}
                onCustomize={() => {
                  setMenu(menuAfterStackClick(menu, "customize"));
                  returnToOffice.current = false;
                  setModal("customize");
                }}
                agentMenu={
                  <AgentMenu
                    open={menu === "agent"}
                    onToggle={() => setMenu(toggleMenu(menu, "agent"))}
                    onClose={() => {
                      if (menu !== null) uiSound.play("close");
                      setMenu(null);
                    }}
                  />
                }
                officeMenu={
                  <OfficeMenu
                    open={menu === "office"}
                    onToggle={() => setMenu(toggleMenu(menu, "office"))}
                    onClose={() => setMenu(null)}
                    desk={myDesk ?? null}
                    status={state.features.includes(FEATURE_STATUS) ? chosenStatus : null}
                    focus={focus}
                    onStatus={(next) => {
                      chooseStatus(next);
                      focusOfficeMenu();
                    }}
                    onFocus={(minutes) => {
                      chooseStatus("busy", focusUntil(minutes, Date.now()));
                      focusOfficeMenu();
                    }}
                    note={state.features.includes(FEATURE_STATUS_NOTE) ? state.myStatusNote : undefined}
                    onNote={() => {
                      uiSound.play("open");
                      setPeopleOpen(false);
                      setModal("note");
                    }}
                    deskBubble={state.features.includes(FEATURE_DESK_BUBBLE)}
                    onToggleDesk={() => {
                      if (!myDesk) return;
                      focusDesk.touched();
                      connection.current?.setDeskClosed(!myDesk.closed);
                    }}
                    onSchedule={
                      hasSchedule
                        ? () => {
                            uiSound.play("open");
                            setPeopleOpen(false);
                            setScheduleNow(Date.now());
                            setModal("schedule");
                            connection.current?.schedule({ type: "scheduleOpen" });
                          }
                        : undefined
                    }
                    onDecorate={
                      decor.allowed
                        ? () => {
                            uiSound.play("open");
                            setPeopleOpen(false);
                            setOwnOpen(false);
                            decor.open();
                          }
                        : undefined
                    }
                    onPause={() => {
                      uiSound.play("open");
                      setPeopleOpen(false);
                      setPause("main");
                    }}
                    onKeyboardChoice={() => {
                      returnToOffice.current = true;
                    }}
                  />
                }
              />
            )}
            {hasVoice && (
              <VoiceBar voice={voice.controller} focusing={focus !== null} left={voiceCenter} onMicSettings={bridge.voice.openMicSettings}>
                {hasScreen && (
                  <ScreenButton
                    state={shareButtonState({ live: screen.sharing, canShare, others: watchedScreen })}
                    onOpen={() => {
                      uiSound.play("open");
                      setMenu(null);
                      setPeopleOpen(false);
                      setModal("share");
                    }}
                  />
                )}
              </VoiceBar>
            )}
            {ownShown && (
              <OwnPanel
                onClose={closeOwn}
                onFocusChange={setOwnFocused}
                focusAgent={focusAgent}
                onViewing={onViewing}
                onAgentMenu={(target) => setAgentMenu({ ...target, mine: true, pr: state.prs.get(target.agentId) ?? null })}
                share={
                  hasShare && bridge.agents.share
                    ? {
                        myId: state.me.id,
                        infoOf: (agentId) => state.agents.get(agentId),
                        nameOf,
                        appearanceOf: (id) => appearanceOf(state.players.get(id) ?? { id }),
                        onShare: (agentId, userId, name, appearance) => bridge.agents.share?.(agentId, userId, name, appearance),
                      }
                    : undefined
                }
              />
            )}
            {deskAgents.length > 0 && (
              <DeskPanel
                ownerName={state.desks.get(zone!)?.ownerName ?? null}
                agents={deskAgents}
                watched={watched}
                blocked={isBlocked}
                handle={terminal}
                onSelect={(agentId) => {
                  setSelected(agentId);
                  setBlocked(null);
                }}
                onReady={startWatching}
                onRetry={() => setBlocked(null)}
                onClose={() => setDismissed(zone)}
                share={hasShare ? { myId: state.me.id, nameOf, onInput: (agentId, data) => remoteInput.push(agentId, data), ...(state.features.includes(FEATURE_AGENT_MOUSE) ? { onMouse: (agentId: string, mouse: TerminalMouse) => remoteMouse.push(agentId, mouse) } : {}), onFocusChange: setDeskFocused } : undefined}
              />
            )}
            <ChatBox
              messages={state.chat}
              myName={state.me.name}
              names={[...state.players.values()].map((player) => player.name)}
              onSend={(text) => {
                if (chatTab === "office") return connection.current?.chat(text) ?? false;
                if (chatTab === "room") return state.room !== null && (connection.current?.chat(text, state.room) ?? false);
                lastPrivate.current.set(chatTab, text);
                return connection.current?.privateChat(chatTab, text) ?? false;
              }}
              onTab={togglePeople}
              onOpen={() => setMenu(null)}
              onOpenChange={(isOpen) => {
                chatOpenRef.current = isOpen;
                if (isOpen) {
                  if (mentionTimer.current) clearTimeout(mentionTimer.current);
                  setMentionToast(null);
                }
              }}
              onTypingInput={(focused, draft) => typingSignal.current?.input(focused, draft, Date.now())}
              onReact={canSendReactions(state.features) ? sendReaction : undefined}
              privates={
                hasPrivateChat
                  ? {
                      conversations: state.privates,
                      room: roomChat,
                      open: openTabs,
                      active: chatTab,
                      onActivate: setActiveTab,
                      onCloseTab: closeTab,
                      nameOf: (id) => state.privateName(id),
                      isOnline: (id) => state.players.has(id),
                      onPick: openPrivate,
                      myId: state.me.id,
                      openNonce: chatOpenNonce,
                      restore: restoreDraft,
                    }
                  : undefined
              }
            />
          </>
        )}
        {roomControls && tvCard !== null && tvCard === myRoom && !busy && !decorating && !state.choosing && (
          <MeetingCard {...roomControls} rect={() => sceneNow()?.tvRect(tvCard) ?? null} onDismiss={closeTvCard} />
        )}
        {musicCard && !busy && !decorating && !state.choosing && (
          <MusicCard music={music} voice={voice.controller} scene={sceneNow} onSkip={(to, from) => connection.current?.skipMusic(to, from)} onClose={closeMusicCard} />
        )}
        {statsCard && !busy && !decorating && !state.choosing && (
          <StatsCard stats={stats} rect={() => sceneNow()?.statsRect(statsCard) ?? null} onAsk={askStats} onClose={closeStatsCard} />
        )}
        {decor.draft && (
          <DecorMode
            draft={decor.draft}
            scene={sceneNow}
            saving={decor.saving}
            keyboard={returnToOffice.current}
            onSave={() => decor.save()}
            onLeave={() => leaveDecor()}
          />
        )}
        {focus && !state.choosing && !decorating && (
          <FocusBar
            focus={focus}
            left={focusBarCenter(stageWidth, panelOpen, voiceCenter)}
            besideChat={focusBarBesideChat(stageWidth, panelOpen)}
            onEnd={() => endFocus(false)}
          />
        )}
        {!busy && !state.choosing && <ZoomNote zoom={zoom} left={voiceCenter} besideChat={zoomNoteBesideChat(stageWidth, panelOpen)} />}
        {!busy && <Toast toast={screenToast.toast} class="screen-toast" style={{ left: `${voiceCenter}px` }} />}
        {ready && (
          <DiscordAsk
            free={!busy && !decorating && !state.choosing && modal === null && pause === null && claimDeskId === null && decor.takenBy === null}
            right={cornerRight(stageWidth, panelOpen)}
            onFailed={showChatToast}
          />
        )}
        {/* Os avisos vão direto no body: em Ocupado (#106), ficariam à vista atrás da camada. */}
        {!busy && mentionToast && (
          <Aviso>{mentionToast}</Aviso>
        )}
        {!busy && noPathToast && !mentionToast && (
          <Aviso>{t("people.noPath")}</Aviso>
        )}
        {!busy && claimToast && !mentionToast && !noPathToast && (
          <Aviso>{claimToast}</Aviso>
        )}
        {!busy && adminToast && !mentionToast && !noPathToast && !claimToast && <Aviso>{adminToast}</Aviso>}
      </main>
      {agentMenu && (
        <AgentContextMenu
          key={`${agentMenu.agentId} ${agentMenu.x} ${agentMenu.y}`}
          target={agentMenu}
          canRename={state.features.includes(FEATURE_AGENT_RENAME)}
          onDone={showChatToast}
          onClose={() => setAgentMenu(null)}
        />
      )}
      {/* Quem deixa de ser admin perde o menu na hora. */}
      {deskMenu && isAdmin && (
        <DeskContextMenu
          key={`${deskMenu.desk.userId} ${deskMenu.at.x} ${deskMenu.at.y}`}
          desk={deskMenu.desk}
          at={deskMenu.at}
          onPick={(kind) => setAdminConfirm({ kind, id: deskMenu.desk.userId, name: deskMenu.desk.name, away: deskMenu.desk.away })}
          onClose={() => setDeskMenu(null)}
        />
      )}
      {busy && <BusyOverlay notice={notice ? localize(notice) : null} onBack={() => chooseStatus("available")} />}
      {modal === "computers" && <ComputersModal onClose={closeModal} />}
      {modal === "note" && (
        <StatusNoteField
          current={state.myStatusNote}
          onClose={closeModal}
          onSave={(note) => {
            noteKeeper.choose(note);
            sendNote(note);
          }}
        />
      )}
      {modal === "schedule" && hasSchedule && office && (
        <ScheduleModal
          rooms={office.map.rooms}
          mine={state.scheduledMine}
          busy={state.scheduledBusy}
          people={state.schedulePeople}
          meId={state.me.id}
          isAdmin={isAdmin}
          now={scheduleNow}
          reconnecting={reconnecting}
          onResult={(listener) => state.onScheduleResult(listener)}
          onCreate={(draft) => (hasSchedule ? (connection.current?.schedule({ type: "scheduleCreate", ...draft }) ?? false) : false)}
          onCancel={(id) => {
            if (hasSchedule) connection.current?.schedule({ type: "scheduleCancel", id });
          }}
          onDecline={(id) => {
            if (hasSchedule) connection.current?.schedule({ type: "scheduleDecline", id });
            state.dismissScheduleAlert(id);
          }}
          onClose={closeModal}
        />
      )}
      {modal === "board" && hasBoard && (
        <BoardModal
          board={boardState}
          meId={state.me.id}
          notice={boardNotice}
          onClose={closeModal}
        />
      )}
      {modal === "share" && canShare && sharePlace && (
        <ShareDialog
          bridge={bridge.screen}
          screen={screen}
          place={sharePlace}
          deskOpen={sharePlace.kind === "desk" && state.desks.get(sharePlace.id)?.closed !== true}
          onTaken={() => {
            closeModal();
            screenToast.show(screen.others ? t("screen.taken", { name: screen.others.name }) : t("screen.busy"));
          }}
          onClose={closeModal}
        />
      )}
      {modal === "screen" && screen.view === "playing" && <ScreenFull screen={screen} onClose={closeModal} />}
      {/* Rebaixada com a confirmação aberta: ela some junto com os botões. */}
      {adminConfirm !== null && isAdmin && (
        <ConfirmAdminModal
          kind={adminConfirm.kind}
          name={adminConfirm.name}
          away={adminConfirm.away}
          onClose={() => setAdminConfirm(null)}
          onConfirm={() => {
            const { kind, id } = adminConfirm;
            setAdminConfirm(null);
            // Banir muda a contagem de "Banidos (N)" do painel.
            runAdmin(kind === "kick" ? api.admin.kick(id) : api.admin.ban(id), kind === "ban" ? loadBanned : undefined);
          }}
        />
      )}
      {bannedOpen && isAdmin && (
        <BannedModal users={banned} error={bannedError} onRetry={loadBanned} onClose={() => setBannedOpen(false)} onUnban={(user) => runAdmin(api.admin.unban(user.id), loadBanned)} />
      )}
      {claimDeskId !== null && (
        <ClaimDeskModal
          onClose={() => setClaimDeskId(null)}
          onConfirm={() => {
            connection.current?.claimDesk(claimDeskId);
            setClaimDeskId(null);
          }}
        />
      )}
      {decor.takenBy && <DecorTakenModal name={decor.takenBy.name} onWait={() => {
        decor.wait();
        focusOfficeMenu();
      }} onTake={() => decor.take()} />}
      {leavingDecor && (
        <LeaveDecorModal
          onStay={() => setLeavingDecor(null)}
          onLeave={() => {
            decor.close();
            leavingDecor.after?.();
          }}
        />
      )}
      {modal === "customize" && (
        <CustomizeModal
          officeName={state.me.name}
          putOffice={async ({ appearance, name, deskStyle, robotStyle }) => {
            await api.setAppearance(appearance);
            // Escritório de antes do estilo da mesa (#63) responde 404: ignorado, como na entrada.
            if (deskStyle) await api.setDeskStyle(deskStyle).catch((error: unknown) => {
              if (!(error instanceof ApiError && error.status === 404)) throw error;
            });
            // Escritório de antes do estilo do robô (#75) responde 404: ignorado, como na entrada.
            if (robotStyle) await api.setRobotStyle(robotStyle).catch((error: unknown) => {
              if (!(error instanceof ApiError && error.status === 404)) throw error;
            });
            if (name !== state.me?.name) await api.setName(name);
          }}
          onClose={closeModal}
        />
      )}
      {pause !== null && (
        <PauseMenu
          view={pause}
          onViewChange={setPause}
          onClose={closePause}
          onAgentAlertsChange={(on) => void applyAgentAlerts(on)}
          onSharePrsChange={state.features.includes(FEATURE_AGENT_PR) ? applySharePrs : undefined}
          computers={computerCount > 1}
          onComputers={() => {
            uiSound.play("open");
            setPause(null);
            setModal("computers");
          }}
          onLeave={() => navigate("/")}
          voice={hasVoice ? voice : undefined}
          music={state.features.includes(FEATURE_MUSIC) && office && office.map.music.length > 0 ? music : undefined}
        />
      )}
    </div>
  );
}
