import { CLOSE_CODES, encodeVoiceDown, parseVoiceUp, VOICE } from "@workforces/protocol";
import type { WebSocket } from "ws";
import { MessageRate } from "./rate.js";
import type { World } from "./world.js";

/** Com mais que isto na fila de quem ouve, o pacote é descartado: voz atrasada não serve, e a fila só cresceria. */
const SLOW_LISTENER_BYTES = 32 * 1024;

/** Repassa a voz (#89) a quem pode ouvir. Nada é gravado, nem vai para o log. */
export class VoiceRelay {
  private readonly links = new Map<number, WebSocket>();
  /** Por pessoa, e não por conexão: reconectar não zera a cota. */
  private readonly rates = new Map<number, MessageRate>();

  constructor(
    private readonly world: World,
    private readonly now: () => number,
    /** Alguém falou e foi ouvido (#176): só isso, sem dizer quem. */
    private readonly heard: () => void = () => {},
  ) {}

  /** A conexão de voz da pessoa; a anterior, se houver, cai. */
  attach(userId: number, ws: WebSocket): void {
    this.drop(userId);
    this.links.set(userId, ws);
    ws.on("message", (data, isBinary) => {
      if (!isBinary) return ws.close(CLOSE_CODES.invalidMessage, "binary only");
      if (this.links.get(userId) === ws) this.speak(userId, data as Buffer);
    });
    ws.on("close", () => {
      if (this.links.get(userId) === ws) this.links.delete(userId);
    });
  }

  /** Derruba a voz da pessoa na hora (saiu, foi expulsa, a sessão acabou). */
  drop(userId: number): void {
    const ws = this.links.get(userId);
    if (!ws) return;
    this.links.delete(userId);
    ws.terminate();
  }

  private speak(userId: number, packet: Buffer): void {
    if (!this.rateOf(userId).allow() || parseVoiceUp(packet) === null) return;
    if (this.world.voiceOf(userId)?.mic !== true) return;
    let out: Uint8Array | null = null;
    for (const [listenerId, ws] of this.links) {
      if (ws.readyState !== ws.OPEN || ws.bufferedAmount > SLOW_LISTENER_BYTES) continue;
      if (this.world.voiceOf(listenerId)?.hearing !== true || !this.world.canHear(userId, listenerId)) continue;
      ws.send((out ??= encodeVoiceDown(userId, packet)));
    }
    if (out) this.heard();
  }

  private rateOf(userId: number): MessageRate {
    let rate = this.rates.get(userId);
    if (!rate) this.rates.set(userId, (rate = new MessageRate(VOICE.packetsPerSecond, 1000, this.now)));
    return rate;
  }
}
