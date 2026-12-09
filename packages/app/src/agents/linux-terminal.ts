import { spawn } from "node:child_process";
import type { EventEmitter } from "node:events";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { posix } from "node:path";
import { SpawnFailure, type AgentWindow, type Spawner } from "./spawner.js";

/** Um terminal do Linux e como ele recebe o título, a pasta e o comando (sempre em array, sem string de shell). */
export interface LinuxTerminal {
  name: string;
  args(title: string, folder: string, command: string[]): string[];
}

/** O formato que quase todo terminal aceita: `-T título -e comando…`. A pasta vai pelo `cwd` do processo. */
const xtermStyle = (name: string): LinuxTerminal => ({ name, args: (title, _folder, command) => ["-T", title, "-e", ...command] });

/** Tentados nesta ordem quando nenhuma variável escolhe o terminal. */
export const LINUX_TERMINALS: readonly LinuxTerminal[] = [
  // O alternativo do Debian e do Ubuntu: só promete o -T e o -e.
  xtermStyle("x-terminal-emulator"),
  { name: "ptyxis", args: (_title, folder, command) => ["--new-window", `--working-directory=${folder}`, "--", ...command] },
  { name: "gnome-terminal", args: (title, folder, command) => [`--title=${title}`, `--working-directory=${folder}`, "--", ...command] },
  { name: "konsole", args: (title, folder, command) => ["--workdir", folder, "-p", `tabtitle=${title}`, "-e", ...command] },
  { name: "xfce4-terminal", args: (title, folder, command) => [`--title=${title}`, `--working-directory=${folder}`, "-x", ...command] },
  { name: "kitty", args: (title, folder, command) => ["--title", title, "--directory", folder, ...command] },
  { name: "alacritty", args: (title, folder, command) => ["--title", title, "--working-directory", folder, "-e", ...command] },
  { name: "wezterm", args: (_title, folder, command) => ["start", "--cwd", folder, "--", ...command] },
  { name: "foot", args: (title, folder, command) => [`--title=${title}`, `--working-directory=${folder}`, ...command] },
  xtermStyle("xterm"),
];

/**
 * Roda o invólucro e segura a janela quando ele sai com erro (os terminais do Linux fecham quando o comando termina; o
 * Windows Terminal já faz isso sozinho). O `TMPDIR` vem do app: o terminal pode nascer de outro processo (o
 * gnome-terminal-server), e o canal local fica no `tmpdir()`. Script fixo; tudo o que varia vai como argumento.
 */
export const HOLD_SCRIPT =
  `TMPDIR="$1"; export TMPDIR; shift; "$@"; code=$?; if [ "$code" -ne 0 ]; then ` +
  `printf '\\n[WorkForces] the agent exited with code %s. Press Enter to close this window.\\n' "$code"; read -r _; fi; exit "$code"`;

export function agentCommand(window: AgentWindow, cliPath: string, tmp: string): string[] {
  return [
    "/bin/sh",
    "-c",
    HOLD_SCRIPT,
    "workforces-agent",
    tmp,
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
}

/**
 * O terminal: `WF_TERMINAL`, depois `TERMINAL` (nome ou caminho; um desconhecido usa o formato do xterm), depois o primeiro
 * conhecido instalado. Variável que aponta para o que não existe cai para a lista.
 */
export function pickTerminal(env: NodeJS.ProcessEnv, which: (name: string) => string | null): { file: string; terminal: LinuxTerminal } | null {
  for (const chosen of [env.WF_TERMINAL, env.TERMINAL]) {
    if (!chosen) continue;
    const file = which(chosen);
    if (file === null) continue;
    const name = posix.basename(chosen);
    return { file, terminal: LINUX_TERMINALS.find((terminal) => terminal.name === name) ?? xtermStyle(name) };
  }
  for (const terminal of LINUX_TERMINALS) {
    const file = which(terminal.name);
    if (file !== null) return { file, terminal };
  }
  return null;
}

/**
 * O x-terminal-emulator do Debian e do Ubuntu aponta para o terminal de verdade, às vezes por um `.wrapper` que só entende
 * as opções do xterm e descarta as outras (o do XFCE perde o `--minimize`, #54). Quando ele leva a um terminal da lista, o
 * agente abre nesse terminal, com as opções dele; senão, segue pelo x-terminal-emulator.
 */
export function followAlternative(
  picked: { file: string; terminal: LinuxTerminal },
  realFile: string,
  which: (name: string) => string | null,
): { file: string; terminal: LinuxTerminal } {
  const name = posix.basename(realFile).replace(/\.wrapper$/, "");
  const known = LINUX_TERMINALS.find((terminal) => terminal.name === name && terminal.name !== picked.terminal.name);
  if (!known) return picked;
  const file = which(known.name);
  return file === null ? picked : { file, terminal: known };
}

/** A opção de abrir já minimizado, nos terminais que têm uma (#54). Os outros abrem na frente, como antes. */
const START_MINIMIZED: Readonly<Record<string, readonly string[]>> = {
  xterm: ["-iconic"],
  // Scripts que chamam o xterm passando os argumentos (o uxterm é o x-terminal-emulator do Ubuntu sem desktop).
  uxterm: ["-iconic"],
  lxterm: ["-iconic"],
  koi8rxterm: ["-iconic"],
  kitty: ["--start-as=minimized"],
  "xfce4-terminal": ["--minimize"],
};

/**
 * Os argumentos que fazem o terminal abrir minimizado, pelo nome do arquivo escolhido ou do arquivo real para onde ele
 * aponta (o x-terminal-emulator é um link para o terminal de verdade). Vazio se o terminal não tem a opção.
 */
export function startMinimizedArgs(file: string, realFile: string): string[] {
  return [...(START_MINIMIZED[posix.basename(file)] ?? START_MINIMIZED[posix.basename(realFile)] ?? [])];
}

function realPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/** O ambiente do terminal sem as variáveis do AppImage: com as bibliotecas dele, o terminal pode nem abrir. */
export function terminalEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { APPDIR, APPIMAGE: _image, ARGV0: _argv0, OWD: _owd, ...rest } = env;
  if (APPDIR && rest.LD_LIBRARY_PATH !== undefined) {
    const kept = rest.LD_LIBRARY_PATH.split(":").filter((dir) => dir !== "" && !dir.startsWith(APPDIR));
    if (kept.length > 0) rest.LD_LIBRARY_PATH = kept.join(":");
    else delete rest.LD_LIBRARY_PATH;
  }
  return rest;
}

function isExecutable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Um caminho com `/` vale como está; um nome é procurado nas pastas absolutas do PATH. */
function whichOnPath(env: NodeJS.ProcessEnv): (name: string) => string | null {
  return (name) => {
    if (name.includes("/")) return posix.isAbsolute(name) && isExecutable(name) ? name : null;
    for (const dir of (env.PATH ?? "").split(":")) {
      if (!posix.isAbsolute(dir)) continue;
      const candidate = posix.join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
    return null;
  };
}

/** Quanto o terminal tem de ficar de pé (ou sair com 0) para contar como aberto. */
export const TERMINAL_GRACE_MS = 1_500;

/**
 * Espera o terminal abrir de verdade. Um terminal que sai com erro logo depois de nascer (sem tela, argumento que ele não
 * entende) vira `spawn-failed` na hora, em vez de o app esperar o agente e dizer "veja na janela dele", que não existe.
 * Sair com 0 é abrir: o gnome-terminal e o wezterm pedem a janela a um servidor e saem.
 */
export function watchTerminal(child: EventEmitter & { unref(): void }, file: string, graceMs: number = TERMINAL_GRACE_MS): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (action: () => void) => {
      clearTimeout(timer);
      child.removeAllListeners("exit");
      action();
    };
    child.once("spawn", () => {
      child.unref();
      timer = setTimeout(() => settle(resolve), graceMs);
    });
    child.once("exit", (code: number | null, signal: string | null) => {
      settle(() => (code === 0 ? resolve() : reject(new SpawnFailure("spawn-failed", `o terminal ${file} saiu com ${code ?? signal}`))));
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      settle(() =>
        reject(
          error.code === "ENOENT" ? new SpawnFailure("no-linux-terminal", `não consegui abrir o terminal ${file}`) : new SpawnFailure("spawn-failed", error.message),
        ),
      );
    });
  });
}

/** Abre o agente num terminal instalado. Linux; no Windows é o `windowsTerminalSpawner`. */
export function linuxTerminalSpawner(cliPath: string): Spawner {
  return {
    async open(window) {
      const which = whichOnPath(process.env);
      const found = pickTerminal(process.env, which);
      if (found === null) throw new SpawnFailure("no-linux-terminal", "não encontrei um terminal instalado (defina WF_TERMINAL)");
      const picked = followAlternative(found, realPath(found.file), which);
      // A janela abre minimizada onde o terminal deixa: quem chamou continua no app e vê o agente no painel (#54).
      const args = [
        ...startMinimizedArgs(picked.file, realPath(picked.file)),
        ...picked.terminal.args(window.title, window.folder, agentCommand(window, cliPath, tmpdir())),
      ];
      const child = spawn(picked.file, args, { cwd: window.folder, detached: true, stdio: "ignore", env: terminalEnv(process.env) });
      await watchTerminal(child, picked.file);
    },
  };
}
