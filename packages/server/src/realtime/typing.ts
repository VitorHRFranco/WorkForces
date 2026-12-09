/** Quanto tempo vale um "digitando" sem o aviso de novo: o app repete a cada 3 s (#57). */
export const TYPING_TTL_MS = 6000;

/** Quem está digitando no chat, com o prazo de cada um. Só em memória, como o chat. */
export class TypingTracker {
  private readonly until = new Map<number, number>();

  constructor(private readonly now: () => number) {}

  /** Começou ou continua a digitar: renova o prazo. `true` só se não estava digitando. */
  start(userId: number): boolean {
    const was = this.until.has(userId);
    this.until.set(userId, this.now() + TYPING_TTL_MS);
    return !was;
  }

  /** Parou (ou mandou a mensagem, ou saiu). `true` só se estava digitando. */
  stop(userId: number): boolean {
    return this.until.delete(userId);
  }

  /** Tira e devolve quem passou do prazo. */
  expired(): number[] {
    const now = this.now();
    const gone: number[] = [];
    for (const [userId, until] of this.until) {
      if (until > now) continue;
      this.until.delete(userId);
      gone.push(userId);
    }
    return gone;
  }
}
