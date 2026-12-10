import type { ChatEntry } from "@workforces/protocol";
import { mentions } from "./mention";

/** Avisa quando outra pessoa menciona o usuário (#61). */
export function shouldAlert(entry: ChatEntry, me: { id: number; name: string } | null): boolean {
  if (me === null || entry.fromId === me.id) return false;
  return mentions(entry.text, me.name);
}
