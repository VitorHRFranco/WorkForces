import { PRIVATE_HISTORY, type PrivateEntry } from "@workforces/protocol";

/** Histórico em memória das mensagens privadas, por par de pessoas (#76). Nunca vai para o disco. */
export class PrivateLog {
  private readonly byPair = new Map<string, PrivateEntry[]>();
  private readonly pairsByUser = new Map<number, Set<string>>();

  add(entry: PrivateEntry): void {
    const key = pairKey(entry.fromId, entry.toId);
    let entries = this.byPair.get(key);
    if (!entries) {
      entries = [];
      this.byPair.set(key, entries);
      this.index(entry.fromId, key);
      this.index(entry.toId, key);
    }
    entries.push(entry);
    if (entries.length > PRIVATE_HISTORY) entries.shift();
  }

  /** Todas as privadas em que a pessoa está (enviadas ou recebidas), em ordem de id. */
  forUser(userId: number): PrivateEntry[] {
    const keys = this.pairsByUser.get(userId);
    if (!keys) return [];
    const result: PrivateEntry[] = [];
    for (const key of keys) {
      const entries = this.byPair.get(key);
      if (entries) result.push(...entries);
    }
    return result.sort((a, b) => a.id - b.id);
  }

  /** Apaga todos os pares em que a pessoa está (conta banida ou desativada, #76). */
  forget(userId: number): void {
    const keys = this.pairsByUser.get(userId);
    if (!keys) return;
    for (const key of [...keys]) this.deletePair(key);
  }

  /** Apaga os pares cuja última mensagem é mais antiga que `now - maxIdleMs`. */
  sweep(now: number, maxIdleMs: number): void {
    const cutoff = now - maxIdleMs;
    for (const [key, entries] of [...this.byPair]) {
      const last = entries[entries.length - 1];
      if (!last || last.at < cutoff) this.deletePair(key);
    }
  }

  private index(userId: number, key: string): void {
    let keys = this.pairsByUser.get(userId);
    if (!keys) {
      keys = new Set();
      this.pairsByUser.set(userId, keys);
    }
    keys.add(key);
  }

  private unindex(userId: number, key: string): void {
    const keys = this.pairsByUser.get(userId);
    if (!keys) return;
    keys.delete(key);
    if (keys.size === 0) this.pairsByUser.delete(userId);
  }

  private deletePair(key: string): void {
    const entries = this.byPair.get(key);
    this.byPair.delete(key);
    if (!entries || entries.length === 0) return;
    const sample = entries[0]!;
    this.unindex(sample.fromId, key);
    this.unindex(sample.toId, key);
  }
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}
