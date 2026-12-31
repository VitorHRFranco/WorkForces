import type { AgentState } from "@workforces/protocol";

/** Um programa que diz que trabalha e não escreve nada por tanto tempo travou, ou esqueceu de dizer que acabou. */
const BUSY_MS = 10 * 60_000;

/** "working" enquanto o PTY produziu saída na janela recente, ou enquanto o programa diz que trabalha; "idle" depois. */
export class ActivityTracker {
  private lastChange = Number.NEGATIVE_INFINITY;
  private current: AgentState = "idle";
  /** O próprio programa diz que trabalha (#172): o Codex passa muitos segundos sem mexer na tela. */
  busy = false;

  constructor(private readonly windowMs = 3000) {}

  get state(): AgentState {
    return this.current;
  }

  markChanged(now: number): void {
    this.lastChange = now;
  }

  /** Devolve o novo estado se ele mudou desde a última chamada; senão, null. */
  poll(now: number): AgentState | null {
    const next: AgentState = now - this.lastChange < (this.busy ? BUSY_MS : this.windowMs) ? "working" : "idle";
    if (next === this.current) return null;
    this.current = next;
    return next;
  }
}
