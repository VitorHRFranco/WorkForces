/** Quanto a primeira sílaba espera antes de tocar, para absorver a variação da rede. */
export const TARGET_DELAY_S = 0.06;
/** Com mais que isto esperando para tocar, o que chega é descartado até a fila voltar ao alvo. */
export const MAX_DELAY_S = 0.2;
/** Sem pacote por mais que isto, a contagem recomeça: a pessoa pode ter reaberto o app. */
const SEQ_RESET_MS = 1_000;
const SEQ_HALF = 0x8000;

/**
 * Quando tocar cada pacote de uma pessoa (#89). A conexão já entrega em ordem; o que sobra é pacote descartado no caminho
 * e atraso acumulado depois de um engasgo.
 */
export class Playout {
  private nextAt = 0;
  private trimming = false;
  private lastSeq: number | null = null;
  private lastAtMs = Number.NEGATIVE_INFINITY;

  /** Pacote novo? Repetido ou mais velho que o último, não. O número dá a volta em 16 bits. */
  accept(seq: number, nowMs: number): boolean {
    if (this.lastSeq !== null && nowMs - this.lastAtMs <= SEQ_RESET_MS) {
      const ahead = (seq - this.lastSeq) & 0xffff;
      if (ahead === 0 || ahead >= SEQ_HALF) return false;
    }
    this.lastSeq = seq;
    this.lastAtMs = nowMs;
    return true;
  }

  /** O instante (em segundos do relógio do áudio) em que estes `duration` segundos tocam; null = descartar. */
  schedule(now: number, duration: number): number | null {
    const waiting = this.nextAt - now;
    if (waiting > MAX_DELAY_S) this.trimming = true;
    if (this.trimming) {
      if (waiting > TARGET_DELAY_S) return null;
      this.trimming = false;
    }
    // Começo de fala, ou a fila secou: recomeça com a folga inteira.
    if (waiting <= 0) this.nextAt = now + TARGET_DELAY_S;
    const at = this.nextAt;
    this.nextAt += duration;
    return at;
  }
}

/** Abaixo disto (−50 dB) é o silêncio da sala. */
const GATE_LEVEL = 0.003;
/** O fim das palavras é fraco: continua mandando por 400 ms depois do último som. */
const GATE_HOLD_FRAMES = 20;

/** No microfone aberto, só a fala sai (#89): poupa rede e deixa o "falando" dos outros verdadeiro. */
export class VoiceGate {
  private hold = 0;

  open(level: number): boolean {
    if (level >= GATE_LEVEL) this.hold = GATE_HOLD_FRAMES;
    else if (this.hold > 0) this.hold--;
    return this.hold > 0;
  }
}

/** O volume médio (RMS) de um quadro, de 0 a 1. */
export function levelOf(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}
