import { parseScreen, SCREEN_MAX_MESSAGE, VOICE, type SideSocketEvent } from "@workforces/protocol";
import { WebSocket } from "ws";
import type { ForwardTarget } from "../state.js";
import { socketTls } from "./pinned.js";

const NORMAL_CLOSE = 1000;
/** De quanto em quanto tempo confere se a fila esvaziou, depois de um corte. */
const DRAIN_CHECK_MS = 250;

export interface SideSocketKind {
  path: string;
  maxPayload: number;
  /** O maior pacote que a página pode mandar. */
  maxUpBytes: number;
  /** A rede parou: o que passar disto na fila é descartado, em vez de chegar atrasado. */
  maxQueuedBytes: number;
  /**
   * Presente quando um pacote depende dos anteriores: depois de um descarte, nada sai até um que recomece, e a página
   * recebe "behind" quando a fila esvazia, para mandar esse pacote.
   */
  restarts?: (packet: Uint8Array) => boolean;
}

/** A voz (#89): 8 KB na fila são uns 2 s de fala. */
export const VOICE_LINK: SideSocketKind = { path: "/ws/voice", maxPayload: 4 * 1024, maxUpBytes: 2 + VOICE.maxPacketBytes, maxQueuedBytes: 8 * 1024 };
/** A tela compartilhada (#118): na fila cabem uns quadros inteiros. */
export const SCREEN_LINK: SideSocketKind = {
  path: "/ws/screen",
  maxPayload: SCREEN_MAX_MESSAGE,
  maxUpBytes: SCREEN_MAX_MESSAGE,
  maxQueuedBytes: 1024 * 1024,
  restarts: (packet) => parseScreen(packet)?.key === true,
};

/** Uma conexão a mais com o escritório, separada da principal e com a mesma sessão e o mesmo certificado. Uma por vez. */
export class SideSocket {
  private current: { id: number; ws: WebSocket; behind: boolean } | null = null;

  constructor(
    private readonly kind: SideSocketKind,
    private readonly emit: (id: number, event: SideSocketEvent) => void,
  ) {}

  open(id: number, target: ForwardTarget | null): void {
    // Em silêncio: depois de recarregada, a página conta de novo do 1, e o fim da conexão velha derrubaria a nova.
    this.drop();
    if (target === null || target.session === null) return this.emit(id, { type: "close" });
    const ws = new WebSocket(`${new URL(target.url).origin.replace(/^http/, "ws")}${this.kind.path}`, {
      headers: { authorization: `Bearer ${target.session}` },
      maxPayload: this.kind.maxPayload,
      ...socketTls(target.anchor),
    });
    this.current = { id, ws, behind: false };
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
    const link = this.current?.id === id ? this.current : null;
    if (link?.ws.readyState !== WebSocket.OPEN || packet.length > this.kind.maxUpBytes) return;
    const { restarts, maxQueuedBytes } = this.kind;
    if (link.behind && !restarts?.(packet)) return;
    if (link.ws.bufferedAmount > maxQueuedBytes) {
      if (restarts && !link.behind) this.waitDrain(link);
      return;
    }
    link.behind = false;
    link.ws.send(packet);
  }

  close(id: number): void {
    if (this.current?.id === id) this.closeAll();
  }

  closeAll(): void {
    const id = this.drop();
    if (id !== null) this.emit(id, { type: "close" });
  }

  private waitDrain(link: { id: number; ws: WebSocket; behind: boolean }): void {
    link.behind = true;
    const timer = setInterval(() => {
      if (this.current === link && link.ws.bufferedAmount > 0) return;
      clearInterval(timer);
      if (this.current === link) this.emit(link.id, { type: "behind" });
    }, DRAIN_CHECK_MS);
    timer.unref();
  }

  /** Solta a conexão de agora, sem avisar a página; devolve de quem era. */
  private drop(): number | null {
    const old = this.current;
    this.current = null;
    old?.ws.close(NORMAL_CLOSE);
    return old?.id ?? null;
  }
}
