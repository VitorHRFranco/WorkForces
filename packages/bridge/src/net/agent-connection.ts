import { AGENT_PROTOCOL_VERSION, LIMITS, ServerToAgent, parseJson, type AgentHello, type AgentToServer, type TerminalMouse } from "@workforces/protocol";
import { FRAME_BACKLOG_BYTES } from "../limits.js";
import { BridgeSocket } from "./bridge-socket.js";

export { MAX_BUFFERED_BYTES, STABLE_CONNECTION_MS, ServerUrlError, bridgeSocketUrl } from "./bridge-socket.js";

export interface LinkEvents {
  onOpen(): void;
  onViewers(n: number): void;
}

export interface AgentConnectionHandlers extends LinkEvents {
  onFatal(message: string): void;
  /** O que o colega liberado digitou (#73); quem escreve no PTY confere a permissão antes (`RemoteShare`). */
  onRemoteInput?(userId: number, data: string): void;
  /** O colega liberado rolou ou clicou (#170); passa pela mesma conferência. */
  onRemoteMouse?(userId: number, mouse: TerminalMouse): void;
  /** O servidor revogou a permissão (#73). */
  onShareRevoked?(): void;
}

/** O que o invólucro enxerga da conexão. As únicas entradas ao PTY são o `remoteInput` (#73) e o `remoteMouse` (#170), que passam pela `ShareGate`. */
export interface AgentLink {
  send(message: AgentToServer): boolean;
  /** A fila de envio está curta o bastante para outra tela (#94)? */
  ready(): boolean;
  updateSize(cols: number, rows: number): void;
  close(): void;
}

export interface AgentConnectionOptions {
  url: string;
  token: string;
  anchor?: string | null;
  hello: Pick<AgentHello, "agentId" | "label" | "cols" | "rows" | "ai">;
  handlers: AgentConnectionHandlers;
  log: (message: string) => void;
  random?: () => number;
  stableMs?: number;
}

/** A conexão de um agente: manda hello, quadros, status e `shareChanged`; do servidor chegam `viewers`, `remoteInput`, `remoteMouse` e `shareRevoked`. */
export class AgentConnection implements AgentLink {
  private readonly socket: BridgeSocket;
  private hello: AgentConnectionOptions["hello"];

  constructor(options: AgentConnectionOptions) {
    this.hello = { ...options.hello };
    this.socket = new BridgeSocket({
      url: options.url,
      token: options.token,
      anchor: options.anchor,
      log: options.log,
      random: options.random,
      stableMs: options.stableMs,
      hello: () => ({
        type: "hello",
        protocol: AGENT_PROTOCOL_VERSION,
        kind: "agent",
        agentId: this.hello.agentId,
        label: this.hello.label,
        ...(this.hello.ai !== undefined ? { ai: this.hello.ai } : {}),
        cols: Math.max(1, Math.min(this.hello.cols, LIMITS.maxCols)),
        rows: Math.max(1, Math.min(this.hello.rows, LIMITS.maxRows)),
        canShare: true,
        canMouse: true,
      }),
      onOpen: () => options.handlers.onOpen(),
      onMessage: (text) => {
        const message = parseJson(ServerToAgent, text);
        if (!message) {
          options.log("invalid message from the server ignored");
          return;
        }
        if (message.type === "viewers") options.handlers.onViewers(message.n);
        else if (message.type === "remoteInput") options.handlers.onRemoteInput?.(message.userId, message.data);
        else if (message.type === "remoteMouse") options.handlers.onRemoteMouse?.(message.userId, message.mouse);
        else options.handlers.onShareRevoked?.();
      },
      onDrop: () => options.handlers.onViewers(0),
      onFatal: (message) => options.handlers.onFatal(message),
    });
  }

  start(): void {
    this.socket.start();
  }

  send(message: AgentToServer): boolean {
    return this.socket.send(message);
  }

  ready(): boolean {
    return this.socket.backlog() <= FRAME_BACKLOG_BYTES;
  }

  /** O nome novo vale já e nas próximas conexões (#83). */
  rename(label: string): void {
    this.hello = { ...this.hello, label };
    this.socket.send({ type: "renamed", label });
  }

  updateSize(cols: number, rows: number): void {
    this.hello = { ...this.hello, cols, rows };
  }

  close(): void {
    this.socket.close();
  }
}
