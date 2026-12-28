import { randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";
import { posix } from "node:path";

/** O que vai para o perfil da pessoa no Discord (#161). Sem `state`, a segunda linha some. */
export interface DiscordActivity {
  details: string;
  state?: string;
  /** Desde quando, em segundos. */
  timestamps: { start: number };
  assets: { large_image: string; large_text: string };
  buttons: { label: string; url: string }[];
}

const OP = { hello: 0, message: 1, close: 2, ping: 3, pong: 4 } as const;
const HEADER_BYTES = 8;
/** As respostas do Discord têm poucos KB: acima disto, não é ele. */
const MAX_BYTES = 64 * 1024;
const TIMEOUT_MS = 5_000;
/** O Discord abre o canal com o primeiro número livre, um para cada Discord aberto. */
const SLOTS = 10;
/** Onde o Snap e o Flatpak põem o canal, dentro da pasta da sessão. */
const LINUX_DIRS = ["", "snap.discord", "app/com.discordapp.Discord", "app/com.discordapp.DiscordCanary", "app/com.discordapp.DiscordPTB", "app/dev.vencord.Vesktop"];

/** Os canais em que o Discord deste computador pode estar, na ordem em que vale tentar. */
export function discordPaths(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const slots = Array.from({ length: SLOTS }, (_, slot) => `discord-ipc-${slot}`);
  if (platform === "win32") return slots.map((name) => `\\\\?\\pipe\\${name}`);
  const base = env.XDG_RUNTIME_DIR || env.TMPDIR || env.TMP || env.TEMP || "/tmp";
  return LINUX_DIRS.flatMap((dir) => slots.map((name) => posix.join(base, dir, name)));
}

/** Uma mensagem do canal: a operação, o tamanho e o JSON. */
export function encodeFrame(op: number, data: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(data));
  const frame = Buffer.alloc(HEADER_BYTES + body.length);
  frame.writeUInt32LE(op, 0);
  frame.writeUInt32LE(body.length, 4);
  body.copy(frame, HEADER_BYTES);
  return frame;
}

/** Junta os pedaços que chegam em mensagens inteiras; lança erro com o que não é do protocolo. */
export class FrameReader {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): { op: number; data: any }[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: { op: number; data: any }[] = [];
    while (this.buffer.length >= HEADER_BYTES) {
      const length = this.buffer.readUInt32LE(4);
      if (length > MAX_BYTES) throw new Error("mensagem grande demais");
      const end = HEADER_BYTES + length;
      if (this.buffer.length < end) break;
      messages.push({ op: this.buffer.readUInt32LE(0), data: JSON.parse(this.buffer.toString("utf8", HEADER_BYTES, end)) });
      this.buffer = this.buffer.subarray(end);
    }
    return messages;
  }
}

/** Há um Discord aberto neste computador? Só abre o canal e fecha: não se apresenta nem manda nada. */
export async function discordOpen(paths: string[]): Promise<boolean> {
  for (const path of paths) {
    const found = await new Promise<boolean>((resolve) => {
      const socket = connect(path);
      const settle = (open: boolean): void => {
        clearTimeout(timer);
        socket.destroy();
        resolve(open);
      };
      const timer = setTimeout(() => settle(false), TIMEOUT_MS);
      socket.on("connect", () => settle(true));
      socket.on("error", () => settle(false));
    });
    if (found) return true;
  }
  return false;
}

export interface DiscordIpcDeps {
  clientId: string;
  paths: string[];
  /** Só o andamento e os códigos de erro, nunca o que foi mostrado. */
  log(message: string): void;
  /** A conversa já aberta acabou pelo lado do Discord. */
  onClose(): void;
  timeoutMs?: number;
}

const codeOf = (data: any): string => (typeof data?.code === "number" ? String(data.code) : "sem código");

/** Uma conversa com o Discord aberto neste computador, pelo canal local dele: sem internet, conta nem senha. */
export class DiscordIpc {
  private socket: Socket | null = null;
  private ready = false;
  private closed = false;
  /** Encerra a tentativa em andamento. */
  private giveUp: (() => void) | null = null;

  constructor(private readonly deps: DiscordIpcDeps) {}

  /** Acha o Discord e se apresenta; false se não há um, ou se ele recusar. */
  async connect(): Promise<boolean> {
    for (const path of this.deps.paths) {
      if (this.closed) return false;
      if (await this.tryPath(path)) return true;
    }
    return false;
  }

  /** Mostra no perfil; null limpa. Sem conversa aberta, nada acontece. */
  send(activity: DiscordActivity | null): void {
    if (!this.ready) return;
    this.socket?.write(encodeFrame(OP.message, { cmd: "SET_ACTIVITY", nonce: randomUUID(), args: { pid: process.pid, ...(activity ? { activity } : {}) } }));
  }

  close(): void {
    this.closed = true;
    this.ready = false;
    this.giveUp?.();
    this.socket?.end();
    this.socket = null;
  }

  private tryPath(path: string): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect(path);
      const reader = new FrameReader();
      const settle = (ok: boolean): void => {
        clearTimeout(timer);
        this.giveUp = null;
        if (ok) {
          this.socket = socket;
          this.ready = true;
          this.deps.log("conectado");
        } else socket.destroy();
        resolve(ok);
      };
      const timer = setTimeout(() => settle(false), this.deps.timeoutMs ?? TIMEOUT_MS);
      this.giveUp = () => settle(false);
      socket.on("connect", () => socket.write(encodeFrame(OP.hello, { v: 1, client_id: this.deps.clientId })));
      socket.on("error", () => {});
      socket.on("close", () => {
        if (this.socket === socket) {
          this.socket = null;
          this.ready = false;
          this.deps.onClose();
        } else settle(false);
      });
      socket.on("data", (chunk: Buffer) => {
        try {
          for (const { op, data } of reader.push(chunk)) {
            if (op === OP.ping) socket.write(encodeFrame(OP.pong, data));
            else if (op === OP.close) {
              this.deps.log(`o Discord fechou a conversa (${codeOf(data)})`);
              socket.destroy();
            } else if (op === OP.message && data?.evt === "ERROR") this.deps.log(`o Discord recusou (${codeOf(data.data)})`);
            else if (op === OP.message && data?.evt === "READY" && this.socket !== socket) settle(true);
          }
        } catch {
          this.deps.log("o Discord mandou algo que não dá para ler");
          socket.destroy();
        }
      });
    });
  }
}
