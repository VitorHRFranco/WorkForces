export type { VoiceMark } from "../voice";
import { ICONS } from "../theme/icons";
import type { VoiceMark } from "../voice";

/** Os contornos cheios de um símbolo de icons.ts (o vazado, com a cor do papel, fica de fora). */
const pathsOf = (markup: string): string[] => [...markup.matchAll(/<path d="([^"]+)"><\/path>/g)].map((match) => match[1]!);

export const ICON_PATHS: Record<VoiceMark, string[]> = {
  speaking: pathsOf(ICONS.microfone),
  muted: pathsOf(ICONS.microfoneMudo),
  deaf: pathsOf(ICONS.headsetMudo),
};
