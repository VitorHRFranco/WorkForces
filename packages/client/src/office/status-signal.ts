import { FEATURE_STATUS, type PlayerStatus } from "@workforces/protocol";

/** Depois de 5 min sem mexer no app, quem está "available" vira "away" sozinho (#60). */
export const AWAY_AFTER_MS = 300_000;

/**
 * Junta o status escolhido pela pessoa com a inatividade no app (#60).
 * Cada método devolve o novo status efetivo quando ele muda (ou null); não sabe nada de rede.
 */
export class StatusSignal {
  private _chosen: PlayerStatus = "available";
  private _effective: PlayerStatus = "available";
  private lastActivity: number;

  constructor(now: number) {
    this.lastActivity = now;
  }

  get chosen(): PlayerStatus {
    return this._chosen;
  }

  get effective(): PlayerStatus {
    return this._effective;
  }

  /** A pessoa trocou o status à mão: conta como atividade agora. */
  choose(status: PlayerStatus, now: number): PlayerStatus | null {
    this._chosen = status;
    this.lastActivity = now;
    return this.update(now);
  }

  /** Tecla, clique, movimento do mouse ou rolagem no documento. */
  activity(now: number): PlayerStatus | null {
    this.lastActivity = now;
    return this.update(now);
  }

  /** Chamado a cada segundo: vira "away" quando passa de 5 min parado estando "available". */
  tick(now: number): PlayerStatus | null {
    return this.update(now);
  }

  private update(now: number): PlayerStatus | null {
    const idle = now - this.lastActivity >= AWAY_AFTER_MS;
    const next: PlayerStatus = this._chosen === "available" && idle ? "away" : this._chosen;
    if (next === this._effective) return null;
    this._effective = next;
    return next;
  }
}

/** Ao reconectar (novo `welcome`), devolve o status a reenviar se não for "available" e o servidor entender status (#60). */
export function statusToResend(signal: Pick<StatusSignal, "effective">, features: readonly string[]): PlayerStatus | null {
  if (signal.effective === "available" || !features.includes(FEATURE_STATUS)) return null;
  return signal.effective;
}
