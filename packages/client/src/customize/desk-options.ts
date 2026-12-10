import { DESK_COLORS, DESK_PLANTS, LAPTOP_COLORS, type DeskStyle, type MessageKey } from "@workforces/protocol";

/** O que a aba Mesa mostra para quem nunca escolheu (#63); só vira estilo quando a pessoa salva depois de mexer na aba. */
export const DEFAULT_DESK_STYLE: DeskStyle = { v: 1, desk: "wood", laptop: "dark", plant: "none" };

/** A chave do rótulo de uma escolha da aba Mesa. Os valores são únicos entre as três fileiras, então dividem o prefixo. */
export function deskChoiceLabel(_kind: "desk" | "laptop" | "plant", value: string): MessageKey {
  return `cz.desk.${value}` as MessageKey;
}

/** O "Aleatório" da aba Mesa: uma escolha de cada fileira. */
export function randomDeskStyle(random: () => number = Math.random): DeskStyle {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  return { v: 1, desk: pick(DESK_COLORS), laptop: pick(LAPTOP_COLORS), plant: pick(DESK_PLANTS) };
}
