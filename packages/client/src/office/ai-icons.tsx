import { AI_LOGOS, type AiId } from "../theme/ai-logos";

export type { AiId };

/** O logo oficial da IA (spec 7.5). */
export function AiIcon({ ai, size = 22, badge = false }: { ai: AiId; size?: number; badge?: boolean }) {
  const { path, color, paper } = AI_LOGOS[ai];
  // O selo: o logo num círculo da cor do post-it dela, para o do Gemini (branco) aparecer em qualquer papel.
  if (badge) {
    return (
      <svg viewBox="-8 -8 40 40" width={size} height={size} aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="20" fill={paper} />
        <path d={path} fill={color} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <path d={path} fill={color} />
    </svg>
  );
}
