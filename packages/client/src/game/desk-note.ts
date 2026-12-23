import type { OfficeState } from "../office/office-state";

/**
 * O recado de cada mesa (#105): só com o dono no escritório, Ausente ou Ocupado. O servidor já esconde o de quem está
 * Disponível; aqui a regra se repete porque o seu próprio recado guardado sempre chega, e um servidor antigo manda todos.
 */
export function deskNotes(state: Pick<OfficeState, "players" | "desks">): Map<string, string> {
  const notes = new Map<string, string>();
  for (const desk of state.desks.values()) {
    const owner = desk.ownerId === null ? undefined : state.players.get(desk.ownerId);
    if (owner?.statusNote && (owner.status === "away" || owner.status === "busy")) notes.set(desk.id, owner.statusNote);
  }
  return notes;
}
