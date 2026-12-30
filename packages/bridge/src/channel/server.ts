import { chmodSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { dirname } from "node:path";
import { AppToAgent, LOCAL_PROTOCOL_VERSION, parseJson, type AgentToApp, type LocalInfo, type LocalStart, type PastePart, type TerminalMouse } from "@workforces/protocol";
// Acima disto na fila, o app não está lendo: `send` descarta, e o espelho recomeça com quadro-chave.
import { MAX_BUFFERED_BYTES } from "../limits.js";

/** Quem conecta e não manda o `hello` neste prazo é derrubado. */
export const HELLO_TIMEOUT_MS = 5_000;
/** Maior linha aceita do app (a maior mensagem válida, o `start`, fica bem abaixo). */
export const MAX_LINE_BYTES = 64 * 1024;

export interface LocalChannelHandlers {
  onStart(start: LocalStart): void;
  onInput(data: string, paste?: PastePart): void;
  onWatch(on: boolean): void;
  /** O dono rolou ou clicou no painel (#170). */
  onMouse?(mouse: TerminalMouse): void;
  /** O dono viu o aviso no app (#72). */
  onSeen?(): void;
  /** O dono deixou um colega digitar, ou tirou (null) (#73). */
  onShare?(userId: number | null, name?: string): void;
  /** O dono deu outro nome ao agente (#83). */
  onRename?(label: string): void;
  /** O dono mandou encerrar o agente (#83). */
  onStop?(): void;
  /** O dono quer a cota da IA (#92); a resposta vai pelo `send`. */
  onReadQuota?(): void;
  info(): Omit<LocalInfo, "type">;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Socket Unix fora do Windows: a pasta é só deste usuário, ou o canal não abre. */
export function preparePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new Error(`the folder ${dir} doesn't belong to this user`);
  if ((stat.mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

/**
 * Servidor do canal local do invólucro: um cliente por vez (o app), uma mensagem JSON por linha.
 * Nada sai e nada entra antes do `hello`: no Windows, outros usuários só têm leitura num pipe,
 * então quem não pode escrever o `hello` não vê nada.
 */
export class LocalChannel {
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();
  private readonly helloTimeoutMs: number;
  private current: Socket | null = null;
  private started = false;
  private closed = false;

  constructor(
    private readonly path: string,
    private readonly handlers: LocalChannelHandlers,
    private readonly log: (message: string) => void,
    options: { helloTimeoutMs?: number } = {},
  ) {
    this.helloTimeoutMs = options.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
    this.server = createServer((socket) => this.accept(socket));
  }

  async listen(): Promise<void> {
    if (process.platform !== "win32") {
      preparePrivateDir(dirname(this.path));
      // Um socket Unix fica no disco depois que o processo morre: só ele é apagado. Outra coisa no caminho não é nossa.
      removeStaleSocket(this.path);
    }
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.path, () => {
        this.server.removeListener("error", reject);
        this.server.on("error", (error) => this.log(`local channel error: ${errorMessage(error)}`));
        resolve();
      });
    });
  }

  /** Escreve só para o cliente atual; false sem cliente ou com a fila cheia. */
  send(message: AgentToApp): boolean {
    const socket = this.current;
    if (!socket || socket.destroyed || socket.writableLength > MAX_BUFFERED_BYTES) return false;
    socket.write(`${JSON.stringify(message)}\n`);
    return true;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.current = null;
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: Socket): void {
    if (this.closed) {
      socket.destroy();
      return;
    }
    this.sockets.add(socket);
    let authenticated = false;
    let pending: Buffer = Buffer.alloc(0);
    const helloTimer = setTimeout(() => this.drop(socket, "connection without hello in time"), this.helloTimeoutMs);

    socket.on("data", (chunk: Buffer) => {
      pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
      for (let end = pending.indexOf(0x0a); end !== -1; end = pending.indexOf(0x0a)) {
        if (end > MAX_LINE_BYTES) return this.drop(socket, "line too long");
        const message = parseJson(AppToAgent, pending.subarray(0, end).toString("utf8"));
        pending = pending.subarray(end + 1);
        if (!message) return this.drop(socket, "invalid message");
        if (!authenticated) {
          if (message.type !== "hello") return this.drop(socket, `${message.type} before hello`);
          if (message.protocol !== LOCAL_PROTOCOL_VERSION) {
            clearTimeout(helloTimer);
            this.log(`local channel: hello on version ${message.protocol}; this bridge uses ${LOCAL_PROTOCOL_VERSION}; connection closed`);
            // Diz a versão desta ponte antes de fechar: o app de outra versão para de tentar este agente.
            socket.end(`${JSON.stringify({ type: "refused", reason: "protocol", protocol: LOCAL_PROTOCOL_VERSION })}
`);
            pending = Buffer.alloc(0);
            return;
          }
          authenticated = true;
          clearTimeout(helloTimer);
          this.adopt(socket);
        } else {
          this.handle(socket, message);
        }
        if (socket.destroyed) return;
      }
      if (pending.length > MAX_LINE_BYTES) this.drop(socket, "line too long");
    });

    socket.on("close", () => {
      clearTimeout(helloTimer);
      this.sockets.delete(socket);
      if (this.current !== socket) return;
      this.current = null;
      this.call("onWatch", () => this.handlers.onWatch(false));
    });

    socket.on("error", (error) => this.log(`error on a local channel connection: ${errorMessage(error)}`));
  }

  /** Um `hello` válido: este passa a ser o cliente atual, e o anterior cai. */
  private adopt(socket: Socket): void {
    const previous = this.current;
    this.current = socket;
    this.sendInfo();
    if (previous) {
      previous.destroy();
      this.call("onWatch", () => this.handlers.onWatch(false));
    }
  }

  private handle(socket: Socket, message: AppToAgent): void {
    if (socket !== this.current) return;
    switch (message.type) {
      case "hello":
        this.sendInfo();
        return;
      case "start":
        // As credenciais valem uma vez na vida do canal: outro cliente não troca o escritório depois.
        if (this.started) {
          this.log("repeated start on the local channel ignored");
          return;
        }
        this.started = true;
        this.call("onStart", () => this.handlers.onStart(message));
        this.sendInfo();
        return;
      case "watch":
      case "unwatch":
        this.call("onWatch", () => this.handlers.onWatch(message.type === "watch"));
        return;
      case "input":
        this.call("onInput", () => this.handlers.onInput(message.data, message.paste));
        return;
      case "mouse":
        this.call("onMouse", () => this.handlers.onMouse?.(message.mouse));
        return;
      case "share":
        this.call("onShare", () => this.handlers.onShare?.(message.userId, message.name));
        return;
      case "rename":
        this.call("onRename", () => this.handlers.onRename?.(message.label));
        this.sendInfo();
        return;
      case "stop":
        this.call("onStop", () => this.handlers.onStop?.());
        return;
      case "readQuota":
        this.call("onReadQuota", () => this.handlers.onReadQuota?.());
        return;
      case "seen":
        this.call("onSeen", () => this.handlers.onSeen?.());
        return;
    }
  }

  private sendInfo(): void {
    this.call("info", () => this.send({ type: "info", ...this.handlers.info() }));
  }

  private drop(socket: Socket, reason: string): void {
    this.log(`local channel: ${reason}; connection closed`);
    socket.destroy();
  }

  /** Um handler que lança não derruba o canal nem o invólucro. */
  private call(what: string, run: () => void): void {
    try {
      run();
    } catch (error) {
      this.log(`local channel error (${what}): ${errorMessage(error)}`);
    }
  }
}

/** Apaga o socket que sobrou de um processo morto; um arquivo comum, link ou pasta no caminho faz o `listen` falhar. */
export function removeStaleSocket(path: string): void {
  let stat;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!stat.isSocket()) throw new Error(`the channel path is taken by something that is not a socket: ${path}`);
  rmSync(path, { force: true });
}

