import { NUDGE_GAP_MS } from "@workforces/protocol";

/** O intervalo entre dois cutucões da mesma pessoa na mesma pessoa (#107). É por conta: reconectar não zera. */
export class NudgeGate {
  private readonly last = new Map<string, number>();

  /** True se pode agora (e conta este); false se ainda é cedo. */
  allow(fromId: number, toId: number, now: number): boolean {
    for (const [key, at] of this.last) if (now - at >= NUDGE_GAP_MS) this.last.delete(key);
    const key = `${fromId}:${toId}`;
    if (this.last.has(key)) return false;
    this.last.set(key, now);
    return true;
  }
}
