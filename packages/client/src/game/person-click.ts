import type { PlayerStatus, Point } from "@workforces/protocol";
import { hoverTarget } from "../office/hover-tip";
import { canNudge } from "../office/people-list";

export interface MapPerson extends Point {
  id: number;
  me: boolean;
  status: PlayerStatus;
}

/**
 * Quem o clique cutucaria (#110): a pessoa mais à frente sob o mouse, se dá para cutucá-la. `robotY`: os pés do robô sob o
 * mouse, que tampa quem está atrás dele.
 */
export function nudgeTarget(people: readonly MapPerson[], pointer: Point | null, robotY: number | null, features: readonly string[]): number | null {
  const person = hoverTarget(people, pointer);
  if (!person || (robotY !== null && robotY > person.y)) return null;
  return canNudge(person, features) ? person.id : null;
}
