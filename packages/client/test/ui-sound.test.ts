import { describe, expect, it } from "vitest";
import { UiSound, type SoundBufferLike, type SoundContextLike, type SoundGainLike, type SoundSourceLike } from "../src/audio/ui-sound";

interface RecordedPlay {
  source: FakeSource;
  gain: FakeGain;
  buffer: SoundBufferLike | null;
  rate: number;
  volume: number;
  stopped: boolean;
}

class FakeBuffer implements SoundBufferLike {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(channels: number, length: number, sampleRate: number, initial?: number[][]) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: channels }, (_, ch) => (initial?.[ch] ? new Float32Array(initial[ch]) : new Float32Array(length)));
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel]!;
  }
}

class FakeGain implements SoundGainLike {
  readonly gain = { value: 1 };
  connectedTo: unknown = null;

  connect(destination: unknown): unknown {
    this.connectedTo = destination;
    return destination;
  }
}

class FakeSource implements SoundSourceLike {
  buffer: SoundBufferLike | null = null;
  readonly playbackRate = { value: 1 };
  connectedTo: FakeGain | null = null;
  started = false;
  stopped = false;

  constructor(private readonly onStart: (source: FakeSource) => void) {}

  connect(destination: unknown): unknown {
    this.connectedTo = destination as FakeGain;
    return destination;
  }

  start(): void {
    this.started = true;
    this.onStart(this);
  }

  stop(): void {
    this.stopped = true;
  }
}

class FakeAudioContext implements SoundContextLike {
  state = "running";
  readonly destination = { kind: "destination" };
  readonly plays: RecordedPlay[] = [];
  resumed = 0;

  resume(): Promise<void> {
    this.resumed++;
    this.state = "running";
    return Promise.resolve();
  }

  async decodeAudioData(audioData: ArrayBuffer): Promise<SoundBufferLike> {
    const view = new Float32Array(audioData);
    return new FakeBuffer(1, view.length, 44_100, [Array.from(view)]);
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): SoundBufferLike {
    return new FakeBuffer(numberOfChannels, length, sampleRate);
  }

  createBufferSource(): SoundSourceLike {
    return new FakeSource((source) => {
      const gain = source.connectedTo!;
      this.plays.push({
        source,
        gain,
        buffer: source.buffer,
        rate: source.playbackRate.value,
        volume: gain.gain.value,
        get stopped() {
          return source.stopped;
        },
      });
    });
  }

  createGain(): SoundGainLike {
    return new FakeGain();
  }
}

const sampleBytes = (samples: number[]): ArrayBuffer => new Float32Array(samples).buffer.slice(0);
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("UiSound (#65)", () => {
  it("desligado não toca nada, mas preview toca com o volume configurado", async () => {
    const ctx = new FakeAudioContext();
    const sound = new UiSound(
      () => ctx,
      async () => sampleBytes([0.25, 0.5]),
    );
    sound.setPrefs({ on: false, volume: 0.7 });

    sound.play("door");
    await flush();
    expect(ctx.plays).toHaveLength(0);
    expect(sound.played()).toEqual([]);

    sound.play("door", { preview: true });
    await flush();
    expect(ctx.plays).toHaveLength(1);
    expect(ctx.plays[0]!.volume).toBeCloseTo(0.7);
    expect(sound.played()).toEqual(["door"]);
  });

  it("arquivo que falha ao carregar não lança e só tenta carregar uma vez", async () => {
    const ctx = new FakeAudioContext();
    let loads = 0;
    const sound = new UiSound(
      () => ctx,
      async () => {
        loads++;
        throw new Error("404");
      },
    );

    expect(() => sound.play("door")).not.toThrow();
    await flush();
    expect(() => sound.play("door")).not.toThrow();
    await flush();
    expect(loads).toBe(1);
    expect(ctx.plays).toHaveLength(0);
  });

  it("\"close\" carrega o buffer de \"open\" uma vez só e toca invertido", async () => {
    const ctx = new FakeAudioContext();
    const loaded: string[] = [];
    const sound = new UiSound(
      () => ctx,
      async (path) => {
        loaded.push(path);
        return sampleBytes([0.1, 0.2, 0.3, 0.4]);
      },
    );

    sound.play("close");
    await flush();
    sound.play("open");
    await flush();

    expect(loaded).toEqual(["sounds/open.ogg"]);
    expect(ctx.plays).toHaveLength(2);
    expect(Array.from(ctx.plays[0]!.buffer!.getChannelData(0))).toEqual(Array.from(new Float32Array([0.4, 0.3, 0.2, 0.1])));
    expect(Array.from(ctx.plays[1]!.buffer!.getChannelData(0))).toEqual(Array.from(new Float32Array([0.1, 0.2, 0.3, 0.4])));
  });

  it("candidato: preview(papel, arquivo) toca esse arquivo e o torna o som do papel; o close segue o open escolhido", async () => {
    const ctx = new FakeAudioContext();
    const loaded: string[] = [];
    const sound = new UiSound(
      () => ctx,
      async (path) => {
        loaded.push(path);
        return sampleBytes(path.includes("open-2") ? [0.9, 0.8] : [0.1, 0.2]);
      },
    );
    sound.setPrefs({ on: false, volume: 0.5 });
    sound.preview("open", "open-2");
    await flush();
    expect(loaded).toEqual(["sounds/open-2.ogg"]);
    expect(Array.from(ctx.plays[0]!.buffer!.getChannelData(0))).toEqual(Array.from(new Float32Array([0.9, 0.8])));

    sound.setPrefs({ on: true, volume: 0.5 });
    sound.play("close");
    await flush();
    expect(Array.from(ctx.plays[1]!.buffer!.getChannelData(0))).toEqual(Array.from(new Float32Array([0.8, 0.9])));

    sound.preview("open", "open-1");
    await flush();
    sound.play("close");
    await flush();
    expect(loaded).toEqual(["sounds/open-2.ogg", "sounds/open-1.ogg"]);
    expect(Array.from(ctx.plays[3]!.buffer!.getChannelData(0))).toEqual(Array.from(new Float32Array([0.2, 0.1])));
  });

  it("abrir 5 vezes rápido para o anterior do mesmo papel", async () => {
    const ctx = new FakeAudioContext();
    const sound = new UiSound(
      () => ctx,
      async () => sampleBytes([0.5, 0.25]),
    );

    // Aquece o cache para as 5 chamadas rápidas dispararem em sequência imediata.
    sound.play("open");
    await flush();
    ctx.plays.length = 0;

    for (let i = 0; i < 5; i++) sound.play("open");

    expect(ctx.plays).toHaveLength(5);
    for (let i = 0; i < 4; i++) expect(ctx.plays[i]!.stopped).toBe(true);
    expect(ctx.plays[4]!.stopped).toBe(false);
  });

  it("bloop respeita o limite de 1 s e varia a velocidade em ±3%", async () => {
    let now = 0;
    const randoms = [0, 1];
    let idx = 0;
    const ctx = new FakeAudioContext();
    const sound = new UiSound(
      () => ctx,
      async () => sampleBytes([0.5]),
      { now: () => now, random: () => randoms[idx++] ?? 0.5 },
    );

    sound.play("bloop");
    now = 500;
    sound.play("bloop");
    await flush();
    expect(ctx.plays).toHaveLength(1);
    expect(ctx.plays[0]!.rate).toBeCloseTo(0.97);

    now = 1_000;
    sound.play("bloop");
    await flush();
    expect(ctx.plays).toHaveLength(2);
    expect(ctx.plays[1]!.rate).toBeCloseTo(1.03);
  });

  it("com requireGesture não cria AudioContext antes do primeiro gesto", async () => {
    let created = 0;
    const ctx = new FakeAudioContext();
    const sound = new UiSound(
      () => {
        created++;
        return ctx;
      },
      async () => sampleBytes([0.5]),
      { requireGesture: true },
    );

    sound.play("door");
    await flush();
    expect(created).toBe(0);
    expect(ctx.plays).toHaveLength(0);

    sound.unlock();
    sound.play("door");
    await flush();
    expect(created).toBe(1);
    expect(ctx.plays).toHaveLength(1);
    expect(ctx.plays[0]!.volume).toBeCloseTo(0.5);
  });
});
