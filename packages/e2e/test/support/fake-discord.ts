import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface FakeActivity {
  details?: string;
  state?: string;
  timestamps?: { start: number };
  assets?: { large_image?: string };
  buttons?: { label: string; url: string }[];
}

const frame = (op: number, data: unknown): Buffer => {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};

/**
 * Um Discord de mentira (#161): o canal local e o cumprimento, como no de verdade. Todo app dos testes aponta para um canal só
 * dele (`WF_E2E_DISCORD`): nenhum mexe no perfil de quem roda os testes.
 */
export class FakeDiscord {
  private readonly dir = process.platform === "win32" ? null : mkdtempSync(join(tmpdir(), "wf-discord-"));
  readonly path = this.dir === null ? `\\\\.\\pipe\\workforces-e2e-discord-${randomBytes(8).toString("hex")}` : join(this.dir, "discord-ipc-0");
  private server: Server | null = null;
  private readonly live = new Set<Socket>();
  /** Tudo o que chegou, em texto. */
  received = "";
  /** Quantas conversas começaram. */
  hellos = 0;
  /** O que o perfil mostra agora; null: nada. */
  activity: FakeActivity | null = null;

  get env(): Record<string, string> {
    return { WF_E2E_DISCORD: this.path };
  }

  /** Quantos apps estão conectados. */
  get connected(): number {
    return this.live.size;
  }

  async open(): Promise<void> {
    const server = createServer((socket) => this.serve(socket));
    this.server = server;
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(this.path, resolve));
  }

  /** Fecha o Discord: as conversas caem e o canal some. */
  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    for (const socket of this.live) socket.destroy();
    this.activity = null;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  async dispose(): Promise<void> {
    await this.close();
    if (this.dir !== null) rmSync(this.dir, { recursive: true, force: true });
  }

  private serve(socket: Socket): void {
    this.live.add(socket);
    let buffer: Buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("close", () => this.live.delete(socket));
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readUInt32LE(4)) {
        const end = 8 + buffer.readUInt32LE(4);
        const [op, text] = [buffer.readUInt32LE(0), buffer.toString("utf8", 8, end)];
        buffer = buffer.subarray(end);
        this.received += `${text}\n`;
        const data = JSON.parse(text) as { cmd?: string; nonce?: string; args?: { activity?: FakeActivity } };
        if (op === 0) {
          this.hellos++;
          socket.write(frame(1, { cmd: "DISPATCH", evt: "READY", data: { v: 1 } }));
        } else if (data.cmd === "SET_ACTIVITY") {
          this.activity = data.args?.activity ?? null;
          socket.write(frame(1, { cmd: data.cmd, nonce: data.nonce, evt: null, data: data.args?.activity ?? null }));
        }
      }
    });
  }
}
