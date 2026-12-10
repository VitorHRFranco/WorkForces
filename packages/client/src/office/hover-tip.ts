import type { Point } from "@workforces/protocol";
import { FOOTPRINT } from "../game/people";

/** Altura da caixa do corpo onde o mouse mostra a dica: a dos pés mais 32 px (#77). */
export const HOVER_BODY_HEIGHT = FOOTPRINT.height + 32;

/**
 * O recado a mostrar ao passar o mouse no personagem (#77): só com o mouse na caixa do corpo (a largura dos pés, dos pés
 * até 32 px acima deles) e sem bolha de chat ou reação ativa, que tem prioridade. Não sabe nada de tela.
 */
export function hoverTipFor(person: { x: number; y: number; note: string | null | undefined }, pointer: Point | null, bubbleActive: boolean): string | null {
  if (!person.note || !pointer || bubbleActive) return null;
  const inside = Math.abs(pointer.x - person.x) <= FOOTPRINT.width / 2 && pointer.y <= person.y && pointer.y > person.y - HOVER_BODY_HEIGHT;
  return inside ? person.note : null;
}
