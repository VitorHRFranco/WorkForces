import { SCREEN } from "@workforces/protocol";

/** Com mais que isto por abrir, o computador ficou para trás: recomeça de um quadro inteiro. */
const MAX_QUEUE = 30;

export interface ReceiverDeps {
  draw(frame: VideoFrame): void;
  /** A imagem se perdeu: precisa de um quadro inteiro. */
  onBroken(): void;
  createDecoder?(init: VideoDecoderInit): VideoDecoder;
}

/** Abre a tela que chega (#118). Só começa num quadro inteiro. */
export class ScreenReceiver {
  private decoder: VideoDecoder | null = null;
  private waitingKey = true;

  constructor(private readonly deps: ReceiverDeps) {}

  push(key: boolean, timeMs: number, data: Uint8Array): void {
    if (this.waitingKey && !key) return;
    if (this.decoder && this.decoder.decodeQueueSize > MAX_QUEUE) return this.broken();
    try {
      this.decoder ??= this.create();
      this.waitingKey = false;
      this.decoder.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: timeMs * 1000, data }));
    } catch {
      this.broken();
    }
  }

  /** Outra tela, ou a mesma depois de uma pausa. */
  reset(): void {
    this.waitingKey = true;
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
    this.decoder = null;
  }

  private create(): VideoDecoder {
    const init: VideoDecoderInit = {
      output: (frame) => {
        this.deps.draw(frame);
        frame.close();
      },
      error: () => {
        if (this.decoder === decoder) this.broken();
      },
    };
    const decoder = this.deps.createDecoder?.(init) ?? new VideoDecoder(init);
    decoder.configure({ codec: SCREEN.codec, optimizeForLatency: true });
    return decoder;
  }

  private broken(): void {
    this.reset();
    this.deps.onBroken();
  }
}
