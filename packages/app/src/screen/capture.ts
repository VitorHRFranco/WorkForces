import type { ForwardTarget } from "../state.js";
import type { CaptureChoice, CaptureGrant } from "./grant.js";

export interface CaptureDeps {
  grant: CaptureGrant;
  socket: { open(id: number, target: ForwardTarget | null): void; send(id: number, packet: Uint8Array): void; close(id: number): void; closeAll(): void };
  /** A faixa por cima de tudo, enquanto a tela está no ar. */
  strip: { open(): void; viewers(count: number): void; close(): void };
  /** A página tem de soltar a captura. */
  stopPage(byPerson: boolean): void;
}

/**
 * A tela no ar neste computador (#118). Quem decide é o processo principal: a faixa abre quando a captura é liberada, e
 * "Parar" corta o envio aqui, sem depender da página.
 */
export class ScreenCapture {
  private live = false;

  constructor(private readonly deps: CaptureDeps) {}

  /** A página pediu para capturar: só o que a pessoa acabou de escolher. */
  begin(): CaptureChoice | null {
    return this.deps.grant.take();
  }

  /** A captura foi liberada: daqui em diante a página pode mandar imagem. */
  started(): void {
    this.live = true;
    this.deps.strip.open();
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
    this.live = false;
    this.deps.strip.close();
  }

  /** "Parar" na faixa (`byPerson`), a página recarregou, o escritório fechou: tudo cai agora. */
  stop(byPerson = false): void {
    const wasLive = this.live;
    this.live = false;
    this.deps.strip.close();
    this.deps.socket.closeAll();
    if (wasLive) this.deps.stopPage(byPerson);
  }
}
