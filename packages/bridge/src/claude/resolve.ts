import { accessSync, constants, statSync } from "node:fs";
import { posix, win32 } from "node:path";
import type { AiId } from "@workforces/protocol";
import { AIS } from "../ai/catalog.js";

export interface ResolvedCommand {
  /** O executável, ou o script .cmd/.bat quando `viaCmd`. */
  file: string;
  args: string[];
  /** true quando é um script .cmd/.bat, que precisa do cmd.exe. */
  viaCmd: boolean;
}

export interface ResolveOptions {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  isFile?: (path: string) => boolean;
}

/** Lê uma variável de ambiente sem diferenciar maiúsculas (no Windows, PATH costuma vir como "Path"). */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** Fora do Windows, só o que dá para executar: um arquivo sem a permissão não esconde o bom de outra pasta. */
function defaultIsFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    if (process.platform !== "win32") accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

const isScript = (path: string) => /\.(cmd|bat)$/i.test(path);

/** Acha o programa de uma IA: a variável de teste, o PATH e, por fim, as pastas em que o instalador dele o põe. */
export function resolveProgram(ai: AiId, userArgs: string[], options: ResolveOptions): ResolvedCommand | null {
  const spec = AIS[ai];
  const windows = options.platform === "win32";
  const isFile = options.isFile ?? defaultIsFile;
  const override = envValue(options.env, spec.binEnv);
  if (override) return { file: override, args: userArgs, viaCmd: windows && isScript(override) };

  const join = windows ? win32.join : posix.join;
  const dirs = (envValue(options.env, "PATH") ?? "").split(windows ? ";" : ":").filter(Boolean);
  const extensions = windows
    ? (envValue(options.env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  const bases = [...dirs.map((dir) => join(dir, spec.program)), ...spec.fallbacks((name) => envValue(options.env, name), windows)];
  for (const base of bases) {
    for (const extension of extensions) {
      const candidate = base + extension.toLowerCase();
      if (isFile(candidate)) return { file: candidate, args: userArgs, viaCmd: windows && isScript(candidate) };
    }
  }
  return null;
}

const SAFE_CMD_ARG = /^[A-Za-z0-9_\-.:\\/=@,+]+$/;

/** Aspas no estilo do cmd.exe. Os argumentos vêm do próprio dono; `%` não é escapado. */
export function quoteForCmd(arg: string): string {
  return SAFE_CMD_ARG.test(arg) ? arg : `"${arg.replace(/"/g, '""')}"`;
}

/** Argumentos para `cmd.exe`: com /s, o cmd remove só as aspas de fora e roda o resto como está. */
export function cmdArguments(command: ResolvedCommand): string {
  const inner = [command.file, ...command.args].map(quoteForCmd).join(" ");
  return `/d /s /c "${inner}"`;
}

export function comspec(env: NodeJS.ProcessEnv): string {
  return envValue(env, "COMSPEC") ?? "cmd.exe";
}
