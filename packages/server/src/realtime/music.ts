import { LOUNGE_TRACKS, trackAt, type MusicState } from "@workforces/protocol";

/** O intervalo entre duas trocas de faixa no escritório inteiro: clicar sem parar não vira barulho para os outros. */
export const MUSIC_GAP_MS = 1_000;

/**
 * A música do lounge (#125): qual faixa toca e desde quando, a mesma para o escritório inteiro. Fica só na memória: quando o servidor
 * reinicia, volta à primeira. O som não passa por aqui; cada app toca o arquivo dele, no ponto que este relógio diz.
 */
export class LoungeMusic {
  private place = { index: 0, at: 0 };
  /** Quando a música estava em `place`. */
  private since: number;
  private skippedAt = -Infinity;

  constructor(private readonly now: () => number) {
    this.since = now();
  }

  /** Traz `place` para agora. A conta parte sempre da última leitura: se o relógio do computador voltar, a música só continua dali. */
  private tick(): void {
    const now = this.now();
    this.place = trackAt(LOUNGE_TRACKS, this.place, (now - this.since) / 1000);
    this.since = now;
  }

  state(): MusicState {
    this.tick();
    return { track: LOUNGE_TRACKS[this.place.index]!.id, at: this.place.at };
  }

  /** Passa a faixa. Null quando não vale: `from` já não é a de agora, ou alguém acabou de passar. */
  skip(to: "next" | "previous", from: string): MusicState | null {
    this.tick();
    if (LOUNGE_TRACKS[this.place.index]!.id !== from || Math.abs(this.since - this.skippedAt) < MUSIC_GAP_MS) return null;
    this.place = { index: (this.place.index + (to === "next" ? 1 : -1) + LOUNGE_TRACKS.length) % LOUNGE_TRACKS.length, at: 0 };
    this.skippedAt = this.since;
    return this.state();
  }
}
