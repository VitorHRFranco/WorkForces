import type { ScreenPlace, ScreenShare } from "@workforces/protocol";

/** O botão da barrinha (#118): `barred` fora da sala e da sua mesa; `taken` com outra pessoa no ar na sala. */
export type ShareButtonState = { kind: "ready" | "live" | "barred" } | { kind: "taken"; name: string };

export function shareButtonState({ live, canShare, others }: { live: boolean; canShare: boolean; others: ScreenShare | null }): ShareButtonState {
  if (live) return { kind: "live" };
  if (!canShare) return { kind: "barred" };
  return others ? { kind: "taken", name: others.name } : { kind: "ready" };
}

/** Para saber se a pessoa mudou de lugar sem comparar objetos a cada quadro. */
export const placeKey = (place: ScreenPlace | null): string => (place ? `${place.kind} ${place.id}` : "");
