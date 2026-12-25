import type { ForwardTarget } from "../state.js";
import type { CaptureChoice, CaptureGrant } from "./grant.js";
import type { Shown } from "./mirror.js";

export interface CaptureDeps {
  grant: CaptureGrant;
  socket: { open(id: number, target: ForwardTarget | null): void; send(id: number, packet: Uint8Array): void; close(id: number): void; closeAll(): void };
  /** A faixa por cima de tudo, enquanto a tela está no ar. */
  strip: { open(display: string | null): void; viewers(count: number): void; close(): void };
  /** Uma captura passou por fora da escolha: só recarregar a página a derruba. */
  reloadPage(): void;
  /** A página tem de soltar a captura. */
  stopPage(byPerson: boolean): void;
}

/** Entre a permissão e o pedido do que capturar passam milissegundos. */
const CLAIM_MS = 3_000;

/**
 * A tela no ar neste computador (#118). Quem decide é o processo principal: a faixa abre quando a captura é liberada, e
 * "Parar" corta o envio aqui, sem depender da página.
 */
export class ScreenCapture {
  private live = false;
  /** O que está no ar; null: nada. */
  shown: Shown | null = null;
  /** Muda a cada pedido e a cada fim: a escolha do sistema (Wayland) pode responder depois de tudo ter acabado. */
  private turn = 0;
  private unclaimed: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: CaptureDeps) {}

  /**
   * O Chromium pergunta se a página pode capturar. O `getUserMedia` antigo também captura a tela e pede a mesma permissão, mas
   * nunca chega ao `begin`, que abre a faixa: por isso a permissão tem de ser usada logo.
   */
  permit(): boolean {
    // Uma escolha nova não salva a captura de antes que passou por fora.
    if (this.unclaimed !== undefined || !this.deps.grant.permit()) return false;
    this.unclaimed = setTimeout(() => {
      this.unclaimed = undefined;
      this.deps.reloadPage();
    }, CLAIM_MS);
    return true;
  }

  /** A página pediu para capturar: só o que a pessoa acabou de escolher. */
  begin(): { choice: CaptureChoice; sound: boolean; turn: number } | null {
    const taken = this.deps.grant.take();
    if (taken === null) return null;
    clearTimeout(this.unclaimed);
    this.unclaimed = undefined;
    return { choice: taken.what, sound: taken.sound, turn: ++this.turn };
  }

  /** Pode liberar a captura? Daqui em diante a página manda imagem, com a faixa aberta. False: o pedido já não vale. */
  started(turn: number, shown: Shown): boolean {
    if (turn !== this.turn) return false;
    this.live = true;
    this.shown = shown;
    this.deps.strip.open(shown.display);
    return true;
  }

  open(id: number, target: ForwardTarget | null): void {
    this.deps.socket.open(id, target);
  }

  send(id: number, packet: Uint8Array): void {
    if (this.live) this.deps.socket.send(id, packet);
  }

  close(id: number): void {
    this.deps.socket.close(id);
  }

  viewers(count: number): void {
    if (this.live) this.deps.strip.viewers(count);
  }

  /** A página já parou sozinha: a conexão continua, para assistir aos outros. */
  ended(): void {
    this.over();
    this.deps.strip.close();
  }

  /** "Parar" na faixa (`byPerson`), a página recarregou, o escritório fechou: tudo cai agora. */
  stop(byPerson = false): void {
    const wasLive = this.live;
    this.over();
    this.deps.strip.close();
    this.deps.socket.closeAll();
    if (wasLive) this.deps.stopPage(byPerson);
  }

  private over(): void {
    this.live = false;
    this.shown = null;
    this.turn++;
    this.deps.grant.revoke();
  }
}
