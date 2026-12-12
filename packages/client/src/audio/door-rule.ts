/** Quem sai e volta em menos de 15 s é reconexão: a porta não toca de novo (#65). */
const RECONNECT_MS = 15_000;
/** No máximo uma porta a cada 2 s: dez pessoas entrando juntas viram uma porta só (#65). */
const COOLDOWN_MS = 2_000;

/** Decide se o som de porta deve tocar quando alguém entra no escritório (#65). */
export class DoorRule {
  private readonly leftAt = new Map<string, number>();
  private lastDoorAt: number | null = null;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Registra que a pessoa saiu: se voltar antes do prazo de reconexão, a porta fica quieta. */
  onLeft(personId: string): void {
    this.leftAt.set(personId, this.now());
  }

  /** Toca só para outra pessoa, fora da carga inicial, fora de reconexão recente e respeitando o intervalo mínimo. */
  shouldPlay(personId: string, isMe: boolean, initial: boolean): boolean {
    if (isMe || initial) return false;
    const t = this.now();
    const left = this.leftAt.get(personId);
    if (left !== undefined) {
      this.leftAt.delete(personId);
      if (t - left < RECONNECT_MS) return false;
    }
    if (this.lastDoorAt !== null && t - this.lastDoorAt < COOLDOWN_MS) return false;
    this.lastDoorAt = t;
    return true;
  }
}
