import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AiId } from "@workforces/protocol";

/**
 * A pasta onde o Claude Code guarda as conversas de um projeto: `<config>/projects/<pasta>`, com cada caractere que não é
 * letra ou número trocado por hífen (`C:\Projetos\WorkForces` → `C--Projetos-WorkForces`). A base é `CLAUDE_CONFIG_DIR` ou
 * `~/.claude`.
 */
export function claudeProjectDir(folder: string, home: string, env: NodeJS.ProcessEnv): string {
  const base = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  return join(base, "projects", folder.replace(/[^a-zA-Z0-9]/g, "-"));
}

/**
 * A pasta já teve conversa do Claude Code (algum `.jsonl` na pasta do projeto)? Sem conversa, `claude --continue` sai com
 * "No conversation found to continue" (#44). Na dúvida (pasta ilegível), não: abrir uma conversa nova nunca falha.
 */
export function hasClaudeConversation(folder: string, home: string, env: NodeJS.ProcessEnv): boolean {
  try {
    return readdirSync(claudeProjectDir(folder, home, env)).some((name) => name.endsWith(".jsonl"));
  } catch {
    return false;
  }
}

/**
 * A última conversa do Antigravity por pasta. Só a pasta exata vale: sem conversa nela, o `--continue` dele iria para a de
 * uma pasta acima. Na dúvida, não.
 */
function hasAntigravityConversation(folder: string, home: string): boolean {
  try {
    const last: unknown = JSON.parse(readFileSync(join(home, ".gemini", "antigravity-cli", "cache", "last_conversations.json"), "utf8"));
    return typeof last === "object" && last !== null && Object.hasOwn(last, folder);
  } catch {
    return false;
  }
}

/** A pasta já teve conversa desta IA, que ela consiga continuar (#44, #9)? */
export function hasConversation(ai: AiId, folder: string, home: string, env: NodeJS.ProcessEnv): boolean {
  if (ai === "claude") return hasClaudeConversation(folder, home, env);
  if (ai === "gemini") return hasAntigravityConversation(folder, home);
  // O `codex resume --last` só olha a pasta e, sem conversa nela, abre uma nova.
  return true;
}
