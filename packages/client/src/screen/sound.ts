import { SCREEN } from "@workforces/protocol";

/** Abaixo disto (−80 dB) nada está tocando no computador. */
const SILENCE = 0.0001;
/** O silêncio curto entre dois sons ainda vai, para o fim de um não ser cortado. */
const HOLD_MS = 500;
const CHANNELS = 2;

export interface SoundSource {
  /** null: a captura acabou. */
  next(): Promise<AudioData | null>;
  stop(): void;
}

export interface SoundDeps {
  send(seq: number, data: Uint8Array): void;
  createEncoder?(init: AudioEncoderInit): AudioEncoder;
}

/** Comprime o som do computador (#118). Só trabalha com alguém vendo e com algo tocando; se falha, a imagem segue sem ele. */
export class SoundSender {
  private encoder: AudioEncoder | null = null;
  private active = false;
  private stopped = false;
  private quietMs = Number.POSITIVE_INFINITY;
  private timestamp = 0;
  private seq = 0;

  constructor(
    private readonly source: SoundSource,
    private readonly deps: SoundDeps,
  ) {
    void this.run();
  }

  setActive(active: boolean): void {
    this.active = active;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.source.stop();
    if (this.encoder && this.encoder.state !== "closed") this.encoder.close();
    this.encoder = null;
  }

  private async run(): Promise<void> {
    while (!this.stopped) {
      const heard = await this.source.next().catch(() => null);
      if (!heard) return this.stop();
      try {
        if (this.active && !this.stopped) this.encode(heard);
      } catch {
        this.stop();
      } finally {
        heard.close();
      }
    }
  }

  private encode(heard: AudioData): void {
    const { numberOfFrames, numberOfChannels, sampleRate } = heard;
    const data = new Float32Array(numberOfFrames * CHANNELS);
    // Som de um canal só vai igual nos dois lados.
    for (let channel = 0; channel < CHANNELS; channel++) heard.copyTo(data.subarray(channel * numberOfFrames, (channel + 1) * numberOfFrames), { planeIndex: Math.min(channel, numberOfChannels - 1), format: "f32-planar" });
    const ms = (numberOfFrames / sampleRate) * 1000;
    this.quietMs = data.some((sample) => Math.abs(sample) >= SILENCE) ? 0 : this.quietMs + ms;
    if (this.quietMs > HOLD_MS) return;
    this.encoder ??= this.create(sampleRate);
    // O tempo é contado aqui, sem os buracos do silêncio.
    const chunk = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames, numberOfChannels: CHANNELS, timestamp: Math.round(this.timestamp * 1000), data });
    this.timestamp += ms;
    try {
      this.encoder.encode(chunk);
    } finally {
      chunk.close();
    }
  }

  private create(sampleRate: number): AudioEncoder {
    const init: AudioEncoderInit = {
      output: (chunk) => {
        if (this.stopped || !this.active) return;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.deps.send(this.seq++, data);
      },
      error: () => this.stop(),
    };
    const encoder = this.deps.createEncoder?.(init) ?? new AudioEncoder(init);
    encoder.configure({ codec: "opus", sampleRate, numberOfChannels: CHANNELS, bitrate: SCREEN.soundBitrate });
    return encoder;
  }
}
