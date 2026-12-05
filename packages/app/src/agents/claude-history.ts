import { readdirSync } from "node:fs";
import { join } from "node:path";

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
