import { encodeVoiceUp, parseVoiceDown, type AppBridge } from "@workforces/protocol";

const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 15_000;

let nextId = 1;

/** A conexão da voz (#89): mora no processo principal, e religa sozinha enquanto a pessoa está no escritório. */
export class VoiceLink {
  private id: number | null = null;
  private ready = false;
  private seq = 0;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly voice: AppBridge["voice"],
    onPacket: (playerId: number, seq: number, opus: Uint8Array) => void,
  ) {
    this.unsubscribe = voice.onEvent((id, event) => {
      if (id !== this.id) return;
      if (event.type === "open") {
        this.ready = true;
        this.attempt = 0;
      } else if (event.type === "packet") {
        const packet = parseVoiceDown(event.data);
        if (packet) onPacket(packet.playerId, packet.seq, packet.opus);
      } else {
        this.id = null;
        this.ready = false;
        this.timer = setTimeout(() => this.connect(), Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** this.attempt++));
      }
    });
  }

  /** Liga; já ligada, não faz nada. */
  start(): void {
    if (this.id !== null) return;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    clearTimeout(this.timer);
    const id = this.id;
    this.id = null;
    this.ready = false;
    if (id !== null) this.voice.close(id);
  }

  dispose(): void {
    this.stop();
    this.unsubscribe();
  }

  /** false: sem conexão agora (o pacote se perde, voz atrasada não serve). */
  send(opus: Uint8Array): boolean {
    if (this.id === null || !this.ready) return false;
    this.voice.send(this.id, encodeVoiceUp(this.seq++, opus));
    return true;
  }

  private connect(): void {
    clearTimeout(this.timer);
    this.id = nextId++;
    this.voice.open(this.id);
  }
}
