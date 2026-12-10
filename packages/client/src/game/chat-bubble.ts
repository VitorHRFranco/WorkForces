import type { Reaction } from "@workforces/protocol";

/** A bolha da mensagem fica pelo menos 4 s, mais 50 ms por caractere, e no máximo 10 s (#57). */
export const BUBBLE_MIN_MS = 4000;
export const BUBBLE_PER_CHAR_MS = 50;
export const BUBBLE_MAX_MS = 10000;
/** Quanto tempo uma reação rápida fica no lugar da bolha (#59). */
export const REACTION_MS = 3000;
/** Caracteres por linha: a fonte é monospace, então contar caracteres basta para a largura. */
export const BUBBLE_LINE_CHARS = 24;
/** Linhas na bolha; o resto da mensagem fica só no chat. */
export const BUBBLE_MAX_LINES = 3;

/** Quanto tempo a mensagem fica na bolha, pelo tamanho (em caracteres de verdade, não em unidades UTF-16). */
export function bubbleDurationMs(text: string): number {
  return Math.min(BUBBLE_MIN_MS + BUBBLE_PER_CHAR_MS * Array.from(text).length, BUBBLE_MAX_MS);
}

/**
 * As linhas da bolha: quebra entre palavras, parte a palavra que não cabe numa linha e, passando de 3 linhas, termina a
 * terceira em "…". Conta code points, para nunca partir um emoji ao meio.
 */
export function bubbleLines(text: string): string[] {
  const lines: string[][] = [];
  let current: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const chars = Array.from(word);
    if (current.length > 0 && current.length + 1 + chars.length <= BUBBLE_LINE_CHARS) {
      current.push(" ", ...chars);
      continue;
    }
    if (current.length > 0) lines.push(current);
    current = [];
    for (let start = 0; start < chars.length; start += BUBBLE_LINE_CHARS) {
      const piece = chars.slice(start, start + BUBBLE_LINE_CHARS);
      if (piece.length === BUBBLE_LINE_CHARS && start + BUBBLE_LINE_CHARS < chars.length) lines.push(piece);
      else current = piece;
    }
  }
  if (current.length > 0) lines.push(current);
  if (lines.length <= BUBBLE_MAX_LINES) return lines.map((line) => line.join(""));
  const kept = lines.slice(0, BUBBLE_MAX_LINES).map((line) => line.join(""));
  const last = Array.from(kept[BUBBLE_MAX_LINES - 1]!).slice(0, BUBBLE_LINE_CHARS - 1);
  kept[BUBBLE_MAX_LINES - 1] = `${last.join("").trimEnd()}…`;
  return kept;
}

export type BubbleContent = { kind: "reaction"; reaction: Reaction } | { kind: "message"; lines: string[] } | { kind: "typing" } | null;

/**
 * O que a bolha de cada pessoa mostra (#57, #59): a reação rápida ganha de tudo enquanto dura; depois, a mensagem do chat
 * (os outros ainda estão lendo); por fim, os pontinhos se ela estiver digitando, ou nada. Não sabe nada de tela.
 */
export class BubbleBoard {
  private readonly messages = new Map<number, { lines: string[]; until: number }>();
  private readonly reactions = new Map<number, { reaction: Reaction; until: number }>();

  /** Uma mensagem nova substitui a anterior da mesma pessoa e recomeça o tempo. */
  showMessage(playerId: number, text: string, now: number): void {
    this.messages.set(playerId, { lines: bubbleLines(text), until: now + bubbleDurationMs(text) });
  }

  /** Uma reação nova substitui a anterior da mesma pessoa e recomeça os 3 s (#59). */
  showReaction(playerId: number, reaction: Reaction, now: number): void {
    this.reactions.set(playerId, { reaction, until: now + REACTION_MS });
  }

  forget(playerId: number): void {
    this.messages.delete(playerId);
    this.reactions.delete(playerId);
  }

  content(playerId: number, typing: boolean, now: number): BubbleContent {
    const reaction = this.reactions.get(playerId);
    if (reaction && now < reaction.until) return { kind: "reaction", reaction: reaction.reaction };
    if (reaction) this.reactions.delete(playerId);
    const message = this.messages.get(playerId);
    if (message && now < message.until) return { kind: "message", lines: message.lines };
    if (message) this.messages.delete(playerId);
    return typing ? { kind: "typing" } : null;
  }
}
