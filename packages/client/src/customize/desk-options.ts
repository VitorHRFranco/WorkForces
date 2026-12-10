import type { DeskStyle, MessageKey } from "@workforces/protocol";

/** O que a aba Mesa mostra para quem nunca escolheu (#63); só vira estilo quando a pessoa salva depois de mexer na aba. */
export const DEFAULT_DESK_STYLE: DeskStyle = { v: 1, desk: "wood", laptop: "dark", plant: "none" };

/** A chave do rótulo de uma escolha da aba Mesa. Os valores são únicos entre as três fileiras, então dividem o prefixo. */
export function deskChoiceLabel(_kind: "desk" | "laptop" | "plant", value: string): MessageKey {
  return `cz.desk.${value}` as MessageKey;
}
