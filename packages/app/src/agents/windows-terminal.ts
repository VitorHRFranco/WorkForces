import { execFile, spawn } from "node:child_process";
import { statSync } from "node:fs";
import { posix, win32 } from "node:path";
import { SpawnFailure, type AgentWindow, type Spawner } from "./spawner.js";

/** Os argumentos do `wt.exe`, sempre em array, sem montar string de shell. */
export function windowCommand(window: AgentWindow, cliPath: string): string[] {
  const args = [
    "-w",
    "new",
    "--title",
    window.title,
    "--suppressApplicationTitle",
    "-d",
    window.folder,
    window.node,
    cliPath,
    "claude",
    "--agent-id",
    window.agentId,
    "--channel",
    window.channelId,
    // Depois do canal, o resto vai para o `claude`.
    ...(window.resume ? ["--continue"] : []),
  ];
  // O Windows Terminal usa ";" para separar comandos.
  if (args.some((arg) => arg.includes(";"))) throw new SpawnFailure("spawn-failed", "o Windows Terminal não aceita ; no caminho");
  return args;
}

/**
 * Abre a janela pelo Windows Terminal (`wt.exe`), que dá ao agente um terminal de verdade.
 * O conhost.exe não serve: aberto pelo Node, ele falha com acesso negado.
 */
export function windowsTerminalSpawner(cliPath: string): Spawner {
  return {
    async open(window) {
      const args = windowCommand(window, cliPath);
      await new Promise<void>((resolve, reject) => {
        const child = spawn("wt.exe", args, { detached: true, stdio: "ignore" });
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
        child.once("error", (error: NodeJS.ErrnoException) => {
          reject(
            error.code === "ENOENT"
              ? new SpawnFailure("no-terminal", "não encontrei o Windows Terminal (wt.exe)")
              : new SpawnFailure("spawn-failed", error.message),
          );
        });
      });
    },
  };
}

/** O que o `cmd` interpretaria dentro das aspas: um caminho com isso não vai para o console quieto. */
const CMD_SPECIAL = /["%^&|<>!\r\n]/;

/**
 * A linha do `cmd /s /c` que abre o agente num console minimizado e sem ativar (`start /min`), só nos testes locais (#79).
 * Todas as janelas do Windows Terminal moram num processo só, que já tem o direito ao foco: a janela nova do `wt` fica
 * ativa mesmo aberta por um processo em segundo plano. O console comum do `start /min` não.
 */
export function quietConsoleLine(window: AgentWindow, cliPath: string): string {
  const parts = [window.title, window.folder, window.node, cliPath, window.agentId, window.channelId];
  if (parts.some((part) => CMD_SPECIAL.test(part))) throw new SpawnFailure("spawn-failed", "caminho com caractere especial do cmd");
  const tail = ["claude", "--agent-id", window.agentId, "--channel", window.channelId, ...(window.resume ? ["--continue"] : [])].join(" ");
  return `"start "${window.title}" /min /d "${window.folder}" "${window.node}" "${cliPath}" ${tail}"`;
}

export interface QuietConsoleDeps {
  /** O arquivo existe? Sem o Node ou o cli.js, o `start` cairia na caixa de erro do Windows, que toma o foco. */
  exists?: (path: string) => boolean;
  /** Roda o `cmd /s /c` e devolve o código de saída (sem `/wait`, o `start` sai logo depois de abrir). */
  run?: (line: string) => Promise<number>;
  /** Anota o título da janela aberta, para a limpeza do e2e fechá-la pelo nome exato. */
  record?: (title: string) => void;
}

function runStart(line: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn("cmd.exe", ["/d", "/s", "/c", line], { stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true });
    child.once("error", (error: Error) => reject(new SpawnFailure("spawn-failed", error.message)));
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** O agente num console minimizado que não tira o foco de quem usa o PC: só nos testes locais (#79). */
export function quietConsoleSpawner(cliPath: string, deps: QuietConsoleDeps = {}): Spawner {
  const exists = deps.exists ?? fileExists;
  const run = deps.run ?? runStart;
  return {
    async open(window) {
      const line = quietConsoleLine(window, cliPath);
      for (const path of [window.node, cliPath]) {
        if (!exists(path)) throw new SpawnFailure("spawn-failed", `não encontrei ${path}`);
      }
      const code = await run(line);
      if (code !== 0) throw new SpawnFailure("spawn-failed", `start saiu com ${code}`);
      deps.record?.(window.title);
    },
  };
}

const RUN_TIMEOUT_MS = 5_000;
const MIN_NODE = [22, 12];
/** Imprime o executável real e a versão: um atalho `node.exe` (Scoop, Volta) abre o Node de verdade como filho, e cada agente seria contado duas vezes. */
const PROBE = "process.stdout.write(process.execPath + '\\n' + process.versions.node)";

function runDefault(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: RUN_TIMEOUT_MS }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

function isFileDefault(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function versionAtLeast(version: string, min: number[]): boolean {
  const match = /^(\d+)\.(\d+)\./.exec(version.trim());
  if (!match) return false;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  return major > min[0]! || (major === min[0] && minor >= min[1]!);
}

/** Os caminhos de cada sistema pelo nome, e não pelos do processo: assim os testes dos dois valem em qualquer máquina. */
const pathsOf = (platform: NodeJS.Platform) => (platform === "win32" ? win32 : posix);

/** O primeiro `node.exe` (`node` fora do Windows) do PATH. A busca é feita aqui: o `where.exe` lista a pasta atual antes do PATH e escreve na página de código OEM (acento quebra). */
function nodeOnPath(env: NodeJS.ProcessEnv, exists: (path: string) => boolean, platform: NodeJS.Platform): string | null {
  const { delimiter, isAbsolute, join } = pathsOf(platform);
  const key = Object.keys(env).find((name) => name.toLowerCase() === "path");
  const value = key === undefined ? undefined : env[key];
  if (!value) return null;
  const file = platform === "win32" ? "node.exe" : "node";
  for (const dir of value.split(delimiter)) {
    if (dir === "" || !isAbsolute(dir)) continue;
    const candidate = join(dir, file);
    if (exists(candidate)) return candidate;
  }
  return null;
}

/**
 * O Node do sistema que roda o invólucro e o escritório hospedado: `WF_NODE`, ou o primeiro `node.exe` (`node` fora do
 * Windows) do PATH. Precisa ser 22.12 ou mais novo. Devolve o executável real, informado pelo próprio Node. Qualquer
 * falha dá null (o app explica o que instalar).
 */
export async function findNode(
  env: NodeJS.ProcessEnv = process.env,
  run: (file: string, args: string[]) => Promise<string> = runDefault,
  exists: (path: string) => boolean = isFileDefault,
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  try {
    const candidate = env.WF_NODE || nodeOnPath(env, exists, platform);
    if (!candidate) return null;
    const lines = (await run(candidate, ["-e", PROBE])).split(/\r?\n/).map((line) => line.trim());
    if (lines.length !== 2 || lines[0] === "" || !pathsOf(platform).isAbsolute(lines[0]!)) return null;
    return versionAtLeast(lines[1]!, MIN_NODE) ? lines[0]! : null;
  } catch {
    return null;
  }
}
