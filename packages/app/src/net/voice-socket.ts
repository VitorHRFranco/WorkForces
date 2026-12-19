import { VOICE, type VoiceSocketEvent } from "@workforces/protocol";
import { WebSocket } from "ws";
import type { ForwardTarget } from "../state.js";
import { socketTls } from "./pinned.js";

const MAX_PAYLOAD_BYTES = 4 * 1024;
/** Cabeçalho do que a página manda (o número do pacote) mais o Opus. */
const MAX_UP_BYTES = 2 + VOICE.maxPacketBytes;
/** A rede parou: o que passar disto (uns 2 s de fala) é descartado em vez de chegar atrasado. */
const MAX_QUEUED_BYTES = 8 * 1024;
const NORMAL_CLOSE = 1000;

/** A conexão da voz (#89), separada da do escritório e com a mesma sessão e o mesmo certificado. Uma por vez. */
export class VoiceSocket {
  private current: { id: number; ws: WebSocket } | null = null;

  constructor(private readonly emit: (id: number, event: VoiceSocketEvent) => void) {}

  open(id: number, target: ForwardTarget | null): void {
    // Em silêncio: depois de recarregada, a página conta de novo do 1, e o fim da conexão velha derrubaria a nova.
    this.drop();
    if (target === null || target.session === null) return this.emit(id, { type: "close" });
    const ws = new WebSocket(`${new URL(target.url).origin.replace(/^http/, "ws")}/ws/voice`, {
      headers: { authorization: `Bearer ${target.session}` },
      maxPayload: MAX_PAYLOAD_BYTES,
      ...socketTls(target.anchor),
    });
    this.current = { id, ws };
    ws.on("open", () => {
      if (this.current?.ws === ws) this.emit(id, { type: "open" });
    });
    ws.on("message", (data, isBinary) => {
      if (isBinary && this.current?.ws === ws) this.emit(id, { type: "packet", data: new Uint8Array(data as Buffer) });
    });
    // O `ws` fecha em seguida, e é esse `close` que a página vê.
    ws.on("error", () => {});
    ws.on("close", () => {
      if (this.current?.ws !== ws) return;
      this.current = null;
      this.emit(id, { type: "close" });
    });
  }

  send(id: number, packet: Uint8Array): void {
    const ws = this.current?.id === id ? this.current.ws : null;
    if (ws?.readyState !== WebSocket.OPEN || packet.length > MAX_UP_BYTES || ws.bufferedAmount > MAX_QUEUED_BYTES) return;
    ws.send(packet);
  }

  close(id: number): void {
    if (this.current?.id === id) this.closeAll();
  }

  closeAll(): void {
    const id = this.drop();
    if (id !== null) this.emit(id, { type: "close" });
  }

  /** Solta a conexão de agora, sem avisar a página; devolve de quem era. */
  private drop(): number | null {
    const old = this.current;
    this.current = null;
    old?.ws.close(NORMAL_CLOSE);
    return old?.id ?? null;
  }
}
