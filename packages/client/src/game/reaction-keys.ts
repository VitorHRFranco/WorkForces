import { FEATURE_REACTIONS, REACTIONS, type Reaction } from "@workforces/protocol";

const DIGIT_INDEX: Record<string, number> = { "1": 0, "2": 1, "3": 2, "4": 3, "5": 4 };
const NUMPAD_INDEX: Record<string, number> = { Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3, Numpad5: 4 };

/**
 * Converte uma tecla (1 a 5, inclusive no teclado numérico) na reação correspondente (#59).
 * Repetição ao segurar a tecla e teclado do jogo desligado (chat, campos, terminal ou modal) devolvem null.
 */
export function reactionForKey(key: string, code: string, repeat: boolean, keyboardEnabled = true): Reaction | null {
  if (!keyboardEnabled || repeat) return null;
  const index = DIGIT_INDEX[key] ?? NUMPAD_INDEX[code];
  return index === undefined ? null : REACTIONS[index]!;
}

/** O servidor entende reações rápidas (#59): sem isso, nada é mandado e os botões do chat somem. */
export function canSendReactions(features: readonly string[]): boolean {
  return features.includes(FEATURE_REACTIONS);
}

/** Desenha a própria reação na hora e envia ao servidor, só quando ele anunciou `FEATURE_REACTIONS` (#59). */
export function dispatchReaction(
  features: readonly string[],
  reaction: Reaction,
  showOwn: (reaction: Reaction) => void,
  send: (reaction: Reaction) => void,
): boolean {
  if (!canSendReactions(features)) return false;
  showOwn(reaction);
  send(reaction);
  return true;
}

/** Reações por segundo que o servidor repassa; as outras ele descarta (`REACTIONS_PER_SECOND` do servidor, #59). */
export const REACTIONS_PER_SECOND = 2;

/**
 * O mesmo limite do servidor, aplicado antes de desenhar a própria reação: sem ele, apertar 1, 2 e 3 rápido mostrava a
 * terceira na sua tela e a segunda na dos outros.
 */
export class ReactionGate {
  private sent: number[] = [];

  allow(now: number): boolean {
    this.sent = this.sent.filter((time) => now - time < 1_000);
    if (this.sent.length >= REACTIONS_PER_SECOND) return false;
    this.sent.push(now);
    return true;
  }
}
