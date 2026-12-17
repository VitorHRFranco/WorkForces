import type { AgentAttention, AgentState } from "@workforces/protocol";
import type { OscState } from "../ai/osc-status.js";

/** Um "bloqueado" mais curto que isso não é uma pergunta: o Antigravity passa por ele ao abrir. */
const BLOCKED_MS = 500;

/**
 * O aviso de um agente (#72): "done" quando a IA terminou a vez, "waiting" quando espera você; null de novo quando
 * ele volta a trabalhar ou o dono digita. O resto da saída logo depois do Stop não conta: só volta a trabalhar quem
 * parou antes.
 */
export class Attention {
  private _kind: AgentAttention = null;
  /** Já parou (idle) desde o aviso: a próxima saída é trabalho novo. */
  private armed = false;
  private reported: OscState | null = null;
  private blockedTimer: ReturnType<typeof setTimeout> | null = null;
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

  /**
   * O estado que o Codex ou o Antigravity diz no terminal (#9), no lugar dos hooks. Só a mudança conta: eles repetem o
   * mesmo estado a cada mensagem, e um aviso já visto não volta.
   */
  report(state: OscState): void {
    if (state === this.reported) return;
    this.reported = state;
    this.cancelBlocked();
    if (state === "blocked") {
      this.blockedTimer = setTimeout(() => this.set("waiting"), BLOCKED_MS);
      this.blockedTimer.unref?.();
    } else if (state === "done") this.set("done");
    else if (state === "working" || this._kind === "waiting") this.set(null);
  }

  status(state: AgentState): void {
    if (this._kind === null) return;
    if (state === "idle") this.armed = true;
    else if (this.armed) this.set(null);
  }

  ownerInput(): void {
    this.lastInputAt = this.now();
    this.cancelBlocked();
    // Respondida (ou mexida) a pergunta, a próxima pode vir sem "working" no meio, e também avisa.
    if (this.reported === "blocked") this.reported = null;
    this.set(null);
  }

  /** O dono viu o aviso no app (abriu o agente ou clicou na notificação): apaga, sem contar como digitação. */
  seen(): void {
    this.set(null);
  }

  private cancelBlocked(): void {
    if (this.blockedTimer !== null) clearTimeout(this.blockedTimer);
    this.blockedTimer = null;
  }

  private set(kind: AgentAttention): void {
    if (kind === this._kind) return;
    this._kind = kind;
    this.send(kind);
  }
}
