import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, win32 } from "node:path";
import type { AiQuota, QuotaWindow } from "@workforces/protocol";
import { tellBridge } from "../claude/hooks.js";

/** A `statusLine` das configurações do Claude Code: o comando e o que mais a pessoa pôs (padding, refreshInterval…). */
export interface StatusLine {
  type: "command";
  command: string;
  [option: string]: unknown;
}

const WINDOWS = [
  ["five_hour", 300],
  ["seven_day", 10_080],
] as const;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** A cota (#92) que o Claude Code conta à linha de status, em `rate_limits`; null sem ela (chave de API, sessão sem resposta). */
export function parseClaudeQuota(text: string, now: number): AiQuota | null {
  const limits = record(record(json(text)).rate_limits);
  const windows: QuotaWindow[] = [];
  for (const [name, minutes] of WINDOWS) {
    const { used_percentage: used, resets_at: resets } = record(limits[name]);
    if (typeof used !== "number" || !Number.isFinite(used)) continue;
    windows.push({ minutes, left: Math.min(100, Math.max(0, 100 - used)), resetsAt: typeof resets === "number" && resets > 0 ? Math.round(resets * 1000) : null });
  }
  return windows.length === 0 ? null : { groups: [{ name: null, windows }], readAt: now };
}

/**
 * O comando `workforces statusline`: lê o que o Claude conta à linha de status e manda à ponte só as janelas da cota, nada
 * mais da sessão. Não escreve nada, e o Claude não mostra linha nenhuma.
 */
export async function runStatusLineCommand(stdin: AsyncIterable<Buffer | string>, env: NodeJS.ProcessEnv): Promise<void> {
  let text = "";
  for await (const chunk of stdin) text += chunk.toString();
  const limits = record(record(json(text)).rate_limits);
  const kept = Object.fromEntries(
    WINDOWS.flatMap(([name]) => {
      const { used_percentage, resets_at } = record(limits[name]);
      return used_percentage === undefined ? [] : [[name, { used_percentage, resets_at }]];
    }),
  );
  if (Object.keys(kept).length > 0) await tellBridge(`quota ${JSON.stringify({ rate_limits: kept })}`, env);
}

/** A linha de status que a pessoa já usa, na ordem de precedência do Claude Code: pasta (local), pasta, usuário. */
export function userStatusLine(cwd: string, env: NodeJS.ProcessEnv): StatusLine | null {
  const files = [
    join(cwd, ".claude", "settings.local.json"),
    join(cwd, ".claude", "settings.json"),
    join(env.CLAUDE_CONFIG_DIR || join(env.HOME || env.USERPROFILE || homedir(), ".claude"), "settings.json"),
  ];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const line = record(record(json(text)).statusLine);
    if (line.type === "command" && typeof line.command === "string" && line.command.trim() !== "") return line as StatusLine;
  }
  return null;
}

/**
 * A linha de status da sessão. O `--settings` tem precedência sobre as configurações da pessoa: se ela já usa uma, o
 * comando dela roda junto, com a mesma entrada, e é dele tudo o que aparece. Isso é escrito em sh; sem ele (Windows sem
 * Git Bash, em que o Claude usa o PowerShell), a linha dela fica como está, e a cota não é lida.
 */
export function statusLineFor(ours: string, user: StatusLine | null, posixShell: boolean): StatusLine | null {
  // No PowerShell, um caminho entre aspas só é um comando com o `&`, e a aspa simples se escreve dobrada.
  if (!user) return { type: "command", command: posixShell ? ours : `& ${ours.replaceAll("'\\''", "''")}` };
  if (!posixShell) return null;
  // A nossa parte em segundo plano e calada, para não atrasar a dela. As quebras de linha aceitam um comando que acabe em comentário.
  const command = `wf_in=$(cat)\n(printf '%s\\n' "$wf_in" | ${ours} >/dev/null 2>&1 &)\nprintf '%s\\n' "$wf_in" | {\n${user.command}\n}`;
  return { ...user, command };
}

/** O Git Bash está onde o Claude Code o procura no Windows? */
export function gitBashFound(env: NodeJS.ProcessEnv, exists: (path: string) => boolean = existsSync): boolean {
  if (env.CLAUDE_CODE_GIT_BASH_PATH) return exists(env.CLAUDE_CODE_GIT_BASH_PATH);
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
  const roots = path
    .split(";")
    .filter((dir) => dir !== "" && exists(win32.join(dir, "git.exe")))
    .map((dir) => win32.dirname(dir));
  return [...roots, "C:\\Program Files\\Git", "C:\\Program Files (x86)\\Git"].some((root) => exists(win32.join(root, "bin", "bash.exe")));
}
