import { DEFAULT_MUSIC, LOUNGE_TRACKS, trackAt, type LoungeTrack, type MusicState, type SoundPrefs } from "@workforces/protocol";

/** As rampas, em segundos: entrar, sair, calar (mutar, Ocupado, desligar), trocar de faixa e mexer no volume. */
const RISE_S = 1.5;
const LEAVE_S = 2.5;
const HUSH_S = 0.3;
const SWAP_S = 0.5;
const VOLUME_S = 0.05;
/** Com gente falando, um quarto do volume, até este tempo depois da última fala. */
const DUCK = 0.25;
const SPOKE_MS = 1_000;
/** Mais longe que isto do ponto de agora (o computador dormiu, por exemplo), a faixa recomeça no lugar certo. */
const DRIFT_S = 3;
/** Um arquivo que não abriu, ou que não anda, espera isto para tentar de novo. */
const RETRY_MS = 30_000;

export interface MusicPlayer {
  /** Abre a faixa neste segundo, ainda no volume em que o som está. False: não abriu, ou outro pedido tomou o lugar deste. */
  play(id: string, at: number): Promise<boolean>;
  ramp(gain: number, seconds: number): void;
  stop(): void;
  /** O segundo da faixa aberta; null se não há nenhuma. */
  position(): number | null;
  onEnded: (() => void) | null;
}

export interface MusicScene {
  /** No lounge, onde ela toca. */
  inside: boolean;
  /** Alguém que a pessoa ouve está falando, ou ela mesma. */
  speaking: boolean;
  /** Todos mutados, modo Ocupado ou janela escondida. */
  quiet: boolean;
}

interface Place {
  index: number;
  at: number;
}

/**
 * As regras da música do lounge (#125): quando ela entra, some, abaixa e troca de faixa. O servidor só diz qual é a faixa e em que ponto
 * está; daí em diante a conta é daqui. Não sabe de mapa nem de áudio.
 */
export class LoungeMusic {
  private scene: MusicScene = { inside: false, speaking: false, quiet: false };
  private prefs: SoundPrefs = DEFAULT_MUSIC;
  /** Onde a música estava em `since`; null: sem música. */
  private place: Place | null = null;
  private since = 0;
  /** `opening`: o arquivo está abrindo. `fading`: a música some, e `then` é o que vem depois. */
  private phase: "idle" | "opening" | "playing" | "fading" = "idle";
  private then: "stop" | "swap" = "stop";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fadeEnds = 0;
  /** A faixa aberta, ou abrindo. */
  private track = -1;
  /** O segundo em que ela abriu, e quando. */
  private from = 0;
  private openedAt = 0;
  private gain = 0;
  private spokeAt = Number.NEGATIVE_INFINITY;
  private ducked = false;
  private failed: { track: number; at: number } | null = null;
  /** Só a última abertura vale. */
  private token = 0;
  private disposed = false;

  constructor(private readonly player: MusicPlayer) {
    player.onEnded = () => this.ended();
  }

  /** Do `welcome` e do `musicChanged`; null num servidor sem música. */
  sync(state: MusicState | null): void {
    const index = state ? LOUNGE_TRACKS.findIndex(({ id }) => id === state.track) : -1;
    this.place = state && index !== -1 ? trackAt(LOUNGE_TRACKS, { index, at: state.at }, 0) : null;
    this.since = Date.now();
    this.refresh();
  }

  /** O que toca no lounge agora, para o cartão; não depende de a pessoa estar ouvindo. */
  now(): { track: LoungeTrack; at: number } | null {
    const due = this.due();
    return due && { track: LOUNGE_TRACKS[due.index]!, at: due.at };
  }

  /** A cada 100 ms, e a cada mudança. */
  update(scene: MusicScene): void {
    if (scene.speaking) this.spokeAt = Date.now();
    // Quem sai e volta tenta de novo o arquivo que não abriu.
    if (!scene.inside) this.failed = null;
    this.scene = scene;
    this.refresh();
  }

  setPrefs(prefs: SoundPrefs): void {
    this.prefs = prefs;
    this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    this.halt();
  }

  private due(): Place | null {
    return this.place && trackAt(LOUNGE_TRACKS, this.place, (Date.now() - this.since) / 1000);
  }

  private get audible(): boolean {
    return this.place !== null && this.scene.inside && !this.scene.quiet && this.prefs.on;
  }

  /** Leva o som ao que o momento pede. */
  private refresh(): void {
    if (this.disposed) return;
    const due = this.due();
    if (!this.audible || !due) return this.silence(this.place && this.prefs.on && !this.scene.quiet ? LEAVE_S : HUSH_S);
    if (this.phase === "idle") return this.canOpen(due.index) ? this.open(due, RISE_S) : undefined;
    // A troca já vai abrir a faixa de agora.
    if (this.phase === "fading" && this.then === "swap") return;
    const off = this.offBy(due);
    // Trocaram de faixa antes de o arquivo desta abrir.
    if (this.phase === "opening") return off > DRIFT_S ? this.open(due, RISE_S) : undefined;
    if (off > DRIFT_S && this.track === due.index && Date.now() - this.openedAt < RETRY_MS) return this.fail(due.index);
    if (off > DRIFT_S) return this.fade("swap", HUSH_S);
    this.settle(this.phase === "fading" ? RISE_S : null);
  }

  /** A quantos segundos do ponto de agora está o que toca, ou o que vai tocar. */
  private offBy(due: Place): number {
    const before = (index: number) => LOUNGE_TRACKS.slice(0, index).reduce((sum, { seconds }) => sum + seconds, 0);
    const at = this.phase === "opening" ? this.from + (Date.now() - this.openedAt) / 1000 : (this.player.position() ?? 0);
    const gap = Math.abs(before(due.index) + due.at - before(this.track) - at);
    return Math.min(gap, before(LOUNGE_TRACKS.length) - gap);
  }

  /** Leva o volume ao certo; `rise` é o tempo de quem começa ou volta, null se ela já tocava. */
  private settle(rise: number | null): void {
    const ducked = Date.now() - this.spokeAt < SPOKE_MS;
    const gain = this.prefs.volume * (ducked ? DUCK : 1);
    const seconds = rise ?? (ducked === this.ducked ? VOLUME_S : ducked ? HUSH_S : RISE_S);
    if (this.phase === "fading") clearTimeout(this.timer);
    this.phase = "playing";
    this.ducked = ducked;
    if (rise === null && gain === this.gain) return;
    this.gain = gain;
    this.player.ramp(gain, seconds);
  }

  private canOpen(track: number): boolean {
    return this.failed?.track !== track || Date.now() - this.failed.at >= RETRY_MS;
  }

  private open(at: Place, rise: number): void {
    const token = ++this.token;
    this.phase = "opening";
    this.track = at.index;
    this.from = at.at;
    this.openedAt = Date.now();
    void this.player.play(LOUNGE_TRACKS[at.index]!.id, at.at).then((opened) => {
      if (token !== this.token) return;
      if (!opened) return this.fail(at.index);
      this.failed = null;
      this.settle(rise);
    });
  }

  private fail(track: number): void {
    this.failed = { track, at: Date.now() };
    if (this.player.position() !== null) this.player.stop();
    this.reset();
  }

  private silence(seconds: number): void {
    if (this.phase === "idle") return;
    if (this.phase === "opening") return this.halt();
    // Já some para parar, e não vai demorar mais que o pedido de agora.
    if (this.phase === "fading" && this.then === "stop" && this.fadeEnds <= Date.now() + seconds * 1000) return;
    this.fade("stop", seconds);
  }

  private fade(then: "stop" | "swap", seconds: number): void {
    const ends = Date.now() + seconds * 1000;
    // Quem sai no meio de uma troca: ela já estava sumindo, e só não abre a próxima.
    const already = this.phase === "fading" && this.fadeEnds <= ends;
    this.phase = "fading";
    this.then = then;
    if (already) return;
    this.fadeEnds = ends;
    this.gain = 0;
    this.player.ramp(0, seconds);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const due = this.due();
      if (this.then === "swap" && due) this.open(due, SWAP_S);
      else this.halt();
    }, seconds * 1000);
  }

  /** A faixa acabou: entra a próxima, no mesmo volume. O arquivo e a conta terminam com um instante de diferença. */
  private ended(): void {
    const due = this.due();
    if (this.phase !== "playing" || !due) return;
    const early = due.index === this.track && LOUNGE_TRACKS[due.index]!.seconds - due.at < DRIFT_S;
    this.open(early ? { index: (due.index + 1) % LOUNGE_TRACKS.length, at: 0 } : due, SWAP_S);
  }

  private halt(): void {
    if (this.phase !== "idle") this.player.stop();
    this.reset();
  }

  private reset(): void {
    this.token++;
    clearTimeout(this.timer);
    this.phase = "idle";
    this.gain = 0;
    this.track = -1;
  }
}
