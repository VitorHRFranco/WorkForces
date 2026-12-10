import type { AgentAttention, AgentState } from "@workforces/protocol";

/**
 * O aviso de um agente (#72): "done" quando o Claude terminou a vez, "waiting" quando espera você; null de novo quando
 * ele volta a trabalhar ou o dono digita. O resto da saída logo depois do Stop não conta: só volta a trabalhar quem
 * parou antes.
 */
export class Attention {
  private _kind: AgentAttention = null;
  /** Já parou (idle) desde o aviso: a próxima saída é trabalho novo. */
  private armed = false;
  private lastInputAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly send: (kind: AgentAttention) => void,
    private readonly now: () => number = Date.now,
  ) {}

  get kind(): AgentAttention {
    return this._kind;
  }

  /**
   * O hook roda em segundo plano e chega segundos depois do fim da vez. `startedAt` é quando o Claude o rodou: se o dono
   * digitou depois disso, já começou outra vez, e o aviso atrasado não vale mais.
   */
  hook(kind: "done" | "waiting", startedAt: number = this.now()): void {
    if (this.lastInputAt > startedAt) return;
    this.armed = false;
    this.set(kind);
  }

  status(state: AgentState): void {
    if (this._kind === null) return;
    if (state === "idle") this.armed = true;
    else if (this.armed) this.set(null);
  }

  ownerInput(): void {
    this.lastInputAt = this.now();
    this.set(null);
  }

  /** O dono viu o aviso no app (abriu o agente ou clicou na notificação): apaga, sem contar como digitação. */
  seen(): void {
    this.set(null);
  }

  private set(kind: AgentAttention): void {
    if (kind === this._kind) return;
    this._kind = kind;
    this.send(kind);
  }
}
