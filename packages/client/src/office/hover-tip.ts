import type { Point } from "@workforces/protocol";

/**
 * A caixa do corpo onde o mouse mostra a dica (#77), em pixels do mapa a partir dos pés: a largura do desenho e dos pés
 * até perto do nome (que fica 50 px acima).
 */
export const HOVER_BODY = { width: 24, height: 46 };

function under(person: Point, pointer: Point): boolean {
  return Math.abs(pointer.x - person.x) <= HOVER_BODY.width / 2 && pointer.y <= person.y && pointer.y > person.y - HOVER_BODY.height;
}

/** Quem está sob o mouse: o mais à frente (mais embaixo na tela) tampa os de trás, como no desenho. */
export function hoverTarget<T extends Point>(people: readonly T[], pointer: Point | null): T | null {
  if (!pointer) return null;
  let best: T | null = null;
  for (const person of people) if (under(person, pointer) && (best === null || person.y > best.y)) best = person;
  return best;
}

/**
 * O recado a mostrar ao passar o mouse no personagem (#77): só com o mouse na caixa do corpo e sem bolha de chat ou
 * reação ativa, que tem prioridade. Não sabe nada de tela.
 */
export function hoverTipFor(person: { x: number; y: number; note: string | null | undefined }, pointer: Point | null, bubbleActive: boolean): string | null {
  if (!person.note || !pointer || bubbleActive || !under(person, pointer)) return null;
  return person.note;
}
