import type { SoundPrefs } from "@workforces/protocol";

export type SoundRole = "door" | "bloop" | "open" | "close";
export type SoundFileRole = "door" | "bloop" | "open";

export interface SoundPlayOptions {
  /** Prévia nas Preferências: toca mesmo com os sons desligados. */
  preview?: boolean;
}

export interface SoundBufferLike {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

export interface SoundSourceLike {
  buffer: SoundBufferLike | null;
  readonly playbackRate: { value: number };
  connect(destination: unknown): unknown;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface SoundGainLike {
  readonly gain: { value: number };
  connect(destination: unknown): unknown;
}

export interface SoundContextLike {
  readonly state?: string;
  readonly destination: unknown;
  resume?(): Promise<void> | void;
  decodeAudioData(audioData: ArrayBuffer): Promise<SoundBufferLike>;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): SoundBufferLike;
  createBufferSource(): SoundSourceLike;
  createGain(): SoundGainLike;
}

export type AudioContextFactory = () => SoundContextLike | null;
export type AudioLoader = (path: string) => Promise<ArrayBuffer | null>;

export interface UiSoundOptions {
  now?: () => number;
  random?: () => number;
  /** Na página, o AudioContext só nasce ou retoma depois de um clique ou tecla. */
  requireGesture?: boolean;
}

export interface SoundHook {
  played(): SoundRole[];
  clear(): void;
}

const DEFAULT_VOLUME = 0.5;
/** Bloop: nunca mais de um a cada 1 s (#65). */
const BLOOP_COOLDOWN_MS = 1_000;
/** Variação de ±3% na velocidade do bloop a cada vez (#65). */
const BLOOP_VARIATION = 0.03;

function clampVolume(volume: number): number {
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_VOLUME;
}

/** Cria uma cópia invertida do buffer (o som de "fechar" é o de "abrir" ao contrário). */
function reverseBuffer(ctx: SoundContextLike, source: SoundBufferLike): SoundBufferLike {
  const reversed = ctx.createBuffer(source.numberOfChannels, source.length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const input = source.getChannelData(ch);
    const output = reversed.getChannelData(ch);
    const last = input.length - 1;
    for (let i = 0; i < input.length; i++) output[i] = input[last - i]!;
  }
  return reversed;
}

/**
 * Tocador de sons curtos de interface (#65).
 * Carrega cada arquivo uma vez de `sounds/<papel>.ogg`, inverte o buffer de "open" para "close",
 * ignora falhas sem lançar e para o som anterior do mesmo papel se tocar rápido demais.
 */
export class UiSound {
  private on = true;
  private volume = DEFAULT_VOLUME;
  private ctx: SoundContextLike | null = null;
  private ctxFailed = false;
  private unlocked: boolean;
  private lastBloopAt: number | null = null;
  private readonly now: () => number;
  private readonly random: () => number;
  /** O arquivo de cada papel, sem a extensão; sem escolha, o nome do papel (`sounds/door.ogg`). */
  private readonly files = new Map<SoundFileRole, string>();
  private readonly loading = new Map<string, Promise<SoundBufferLike | null>>();
  private readonly buffers = new Map<SoundRole, SoundBufferLike>();
  private readonly active = new Map<SoundRole, SoundSourceLike>();
  private readonly tokens = new Map<SoundRole, number>();
  private readonly history: SoundRole[] = [];

  constructor(
    private readonly ctxFactory: AudioContextFactory,
    private readonly load: AudioLoader,
    options: UiSoundOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? (() => Math.random());
    this.unlocked = options.requireGesture !== true;
  }

  setPrefs({ on, volume }: SoundPrefs): void {
    this.on = on;
    this.volume = clampVolume(volume);
  }

  /** Libera a criação/retomada do AudioContext após o primeiro clique ou tecla. */
  unlock(): void {
    this.unlocked = true;
    if (this.ctx?.state === "suspended") {
      try {
        void Promise.resolve(this.ctx.resume?.()).catch(() => {});
      } catch {
        // Ignora erro do backend de áudio.
      }
    }
  }

  /** Os papéis disparados desde o início (ou do último `clearPlayed`), para o hook de teste do E2E. */
  played(): SoundRole[] {
    return [...this.history];
  }

  clearPlayed(): void {
    this.history.length = 0;
  }

  /**
   * Ouve um arquivo e passa a usá-lo no papel (a prévia dos candidatos, #65): os sons de verdade tocam o último ouvido, e o
   * "close" vira o inverso do "open" escolhido.
   */
  preview(role: SoundFileRole, file: string): void {
    this.use(role, file);
    this.play(role, { preview: true });
  }

  /** Troca o arquivo do papel sem tocar. */
  use(role: SoundFileRole, file: string): void {
    if (this.fileOf(role) === file) return;
    this.files.set(role, file);
    this.buffers.delete(role);
    if (role === "open") this.buffers.delete("close");
  }

  private fileOf(role: SoundFileRole): string {
    return this.files.get(role) ?? role;
  }

  play(role: SoundRole, opts?: SoundPlayOptions): void {
    const preview = opts?.preview === true;
    if (!this.on && !preview) return;
    if (preview) this.unlock();
    if (!this.unlocked) return;

    if (role === "bloop" && !preview) {
      const t = this.now();
      if (this.lastBloopAt !== null && t - this.lastBloopAt < BLOOP_COOLDOWN_MS) return;
      this.lastBloopAt = t;
    }

    this.history.push(role);

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      try {
        void Promise.resolve(ctx.resume?.()).catch(() => {});
      } catch {
        // Ignora erro do backend de áudio.
      }
    }

    const token = (this.tokens.get(role) ?? 0) + 1;
    this.tokens.set(role, token);

    const cached = this.buffers.get(role);
    if (cached) {
      this.startBuffer(ctx, role, cached);
      return;
    }

    void this.resolveBuffer(ctx, role)
      .then((buffer) => {
        if (!buffer) return;
        if (this.tokens.get(role) !== token) return;
        if (!this.on && !preview) return;
        this.startBuffer(ctx, role, buffer);
      })
      .catch(() => {});
  }

  private ensureContext(): SoundContextLike | null {
    if (this.ctx) return this.ctx;
    if (this.ctxFailed) return null;
    try {
      this.ctx = this.ctxFactory();
      if (!this.ctx) this.ctxFailed = true;
    } catch {
      this.ctxFailed = true;
    }
    return this.ctx;
  }

  private loadFile(ctx: SoundContextLike, fileRole: SoundFileRole): Promise<SoundBufferLike | null> {
    const file = this.fileOf(fileRole);
    const pending = this.loading.get(file);
    const promise =
      pending ??
      (async (): Promise<SoundBufferLike | null> => {
        try {
          const data = await this.load(`sounds/${file}.ogg`);
          if (!data) return null;
          return await ctx.decodeAudioData(data);
        } catch {
          return null;
        }
      })();
    this.loading.set(file, promise);
    // Só vira o som do papel se ninguém trocou o arquivo enquanto carregava.
    return promise.then((decoded) => {
      if (decoded && this.fileOf(fileRole) === file) this.buffers.set(fileRole, decoded);
      return decoded;
    });
  }

  private async resolveBuffer(ctx: SoundContextLike, role: SoundRole): Promise<SoundBufferLike | null> {
    const existing = this.buffers.get(role);
    if (existing) return existing;
    const fileRole: SoundFileRole = role === "close" ? "open" : role;
    const base = await this.loadFile(ctx, fileRole);
    if (!base) return null;
    if (role !== "close") return base;
    const cachedClose = this.buffers.get("close");
    if (cachedClose) return cachedClose;
    const reversed = reverseBuffer(ctx, base);
    this.buffers.set("close", reversed);
    return reversed;
  }

  private startBuffer(ctx: SoundContextLike, role: SoundRole, buffer: SoundBufferLike): void {
    const previous = this.active.get(role);
    if (previous) {
      try {
        previous.stop();
      } catch {
        // Já terminou.
      }
    }
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (role === "bloop") source.playbackRate.value = 1 + (this.random() * 2 - 1) * BLOOP_VARIATION;
      const gain = ctx.createGain();
      gain.gain.value = this.volume;
      source.connect(gain);
      gain.connect(ctx.destination);
      this.active.set(role, source);
      source.start(0);
    } catch {
      // Ignora erro do backend de áudio.
    }
  }
}

type WindowWithSoundHook = Window & { __wfSounds?: SoundHook };

function browserAudioContext(): SoundContextLike | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  return new Ctor() as unknown as SoundContextLike;
}

async function browserLoad(path: string): Promise<ArrayBuffer | null> {
  if (typeof fetch !== "function") return null;
  const response = await fetch(`/${path}`);
  if (!response.ok) return null;
  return response.arrayBuffer();
}

/** Tocador compartilhado da página (#65): só cria ou retoma o AudioContext depois do primeiro gesto. */
export const uiSound = new UiSound(browserAudioContext, browserLoad, { requireGesture: typeof window !== "undefined" });
// Build de escolha (#65, Task 1): até a escolha, o candidato 1 de cada papel. Sai com os candidatos.
for (const role of ["door", "bloop", "open"] as const) uiSound.use(role, `${role}-1`);

if (typeof window !== "undefined") {
  const unlock = () => uiSound.unlock();
  window.addEventListener("pointerdown", unlock, { capture: true, passive: true });
  window.addEventListener("click", unlock, { capture: true, passive: true });
  window.addEventListener("keydown", unlock, { capture: true, passive: true });
  (window as WindowWithSoundHook).__wfSounds = {
    played: () => uiSound.played(),
    clear: () => uiSound.clearPlayed(),
  };
}
