import { SCREEN } from "@workforces/protocol";
import type { SoundSource } from "./sound";

/** Com mais que isto na fila, o computador não dá conta: pula o quadro em vez de atrasar a imagem. */
const MAX_QUEUE = 2;
/** A tela parou: repete o último quadro, para o que ficou borrado no movimento assentar. */
const SETTLE_MS = 250;
const SETTLE_FRAMES = 4;
/** A internet de quem compartilha não acompanha: até um quarto da qualidade, e volta aos poucos. */
const MAX_CUT = 4;
const RAISE_AFTER_MS = 10_000;

/** O tamanho da imagem mandada: cabe no teto sem esticar, com medidas pares (o AV1 pede). */
export function fitScreen(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, SCREEN.maxWidth / width, SCREEN.maxHeight / height);
  const even = (size: number) => Math.max(2, Math.round((size * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

export interface FrameSource {
  /** null: a captura acabou (a janela fechou). */
  next(): Promise<VideoFrame | null>;
  stop(): void;
  /** A imagem ao vivo, para a cópia de quem compartilha. */
  stream: MediaStream;
  /** O som do computador, se a pessoa o marcou. */
  sound?: SoundSource;
}

export interface SenderDeps {
  send(key: boolean, timeMs: number, data: Uint8Array): void;
  /** O primeiro quadro chegou. */
  onFirst?(frame: VideoFrame): void;
  /** A captura acabou sozinha, ou não dá para comprimir. */
  onEnd(): void;
  now(): number;
  createEncoder?(init: VideoEncoderInit): VideoEncoder;
}

/** Comprime a tela capturada (#118). Só trabalha com alguém vendo. */
export class ScreenSender {
  private encoder: VideoEncoder | null = null;
  private size = { width: 0, height: 0 };
  /** O último quadro: a tela parada não manda outro, e quem chega precisa de um inteiro. */
  private last: VideoFrame | null = null;
  private bitrate: number = SCREEN.maxBitrate;
  private configured = 0;
  private active = false;
  private keyWanted = true;
  private cut = 1;
  private cutAt = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private lastTime = 0;
  private stopped = false;

  constructor(
    private readonly source: Pick<FrameSource, "next" | "stop">,
    private readonly deps: SenderDeps,
  ) {
    void this.run();
  }

  /** Alguém vendo, ou ninguém. */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    clearTimeout(this.settle);
    if (active) this.wantKey();
  }

  tune(bitrate: number, keyFrame: boolean): void {
    this.bitrate = bitrate;
    if (keyFrame) this.wantKey();
  }

  /** Um pedaço se perdeu no envio deste computador: menos qualidade, e um quadro inteiro. */
  behind(): void {
    this.cut = Math.min(MAX_CUT, this.cut * 2);
    this.cutAt = this.deps.now();
    this.wantKey();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.settle);
    this.source.stop();
    this.last?.close();
    this.last = null;
    if (this.encoder && this.encoder.state !== "closed") this.encoder.close();
    this.encoder = null;
  }

  private async run(): Promise<void> {
    while (!this.stopped) {
      const frame = await this.source.next().catch(() => null);
      if (this.stopped) return frame?.close();
      if (!frame) return this.finish();
      if (!this.last) this.deps.onFirst?.(frame);
      this.last?.close();
      this.last = frame;
      this.encodeLast();
      this.scheduleSettle(SETTLE_FRAMES);
    }
  }

  private finish(): void {
    if (this.stopped) return;
    this.stop();
    this.deps.onEnd();
  }

  private wantKey(): void {
    this.keyWanted = true;
    this.encodeLast();
  }

  private scheduleSettle(left: number): void {
    clearTimeout(this.settle);
    if (left === 0 || !this.active) return;
    this.settle = setTimeout(() => {
      this.encodeLast();
      this.scheduleSettle(left - 1);
    }, SETTLE_MS);
  }

  private encodeLast(): void {
    const { last } = this;
    if (!last || !this.active || this.stopped) return;
    // O pedido de quadro inteiro não se perde: fica para o próximo.
    if (this.encoder && this.encoder.encodeQueueSize > MAX_QUEUE) return this.keyWanted ? this.scheduleSettle(SETTLE_FRAMES) : undefined;
    try {
      this.configure(last);
      const now = this.deps.now();
      // O tempo sempre anda, também quando o quadro é o mesmo de antes.
      this.lastTime = Math.max(this.lastTime + 1, Math.round(now));
      const frame = new VideoFrame(last, { timestamp: this.lastTime * 1000 });
      try {
        this.encoder!.encode(frame, { keyFrame: this.keyWanted });
      } finally {
        frame.close();
      }
      this.keyWanted = false;
    } catch {
      this.finish();
    }
  }

  private configure(frame: VideoFrame): void {
    if (this.cut > 1 && this.deps.now() - this.cutAt >= RAISE_AFTER_MS) {
      this.cut /= 2;
      this.cutAt = this.deps.now();
    }
    const bitrate = Math.max(SCREEN.minBitrate, Math.round(this.bitrate / this.cut));
    const size = fitScreen(frame.displayWidth, frame.displayHeight);
    const resized = size.width !== this.size.width || size.height !== this.size.height;
    if (this.encoder && !resized && bitrate === this.configured) return;
    if (!this.encoder) {
      const init: VideoEncoderInit = {
        output: (chunk) => {
          if (this.stopped) return;
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          this.deps.send(chunk.type === "key", Math.round(chunk.timestamp / 1000), data);
        },
        error: () => this.finish(),
      };
      this.encoder = this.deps.createEncoder?.(init) ?? new VideoEncoder(init);
    }
    if (resized) this.keyWanted = true;
    this.size = size;
    this.configured = bitrate;
    this.encoder.configure({ codec: SCREEN.codec, ...size, bitrate, framerate: SCREEN.fps, latencyMode: "realtime", bitrateMode: "variable", contentHint: "text", hardwareAcceleration: "prefer-software" });
  }
}

/** O Chromium tem; os tipos do DOM ainda não. */
declare class MediaStreamTrackProcessor<T> {
  constructor(init: { track: MediaStreamTrack; maxBufferSize?: number });
  readonly readable: ReadableStream<T>;
}

function trackSource<T>(track: MediaStreamTrack, maxBufferSize: number): { next(): Promise<T | null>; stop(): void } {
  const reader = new MediaStreamTrackProcessor<T>({ track, maxBufferSize }).readable.getReader();
  return {
    next: async () => (await reader.read()).value ?? null,
    stop: () => {
      track.stop();
      void reader.cancel().catch(() => {});
    },
  };
}

/** Sem o som do próprio app: quem assiste ouviria a própria voz de volta. */
const COMPUTER_SOUND = { restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } as MediaTrackConstraints;
/** Pedaços de 10 ms: a folga cobre uma travada curta da página. */
const SOUND_BUFFERS = 20;

/** Pede a captura do que a pessoa acabou de escolher (`bridge.screen.choose`). */
export async function captureScreen(sound: boolean): Promise<FrameSource> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: SCREEN.fps }, width: { max: SCREEN.maxWidth }, height: { max: SCREEN.maxHeight } }, audio: sound && COMPUTER_SOUND });
  const [heard] = stream.getAudioTracks();
  const video = stream.getVideoTracks()[0]!;
  return { ...trackSource<VideoFrame>(video, 1), stream: new MediaStream([video]), ...(heard ? { sound: trackSource<AudioData>(heard, SOUND_BUFFERS) } : {}) };
}
