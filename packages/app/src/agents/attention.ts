/** A mesma notificação (agente e tipo) não se repete em menos de 30 s (#72). */
export const ATTENTION_REPEAT_MS = 30_000;

/** Decide o que fazer com cada aviso que chega da ponte: notificar, ficar quieto (rajada) ou apagar. */
export class AttentionGate {
  private readonly last = new Map<string, number>();

  decide(agentId: string, kind: "done" | "waiting" | null, now: number): "notify" | "silent" | "clear" {
    if (kind === null) return "clear";
    const key = `${agentId}:${kind}`;
    const before = this.last.get(key);
    if (before !== undefined && now - before < ATTENTION_REPEAT_MS) return "silent";
    this.last.set(key, now);
    return "notify";
  }

  /** O agente fechou: esquece os prazos dele. */
  forget(agentId: string): void {
    for (const key of [...this.last.keys()]) if (key.startsWith(`${agentId}:`)) this.last.delete(key);
  }
}
