import { spawn } from "node:child_process";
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
 * mais da sessão. Sozinho, não escreve nada, e o Claude não mostra linha nenhuma. Com `theirs` (só no Windows, ver
 * `statusLineFor`), roda o comando da pessoa com a mesma entrada, e é dele tudo o que aparece. Devolve o código de saída.
 */
export async function runStatusLineCommand(stdin: AsyncIterable<Buffer | string>, env: NodeJS.ProcessEnv, theirs?: string): Promise<number> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.from(chunk));
  const input = Buffer.concat(chunks);
  const limits = record(record(json(input.toString("utf8"))).rate_limits);
  const kept = Object.fromEntries(
    WINDOWS.flatMap(([name]) => {
      const { used_percentage, resets_at } = record(limits[name]);
      return used_percentage === undefined ? [] : [[name, { used_percentage, resets_at }]];
    }),
  );
  const told = Object.keys(kept).length > 0 ? tellBridge(`quota ${JSON.stringify({ rate_limits: kept })}`, env) : Promise.resolve();
  const code = theirs === undefined ? 0 : await runTheirs(theirs, input, env);
  await told;
  return code;
}

function runTheirs(encoded: string, input: Buffer, env: NodeJS.ProcessEnv): Promise<number> {
  const { shell, command } = record(json(Buffer.from(encoded, "base64url").toString("utf8")));
  if (typeof shell !== "string" || typeof command !== "string") return Promise.resolve(1);
  return new Promise((resolve) => {
    const child = spawn(shell, ["-c", command], { env, stdio: ["pipe", "inherit", "inherit"], windowsHide: true });
    child.on("error", () => resolve(1));
    child.on("close", (code) => resolve(code ?? 1));
    // Um comando que não lê a entrada a fecha antes.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/**
 * A linha de status que a pessoa já usa, na ordem de precedência do Claude Code: pasta (local), pasta, usuário.
 * "unknown": um dos arquivos existe e não deu para ler, então pode haver uma.
 */
export function userStatusLine(cwd: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): StatusLine | "unknown" | null {
  // No Windows, o Claude Code não olha o HOME, que Git, Emacs e outros costumam definir.
  const home = (platform === "win32" ? env.USERPROFILE : env.HOME) || homedir();
  const files = [
    join(cwd, ".claude", "settings.local.json"),
    join(cwd, ".claude", "settings.json"),
    join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "settings.json"),
  ];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) continue;
      return "unknown";
    }
    // O Claude Code aceita o arquivo com BOM, como o PowerShell 5 o salva.
    const settings = json(text.replace(/^\uFEFF/, ""));
    if (settings === null) return "unknown";
    const line = record(record(settings).statusLine);
    if (line.type === "command" && typeof line.command === "string" && line.command.trim() !== "") return line as StatusLine;
  }
  return null;
}

/**
 * A linha de status da sessão. O `--settings` tem precedência sobre as configurações da pessoa: se ela já usa uma, o
 * comando dela roda junto, com a mesma entrada, e é dele tudo o que aparece. `shell` é o que o Claude Code usa: o sh, ou
 * o Git Bash no Windows; null é o PowerShell, em que a linha dela fica como está, e a cota não é lida.
 *
 * O Claude cancela uma linha lenta quando vem outra atualização, e o comando dela tem de morrer junto, como morreria sem nós.
 */
export function statusLineFor(ours: string, user: StatusLine | "unknown" | null, shell: string | null, platform: NodeJS.Platform = process.platform): StatusLine | null {
  // No PowerShell, um caminho entre aspas só é um comando com o `&`, e a aspa simples se escreve dobrada.
  if (!user) return { type: "command", command: shell === null ? `& ${ours.replaceAll("'\\''", "''")}` : ours };
  if (user === "unknown" || shell === null) return null;
  // No Git Bash, um `exec` dentro de outro solta o processo da árvore do Windows, e o cancelamento não o acha: quem abre o
  // comando dela é o nosso programa. Em base64, porque o Git Bash converte o que parece caminho nos argumentos.
  if (platform === "win32") return { ...user, command: `${ours} ${Buffer.from(JSON.stringify({ shell, command: user.command })).toString("base64url")}` };
  // No sh, o `exec` troca este shell pelo dela, que recebe o sinal; a nossa parte fica em segundo plano e calada.
  const theirs = `'${user.command.replaceAll("'", "'\\''")}'`;
  return { ...user, command: `wf_in=$(cat)\n(printf '%s\\n' "$wf_in" | ${ours} >/dev/null 2>&1 &)\nexec "\${BASH:-/bin/sh}" -c ${theirs} <<WF_INPUT\n$wf_in\nWF_INPUT\n` };
}

/** O Git Bash, onde o Claude Code o procura no Windows; null sem ele. */
export function findGitBash(env: NodeJS.ProcessEnv, exists: (path: string) => boolean = existsSync): string | null {
  const chosen = env.CLAUDE_CODE_GIT_BASH_PATH;
  if (chosen) return exists(chosen) ? chosen : null;
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";
  const roots = path
    .split(";")
    .filter((dir) => dir !== "" && exists(win32.join(dir, "git.exe")))
    .map((dir) => win32.dirname(dir));
  return [...roots, "C:\\Program Files\\Git", "C:\\Program Files (x86)\\Git"].map((root) => win32.join(root, "bin", "bash.exe")).find((file) => exists(file)) ?? null;
}
