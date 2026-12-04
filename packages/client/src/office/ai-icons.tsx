import { AI_LOGOS, type AiId } from "../theme/ai-logos";

export type { AiId };

/** O logo oficial da IA (spec 7.5). O apagado de "em breve" vem do `:disabled` do post-it em volta. */
export function AiIcon({ ai, size = 22 }: { ai: AiId; size?: number }) {
  const { path, color } = AI_LOGOS[ai];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <path d={path} fill={color} />
    </svg>
  );
}
