import { CLOSE_CODES, FOCUS_MAX_MS, PROTOCOL_VERSION, ServerToClient, parseJson, type ClientToServer, type Direction, type Focus, type PlayerStatus, type PullRequest, type Reaction, type TerminalMouse, type VoiceState } from "@workforces/protocol";
import { SendBudget, type SendKind } from "./send-budget";

/** O que a conexão precisa de um socket; o app entrega um `IpcSocket`. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
}

export const SOCKET_OPEN = 1;

export type ConnectionStatus = "connecting" | "connected" | "reconnecting";

export interface OfficeConnectionHandlers {
  onMessage(message: ServerToClient): void;
  onStatus(status: ConnectionStatus): void;
  onEnd(reason: "unauthorized" | "replaced" | "outdated" | "origin" | "full" | "kicked" | "banned"): void;
}

export class OfficeConnection {
  private socket: SocketLike | null = null;
  private attempt = 0;
  private timer: number | undefined;
  private stableTimer: number | undefined;
  private stopped = false;
  /** Tentativa marcada de refazer um watch que o limite por segundo descartou. */
  private pendingWatch: number | undefined;
  private readonly budget = new SendBudget();

  constructor(
    private readonly handlers: OfficeConnectionHandlers,
    private readonly openSocket: () => SocketLike,
  ) {}

  start(): void {
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.stableTimer);
    window.clearTimeout(this.pendingWatch);
    this.socket?.close(1000);
  }

  /** Pede a tela do agente. Se o limite por segundo descartar o pedido, tenta de novo assim que abrir vaga. */
  watch(agentId: string): void {
    window.clearTimeout(this.pendingWatch);
    if (this.send({ type: "watch", agentId }) || this.socket?.readyState !== SOCKET_OPEN) return;
    // Sem isto, o painel ficaria em branco até sair e voltar à mesa. Com a conexão caída, o welcome refaz o watch.
    const wait = Math.max(0, this.budget.nextAllowedAt("watch", Date.now()) - Date.now());
    this.pendingWatch = window.setTimeout(() => this.watch(agentId), wait);
  }

  unwatch(): void {
    window.clearTimeout(this.pendingWatch);
    this.send({ type: "unwatch" });
  }

  /** Abre ou fecha a própria mesa; a resposta chega como `deskUpdated` (conta na mesma cota do watch). */
  setDeskClosed(closed: boolean): boolean {
    return this.send({ type: "setDeskClosed", closed });
  }

  move(x: number, y: number, dir: Direction, moving: boolean): boolean {
    return this.send({ type: "move", x, y, dir, moving });
  }

  /** false = não mandou (limite de mensagens por segundo); a caixa de chat avisa. */
  /** `room`: a mensagem é para essa sala (#78); só para um servidor que anunciou `FEATURE_ROOMS`. Sem ela, vai ao geral. */
  chat(text: string, room?: string): boolean {
    return this.send(room !== undefined ? { type: "chat", text, room } : { type: "chat", text });
  }

  /** Mensagem só para uma pessoa (#76). Só vai a um servidor que anunciou `FEATURE_PRIVATE_CHAT`: quem chama confere. */
  privateChat(toId: number, text: string): boolean {
    return this.send({ type: "privateChat", toId, text });
  }

  /** Cutuca uma pessoa (#107). Só vai a um servidor que anunciou `FEATURE_NUDGE`: quem chama confere. */
  /** O que se pede sobre uma reunião (#122) ou na porta dela (#123); só a um servidor que anunciou `FEATURE_MEETING` ou `FEATURE_KNOCK`. */
  meeting(message: Extract<ClientToServer, { type: `meeting${string}` | `knock${string}` }>): boolean {
    return this.send(message);
  }

  /** Reuniões marcadas (#124): só vai a um servidor que anunciou `FEATURE_SCHEDULE`. */
  schedule(message: Extract<ClientToServer, { type: `schedule${string}` }>): boolean {
    return this.send(message);
  }

  /** Quadro branco nas salas (#119): só vai a um servidor que anunciou `FEATURE_BOARD`. */
  board(message: Extract<ClientToServer, { type: `board${string}` }>): boolean {
    return this.send(message);
  }

  /** Tela compartilhada (#118): só vai a um servidor que anunciou `FEATURE_SCREEN`. */
  screen(message: Extract<ClientToServer, { type: `screen${string}` }>): boolean {
    return this.send(message);
  }

  /** A vez de decorar e a decoração nova (#127): só vai a um servidor que anunciou `FEATURE_DECOR`. */
  decor(message: Extract<ClientToServer, { type: `decor${string}` }>): boolean {
    return this.send(message);
  }

  /** Pede os números do escritório (#176): só vai a um servidor que anunciou `FEATURE_STATS`. */
  askStats(): boolean {
    return this.send({ type: "getStats" });
  }

  /** Passa a música do lounge para todos (#125): só vai a um servidor que anunciou `FEATURE_MUSIC`. */
  skipMusic(to: "next" | "previous", from: string): boolean {
    return this.send({ type: "musicSkip", to, from });
  }

  /** O PR do seu agente para os colegas (#120). Só vai a um servidor que anunciou `FEATURE_AGENT_PR`: quem chama confere. */
  setAgentPr(agentId: string, pr: PullRequest | null): boolean {
    return this.send({ type: "setAgentPr", agentId, pr });
  }

  nudge(toId: number): boolean {
    return this.send({ type: "nudge", toId });
  }

  /** Começou ou parou de digitar no chat (#57). Só vai a um servidor que anunciou `FEATURE_TYPING`: quem chama confere. */
  typing(active: boolean, room?: string): boolean {
    return this.send(room !== undefined ? { type: "typing", active, room } : { type: "typing", active });
  }

  /** Troca o próprio status (#60). Só vai a um servidor que anunciou `FEATURE_STATUS`: quem chama confere. */
  setStatus(status: PlayerStatus, focus?: Focus): void {
    // O servidor recebe quanto falta (#177): os relógios dos dois computadores podem não bater.
    const leftMs = focus && (focus.until === null ? null : Math.min(FOCUS_MAX_MS, Math.max(1, focus.until - Date.now())));
    this.send({ type: "setStatus", status, ...(leftMs === undefined ? {} : { focus: { leftMs } }) });
  }

  /** Conta o headset e o microfone (#89). Só para um servidor que anunciou `FEATURE_VOICE`. False: não saiu. */
  setVoice(state: VoiceState): boolean {
    return this.send({ type: "setVoice", state });
  }

  /** Escreve ou apaga (null) o recado (#77). Só para um servidor que anunciou `FEATURE_STATUS_NOTE`. */
  setStatusNote(note: string | null): void {
    this.send({ type: "setStatusNote", note });
  }

  /** Pede para ficar com uma mesa livre (#63). Só vai a um servidor que anunciou `FEATURE_CLAIM_DESK`: quem chama confere. */
  claimDesk(deskId: string): void {
    this.send({ type: "claimDesk", deskId });
  }

  /** Manda uma reação rápida (#59). Só vai a um servidor que anunciou `FEATURE_REACTIONS`: quem chama confere. */
  /** false: não saiu (reconectando ou cota local cheia). */
  react(reaction: Reaction): boolean {
    return this.send({ type: "react", reaction });
  }

  /** O colega liberado digita no agente que assiste (#73). Só para um servidor que anunciou `FEATURE_SHARE`: quem chama confere. */
  agentInput(agentId: string, data: string): boolean {
    return this.send({ type: "agentInput", agentId, data });
  }

  /** O colega liberado rola e clica no agente que assiste (#170). Só para um servidor que anunciou `FEATURE_AGENT_MOUSE`: quem chama confere. */
  agentMouse(agentId: string, mouse: TerminalMouse): boolean {
    return this.send({ type: "agentMouse", agentId, mouse });
  }

  private send(message: ClientToServer): boolean {
    if (this.socket?.readyState !== SOCKET_OPEN) return false;
    // Um watch descartado aqui é refeito pelo próprio watch(), quando abre vaga.
    const kind: SendKind =
      message.type === "move"
        ? "move"
        : message.type === "chat"
          ? "chat"
          : message.type === "agentInput"
            ? "input"
            : message.type === "agentMouse"
              ? "mouse"
              : message.type === "boardCursorMove"
                ? "cursor"
                : message.type.startsWith("board")
                  ? "board"
                  : "watch";
    if (!this.budget.allow(kind, Date.now())) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private connect(): void {
    const socket = this.openSocket();
    this.socket = socket;
    this.handlers.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    socket.onopen = () => {
      // A espera só volta ao início depois de uma conexão estável.
      this.stableTimer = window.setTimeout(() => (this.attempt = 0), 10_000);
      this.handlers.onStatus("connected");
    };
    socket.onmessage = (event) => {
      const text = String(event.data);
      // Lê só o envelope do welcome antes do esquema completo: um servidor de versão nova pode não validar no esquema antigo.
      try {
        const envelope: unknown = JSON.parse(text);
        if (typeof envelope === "object" && envelope !== null && "type" in envelope && envelope.type === "welcome" && "protocol" in envelope && envelope.protocol !== PROTOCOL_VERSION) {
          this.stop();
          this.handlers.onEnd("outdated");
          return;
        }
      } catch {
        // JSON inválido: o parseJson abaixo descarta.
      }
      const message = parseJson(ServerToClient, text);
      if (message) this.handlers.onMessage(message);
    };
    socket.onclose = (event) => {
      window.clearTimeout(this.stableTimer);
      if (this.stopped) return;
      if (event.code === CLOSE_CODES.unauthorized) return this.handlers.onEnd("unauthorized");
      if (event.code === CLOSE_CODES.replacedByNewTab) return this.handlers.onEnd("replaced");
      if (event.code === CLOSE_CODES.originNotAllowed) return this.handlers.onEnd("origin");
      // Sem mesa livre para quem chega (#68): religar não adianta.
      if (event.code === CLOSE_CODES.officeFull) return this.handlers.onEnd("full");
      // Um admin tirou a pessoa (#71): a sessão já não vale, e religar só daria no login.
      if (event.code === CLOSE_CODES.kicked) return this.handlers.onEnd("kicked");
      if (event.code === CLOSE_CODES.banned) return this.handlers.onEnd("banned");
      this.handlers.onStatus("reconnecting");
      const base = Math.min(30_000, 1_000 * 2 ** this.attempt++);
      const delay = base / 2 + Math.random() * (base / 2);
      this.timer = window.setTimeout(() => this.connect(), delay);
    };
  }
}
