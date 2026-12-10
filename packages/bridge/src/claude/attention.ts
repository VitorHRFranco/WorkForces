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

  constructor(private readonly send: (kind: AgentAttention) => void) {}

  get kind(): AgentAttention {
    return this._kind;
  }

  hook(kind: "done" | "waiting"): void {
    this.armed = false;
    this.set(kind);
  }

  status(state: AgentState): void {
    if (this._kind === null) return;
    if (state === "idle") this.armed = true;
    else if (this.armed) this.set(null);
  }

  ownerInput(): void {
    this.set(null);
  }

  private set(kind: AgentAttention): void {
    if (kind === this._kind) return;
    this._kind = kind;
    this.send(kind);
  }
}
