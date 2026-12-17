import { z } from "zod";

/** As IAs que o "Chamar agente" abre (#9). "gemini" é o Antigravity CLI (`agy`), que tomou o lugar do Gemini CLI. */
export const AiId = z.enum(["claude", "codex", "gemini"]);
export type AiId = z.infer<typeof AiId>;

export const AI_NAMES: Record<AiId, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini" };

/**
 * O campo nas mensagens: ausente numa ponte antiga (é Claude), e uma IA que este lado não conhece conta como ausente,
 * sem derrubar a conexão.
 */
export const aiField = AiId.optional().catch(undefined);
