import { PRIVATE_HISTORY, type PrivateEntry } from "@workforces/protocol";

/** Histórico em memória das mensagens privadas, por par de pessoas (#76). Nunca vai para o disco. */
export class PrivateLog {
  private readonly byPair = new Map<string, PrivateEntry[]>();

  add(entry: PrivateEntry): void {
    const key = pairKey(entry.fromId, entry.toId);
    let entries = this.byPair.get(key);
    if (!entries) {
      entries = [];
      this.byPair.set(key, entries);
    }
    entries.push(entry);
    if (entries.length > PRIVATE_HISTORY) entries.shift();
  }

  /** Todas as privadas em que a pessoa está (enviadas ou recebidas), em ordem de id. */
  forUser(userId: number): PrivateEntry[] {
    const result: PrivateEntry[] = [];
    for (const entries of this.byPair.values()) {
      const sample = entries[0];
      if (!sample || (sample.fromId !== userId && sample.toId !== userId)) continue;
      result.push(...entries);
    }
    return result.sort((a, b) => a.id - b.id);
  }
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}
