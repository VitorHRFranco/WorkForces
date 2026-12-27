import type { MusicPlayer } from "./lounge-music";

type SinkContext = AudioContext & { setSinkId?(id: string): Promise<void> };

/** O que toca de fato, para os testes E2E: a faixa aberta, o segundo dela e o volume deste instante. */
export interface MusicHook {
  state(): { track: string | null; at: number; gain: number };
}

export interface OutputPlayer extends MusicPlayer {
  /** Null = a saída padrão do sistema. */
  setOutput(outputId: string | null): void;
  /** Um aparelho foi ligado ou desligado: a saída escolhida pode ter voltado, ou sumido. */
  devicesChanged(): void;
  state(): ReturnType<MusicHook["state"]>;
  close(): void;
}

/** Os pontos da curva de quem some. */
const FALL_POINTS = 33;

/**
 * De um volume até o silêncio, caindo mais no começo: o ouvido ouve uma descida por igual. Em linha reta, a música parece alta quase
 * até o fim e então some de repente.
 */
export function fallCurve(from: number): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: FALL_POINTS }, (_, index) => from * (1 - index / (FALL_POINTS - 1)) ** 2);
}

/**
 * Toca as músicas do lounge (#125). A página não pode abrir `app://` num `<audio>`: o arquivo vem por `fetch` e vira um `blob:`. Tocado
 * aos poucos, e não decodificado inteiro, que gastaria dezenas de MB por faixa.
 */
export class FilePlayer implements OutputPlayer {
  onEnded: (() => void) | null = null;
  private context: SinkContext | null = null;
  private gain: GainNode | null = null;
  private audio: HTMLAudioElement | null = null;
  private open: { id: string; url: string } | null = null;
  private outputId: string | null = null;
  /** Só o último pedido vale. */
  private token = 0;

  async play(id: string, at: number): Promise<boolean> {
    const token = ++this.token;
    try {
      const response = await fetch(`/music/${id}.ogg`);
      if (!response.ok) return false;
      const file = await response.blob();
      if (token !== this.token) return false;
      const { audio, context } = this.ensure();
      this.release();
      this.open = { id, url: URL.createObjectURL(file) };
      audio.src = this.open.url;
      audio.currentTime = at;
      await context.resume();
      await audio.play();
      return token === this.token;
    } catch {
      return false;
    }
  }

  ramp(gain: number, seconds: number): void {
    if (!this.context || !this.gain) return;
    const { gain: volume } = this.gain;
    const now = this.context.currentTime;
    const from = volume.value;
    volume.cancelScheduledValues(now);
    if (gain === 0 && seconds > 0) {
      volume.setValueCurveAtTime(fallCurve(from), now, seconds);
      return;
    }
    volume.setValueAtTime(from, now);
    volume.linearRampToValueAtTime(gain, now + seconds);
  }

  stop(): void {
    this.token++;
    if (!this.context) return;
    this.release();
    this.ramp(0, 0);
    // Fora do lounge o som não gasta nada.
    void this.context.suspend().catch(() => {});
  }

  position(): number | null {
    return this.open && this.audio ? this.audio.currentTime : null;
  }

  setOutput(outputId: string | null): void {
    this.outputId = outputId;
    const context = this.context;
    void context?.setSinkId?.(outputId ?? "").catch(() => context.setSinkId?.("").catch(() => {}));
  }

  devicesChanged(): void {
    if (this.outputId !== null) this.setOutput(this.outputId);
  }

  state(): ReturnType<MusicHook["state"]> {
    // Com o contexto parado, o `gain` do Chromium fica no último valor do sumiço, e não no zero pedido.
    return { track: this.open?.id ?? null, at: this.position() ?? 0, gain: (this.open && this.gain?.gain.value) ?? 0 };
  }

  close(): void {
    this.stop();
    void this.context?.close().catch(() => {});
    this.context = this.gain = this.audio = null;
  }

  private release(): void {
    if (!this.open || !this.audio) return;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    URL.revokeObjectURL(this.open.url);
    this.open = null;
  }

  private ensure(): { audio: HTMLAudioElement; context: SinkContext } {
    if (!this.context || !this.audio) {
      this.context = new AudioContext({ latencyHint: "playback" });
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(this.context.destination);
      this.audio = new Audio();
      this.audio.addEventListener("ended", () => this.onEnded?.());
      this.context.createMediaElementSource(this.audio).connect(this.gain);
      if (this.outputId !== null) this.setOutput(this.outputId);
    }
    return { audio: this.audio, context: this.context };
  }
}
