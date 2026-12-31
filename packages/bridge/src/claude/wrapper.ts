import { spawn as spawnChild, type ChildProcess } from "node:child_process";
import nodePty from "@lydell/node-pty";
import type { AgentState, PastePart, TerminalMouse } from "@workforces/protocol";
import type { MaskPattern } from "../masking/mask.js";
import { Mirror, type MirrorMessage } from "../mirror/mirror.js";
import type { AgentLink, LinkEvents } from "../net/agent-connection.js";
import { cmdArguments, comspec, type ResolvedCommand } from "./resolve.js";

/** Quanto a IA tem para sair sozinha quando o dono a encerra (#83). */
const STOP_GRACE_MS = 3_000;
/** As marcas do bracketed paste (o programa as pede com CSI ?2004h). */
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/**
 * O que vai ao PTY para uma parte de colagem (#19): como o xterm faz, as quebras viram Enter (CR); com o bracketed paste
 * ligado (`wrapped`), a primeira parte abre a marca e a última a fecha, e o programa recebe a colagem inteira de uma vez.
 */
export function pasteBytes(data: string, part: PastePart, wrapped: boolean): string {
  const text = data.replace(/\r?\n/g, "\r");
  const begin = wrapped && (part === "whole" || part === "start") ? PASTE_START : "";
  const end = wrapped && (part === "whole" || part === "end") ? PASTE_END : "";
  return begin + text + end;
}

export interface WrapperIO {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
  stdout: NodeJS.WritableStream & { isTTY?: boolean; columns?: number; rows?: number };
  stderr: NodeJS.WritableStream;
}

/** Cria a conexão com o servidor para um agente. */
export type Connector = (size: { cols: number; rows: number }, events: LinkEvents) => AgentLink;

export interface PtyRunOptions {
  command: ResolvedCommand;
  cwd: string;
  env: NodeJS.ProcessEnv;
  io: WrapperIO;
  agentId: string;
  patterns: readonly MaskPattern[];
  /** Envia ao painel do app pelo canal local; devolve false se a mensagem foi descartada. */
  local: (message: MirrorMessage) => boolean;
  /** Log em arquivo da ponte; nunca escreve no terminal. */
  log?: (message: string) => void;
  /** O dono digitou no terminal (não conta o que o terminal manda sozinho) (#72). */
  onOwnerInput?: () => void;
  /** A saída do programa, para quem lê o estado que ele diz no terminal (#9). */
  onOutput?: (data: string) => void;
}

/**
 * O que o terminal manda sozinho, e não é o dono digitando: a janela ganhou ou perdeu o foco (CSI I / CSI O), e as respostas
 * às perguntas que o programa faz ao abrir (o tipo do terminal, a posição do cursor, os modos, o tamanho, as cores).
 */
const TERMINAL_REPORT = /^(?:\x1b\[(?:[IO]|[?>=]?[\d;]*c|\??\d+;\d+R|\??\d*n|\??[\d;]+\$y|\?\d+u|[\d;]+t)|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\))+$/;

export const isTerminalReport = (text: string): boolean => TERMINAL_REPORT.test(text);

/** A IA rodando num PTY. Até o `connect`, nada vai ao escritório. */
export interface PtySession {
  readonly exit: Promise<number>;
  /** Padrões de máscara extras (os do app): valem para a tela local e para o escritório, a partir da próxima foto. */
  addPatterns(patterns: readonly MaskPattern[]): void;
  /** Liga o espelho ao escritório; só a primeira chamada vale. */
  connect(connector: Connector, extraPatterns: readonly MaskPattern[]): void;
  /** Teclas vindas do painel do app (canal local). */
  input(data: string, paste?: PastePart): void;
  /**
   * Quem pode digitar rolou ou clicou no painel (#170): vai ao programa que pediu o mouse, ou mexe no histórico. Devolve se
   * o programa recebeu alguma coisa.
   */
  mouse(mouse: TerminalMouse): boolean;
  /** Liga ou desliga os quadros para o painel do app. */
  watchLocal(on: boolean): void;
  /** Um colega foi liberado para digitar (#73), ou deixou de ser: o ritmo dos quadros do escritório muda (#94). */
  setTypist(on: boolean): void;
  /** O programa diz no terminal se trabalha (#172). */
  setBusy(on: boolean): void;
  /** Encerra a IA a pedido do dono (#83); o `exit` sai em seguida. */
  stop(): void;
  size(): { cols: number; rows: number };
  state(): AgentState;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function shouldUsePty(io: { stdin: { isTTY?: boolean }; stdout: { isTTY?: boolean } }): boolean {
  return Boolean(io.stdin.isTTY && io.stdout.isTTY);
}

export function startPty(options: PtyRunOptions): PtySession {
  const { io, command } = options;
  let cols = io.stdout.columns || 80;
  let rows = io.stdout.rows || 24;
  const ptyOptions = {
    name: options.env.TERM ?? "xterm-256color",
    cols,
    rows,
    cwd: options.cwd,
    env: { ...options.env, WORKFORCES_AGENT_ID: options.agentId },
  };
  const child = command.viaCmd
    ? nodePty.spawn(comspec(options.env), cmdArguments(command), ptyOptions)
    : nodePty.spawn(command.file, command.args, ptyOptions);

  let link: AgentLink | null = null;
  let connected = false;
  let exited = false;
  /** A colagem em andamento vai entre as marcas (decidido na primeira parte dela). */
  let pasteWrapped = false;
  const mirror = new Mirror({
    cols,
    rows,
    patterns: options.patterns,
    send: (message) => link?.send(message) ?? false,
    ready: () => link?.ready() ?? true,
    local: options.local,
    onError: (error) => options.log?.(`mirror error: ${errorMessage(error)}`),
  });
  mirror.start();

  // Caminho rápido primeiro; o espelho só recebe uma cópia.
  child.onData((data) => {
    io.stdout.write(data);
    mirror.write(data);
    options.onOutput?.(data);
  });

  // Regra de entrada: o PTY só recebe o stdin local, a digitação e o mouse do painel do app, pelo canal local do mesmo usuário,
  // e os do colega que o dono liberou (`RemoteShare`).
  const onInput = (chunk: string | Buffer) => {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (!isTerminalReport(text)) {
      options.onOwnerInput?.();
      mirror.typed();
    }
    child.write(text);
  };
  if (io.stdin.isTTY) io.stdin.setRawMode?.(true);
  io.stdin.setEncoding("utf8");
  io.stdin.on("data", onInput);
  io.stdin.resume();

  const onResize = () => {
    try {
      const newCols = io.stdout.columns || cols;
      const newRows = io.stdout.rows || rows;
      child.resize(newCols, newRows);
      cols = newCols;
      rows = newRows;
      mirror.resize(newCols, newRows);
      link?.updateSize(newCols, newRows);
    } catch (error) {
      options.log?.(`error resizing the terminal: ${errorMessage(error)}`);
    }
  };
  io.stdout.on("resize", onResize);

  // Janela do terminal fechada por fora (no Windows o Node recebe SIGHUP quando o console fecha):
  // fecha a conexão primeiro, para o escritório tirar o agente na hora, e depois encerra a IA.
  const onHangup = () => shutDown("the terminal window was closed; shutting the agent down");
  const shutDown = (reason: string) => {
    options.log?.(reason);
    try {
      link?.close();
    } catch (error) {
      options.log?.(`error notifying the office: ${errorMessage(error)}`);
    }
    try {
      child.kill();
    } catch (error) {
      options.log?.(`error shutting the agent down: ${errorMessage(error)}`);
    }
  };
  process.on("SIGHUP", onHangup);

  const exit = new Promise<number>((resolve) => {
    child.onExit(({ exitCode }) => {
      exited = true;
      process.removeListener("SIGHUP", onHangup);
      try {
        io.stdout.removeListener("resize", onResize);
        io.stdin.removeListener("data", onInput);
        if (io.stdin.isTTY) io.stdin.setRawMode?.(false);
        io.stdin.pause();
      } catch (error) {
        options.log?.(`error restoring the terminal: ${errorMessage(error)}`);
      }
      try {
        mirror.stop();
        link?.close();
      } catch (error) {
        options.log?.(`error shutting down: ${errorMessage(error)}`);
      } finally {
        resolve(exitCode);
      }
    });
  });

  return {
    exit,
    addPatterns(patterns) {
      mirror.addPatterns(patterns);
    },
    connect(connector, extraPatterns) {
      if (connected || exited) return;
      connected = true;
      // Os padrões extras entram antes da conexão: nenhum quadro sai ao escritório sem eles.
      mirror.addPatterns(extraPatterns);
      try {
        link = connector({ cols, rows }, { onOpen: () => mirror.connectionOpened(), onViewers: (n) => mirror.setViewers(n) });
      } catch (error) {
        options.log?.(`couldn't connect to the office: ${errorMessage(error)}`);
        link = null;
      }
    },
    input(data, paste) {
      if (exited) return;
      try {
        mirror.typed();
        if (paste === undefined) {
          child.write(data);
          return;
        }
        // A decisão de pôr as marcas vale da primeira parte da colagem à última.
        if (paste === "whole" || paste === "start") pasteWrapped = mirror.bracketedPaste();
        child.write(pasteBytes(data, paste, pasteWrapped));
      } catch (error) {
        options.log?.(`error forwarding typing from the panel: ${errorMessage(error)}`);
      }
    },
    mouse(mouse) {
      if (exited) return false;
      try {
        const bytes = mirror.mouse(mouse);
        if (bytes === "") return false;
        // Um caractere por byte: a forma antiga do mouse passa de 127, e em UTF-8 viraria dois.
        child.write(Buffer.from(bytes, "latin1"));
        return true;
      } catch (error) {
        options.log?.(`error forwarding the mouse from the panel: ${errorMessage(error)}`);
        return false;
      }
    },
    stop() {
      if (exited) return;
      shutDown("the owner closed the agent in the app");
      // Fora do Windows, o `kill` é só um SIGHUP, que a IA pode ignorar.
      if (process.platform !== "win32") {
        setTimeout(() => {
          if (!exited) child.kill("SIGKILL");
        }, STOP_GRACE_MS).unref();
      }
    },
    watchLocal: (on) => mirror.setLocalWatching(on),
    setTypist: (on) => mirror.setTypist(on),
    setBusy: (on) => mirror.setBusy(on),
    size: () => ({ cols, rows }),
    state: () => mirror.state,
  };
}

/** Sem terminal (pipes, scripts): roda a IA direto, sem PTY e sem espelhar. */
export function runDirect(command: ResolvedCommand, cwd: string, env: NodeJS.ProcessEnv): Promise<number> {
  // Ctrl+C/Ctrl+Break: o filho recebe o sinal do console e decide; o invólucro só repassa o código dele.
  const ignoreSignal = (): void => {};
  process.on("SIGINT", ignoreSignal);
  process.on("SIGBREAK", ignoreSignal);
  const release = (): void => {
    process.removeListener("SIGINT", ignoreSignal);
    process.removeListener("SIGBREAK", ignoreSignal);
  };
  let child: ChildProcess;
  try {
    child = command.viaCmd
      ? spawnChild(comspec(env), [cmdArguments(command)], { cwd, env, stdio: "inherit", windowsVerbatimArguments: true })
      : spawnChild(command.file, command.args, { cwd, env, stdio: "inherit" });
  } catch (error) {
    release();
    throw error;
  }
  return new Promise((resolve) => {
    child.on("error", () => {
      release();
      resolve(127);
    });
    child.on("exit", (code, signal) => {
      release();
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}
