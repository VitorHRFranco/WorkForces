import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HOLD_SCRIPT, LINUX_TERMINALS, TERMINAL_GRACE_MS, agentCommand, followAlternative, pickTerminal, startMinimizedArgs, terminalEnv, watchTerminal } from "../src/agents/linux-terminal.js";
import { SpawnFailure, windowTitle, type AgentWindow } from "../src/agents/spawner.js";

const CLI = "/opt/WorkForces/resources/runtime/bridge/cli.js";
const AGENT = "123e4567-e89b-42d3-a456-426614174000";
const CHANNEL = "ab".repeat(16);

function agentWindow(folder: string, resume = false): AgentWindow {
  return { ai: "claude", folder, title: windowTitle("loja", AGENT), node: "/opt/WorkForces/node", agentId: AGENT, channelId: CHANNEL, resume };
}

describe("comando do agente no Linux", () => {
  it("o sh fixo recebe o tmp e o invólucro como argumentos, com o --resume no fim", () => {
    const folder = `/home/u/a "b" $HOME; rm -rf`;
    const command = agentCommand(agentWindow(folder, true), CLI, "/tmp");
    expect(command).toEqual([
      "/bin/sh",
      "-c",
      HOLD_SCRIPT,
      "workforces-agent",
      "/tmp",
      "/opt/WorkForces/node",
      CLI,
      "claude",
      "--agent-id",
      AGENT,
      "--channel",
      CHANNEL,
      "--resume",
    ]);
    // A pasta nem entra no comando (vai no cwd e nos argumentos do terminal), e o script é fixo.
    expect(command.join(" ")).not.toContain("rm -rf");
  });

  it("a IA escolhida vai no comando (#9)", () => {
    expect(agentCommand({ ...agentWindow("/p"), ai: "gemini" }, CLI, "/tmp")).toContain("gemini");
  });

  it("sem resume, termina no canal", () => {
    expect(agentCommand(agentWindow("/p"), CLI, "/tmp").at(-1)).toBe(CHANNEL);
  });
});

describe("argumentos de cada terminal", () => {
  const T = "WorkForces · a · 1234";
  const D = "/home/u/Meu Projeto";
  const C = ["/bin/sh", "-c", "X"];
  const args = (name: string) => {
    const terminal = LINUX_TERMINALS.find((candidate) => candidate.name === name);
    if (!terminal) throw new Error(`sem ${name}`);
    return terminal.args(T, D, C);
  };

  it("a lista e a ordem", () => {
    expect(LINUX_TERMINALS.map((terminal) => terminal.name)).toEqual([
      "x-terminal-emulator",
      "ptyxis",
      "gnome-terminal",
      "konsole",
      "xfce4-terminal",
      "kitty",
      "alacritty",
      "wezterm",
      "foot",
      "xterm",
    ]);
  });
  it("x-terminal-emulator", () => expect(args("x-terminal-emulator")).toEqual(["-T", T, "-e", ...C]));
  it("ptyxis", () => expect(args("ptyxis")).toEqual(["--new-window", `--working-directory=${D}`, "--", ...C]));
  it("gnome-terminal", () => expect(args("gnome-terminal")).toEqual([`--title=${T}`, `--working-directory=${D}`, "--", ...C]));
  it("konsole", () => expect(args("konsole")).toEqual(["--workdir", D, "-p", `tabtitle=${T}`, "-e", ...C]));
  it("xfce4-terminal", () => expect(args("xfce4-terminal")).toEqual([`--title=${T}`, `--working-directory=${D}`, "-x", ...C]));
  it("kitty", () => expect(args("kitty")).toEqual(["--title", T, "--directory", D, ...C]));
  it("alacritty", () => expect(args("alacritty")).toEqual(["--title", T, "--working-directory", D, "-e", ...C]));
  it("wezterm", () => expect(args("wezterm")).toEqual(["start", "--cwd", D, "--", ...C]));
  it("foot", () => expect(args("foot")).toEqual([`--title=${T}`, `--working-directory=${D}`, ...C]));
  it("xterm", () => expect(args("xterm")).toEqual(["-T", T, "-e", ...C]));
});

describe("escolha do terminal", () => {
  const installed =
    (...paths: string[]) =>
    (name: string): string | null =>
      paths.find((path) => path === name || path.endsWith(`/${name}`)) ?? null;

  it("WF_TERMINAL com um conhecido usa os argumentos dele", () => {
    const picked = pickTerminal({ WF_TERMINAL: "konsole" }, installed("/usr/bin/konsole", "/usr/bin/xterm"));
    expect(picked?.file).toBe("/usr/bin/konsole");
    expect(picked?.terminal.name).toBe("konsole");
  });
  it("TERMINAL com um desconhecido usa o formato do xterm e o caminho dado", () => {
    const picked = pickTerminal({ TERMINAL: "/opt/st/bin/st" }, installed("/opt/st/bin/st"));
    expect(picked?.file).toBe("/opt/st/bin/st");
    expect(picked?.terminal.args("t", "/d", ["c"])).toEqual(["-T", "t", "-e", "c"]);
  });
  it("WF_TERMINAL ganha da TERMINAL", () => {
    expect(pickTerminal({ WF_TERMINAL: "kitty", TERMINAL: "foot" }, installed("/usr/bin/kitty", "/usr/bin/foot"))?.terminal.name).toBe("kitty");
  });
  it("variável apontando para o que não existe cai para a lista", () => {
    expect(pickTerminal({ WF_TERMINAL: "/nao/existe" }, installed("/usr/bin/xterm"))?.terminal.name).toBe("xterm");
  });
  it("sem variável, o primeiro da lista que estiver instalado", () => {
    expect(pickTerminal({}, installed("/usr/bin/xterm", "/usr/bin/gnome-terminal"))?.terminal.name).toBe("gnome-terminal");
  });
  it("sem nenhum terminal, null", () => {
    expect(pickTerminal({}, installed())).toBeNull();
  });
});

describe("abrir a janela do agente minimizada (#54)", () => {
  it("os terminais que aceitam: xterm (e os que levam a ele), kitty e xfce4-terminal", () => {
    expect(startMinimizedArgs("/usr/bin/xterm", "/usr/bin/xterm")).toEqual(["-iconic"]);
    expect(startMinimizedArgs("/usr/bin/kitty", "/usr/bin/kitty")).toEqual(["--start-as=minimized"]);
    expect(startMinimizedArgs("/usr/bin/xfce4-terminal", "/usr/bin/xfce4-terminal")).toEqual(["--minimize"]);
  });

  it("o x-terminal-emulator vale pelo terminal para onde ele aponta", () => {
    // No Ubuntu do WSL: x-terminal-emulator → /etc/alternatives → /usr/bin/uxterm, um script que chama o xterm.
    expect(startMinimizedArgs("/usr/bin/x-terminal-emulator", "/usr/bin/uxterm")).toEqual(["-iconic"]);
    expect(startMinimizedArgs("/usr/bin/x-terminal-emulator", "/usr/bin/lxterm")).toEqual(["-iconic"]);
    // No Ubuntu com desktop aponta para o invólucro do GNOME Terminal, que não tem a opção.
    expect(startMinimizedArgs("/usr/bin/x-terminal-emulator", "/usr/bin/gnome-terminal.wrapper")).toEqual([]);
  });

  it("o x-terminal-emulator que leva a um terminal conhecido vira esse terminal, com as opções dele", () => {
    // No Xubuntu (conferido no app real): x-terminal-emulator → xfce4-terminal.wrapper, um script que descarta o --minimize.
    const which = (name: string) => (name === "xfce4-terminal" ? "/usr/bin/xfce4-terminal" : null);
    const picked = pickTerminal({}, (name) => (name === "x-terminal-emulator" ? "/usr/bin/x-terminal-emulator" : null))!;
    const followed = followAlternative(picked, "/usr/bin/xfce4-terminal.wrapper", which);
    expect(followed.file).toBe("/usr/bin/xfce4-terminal");
    expect(followed.terminal.name).toBe("xfce4-terminal");
    expect(startMinimizedArgs(followed.file, followed.file)).toEqual(["--minimize"]);
    // O link direto para o kitty também vale.
    const kitty = followAlternative(picked, "/usr/bin/kitty", (name) => (name === "kitty" ? "/usr/bin/kitty" : null));
    expect(kitty.terminal.name).toBe("kitty");
  });

  it("o x-terminal-emulator que leva a um desconhecido (ou ao uxterm) fica como está", () => {
    const picked = { file: "/usr/bin/x-terminal-emulator", terminal: LINUX_TERMINALS[0]! };
    expect(followAlternative(picked, "/usr/bin/uxterm", () => "/usr/bin/uxterm")).toBe(picked);
    expect(followAlternative(picked, "/usr/bin/meu-terminal", () => "/usr/bin/meu-terminal")).toBe(picked);
    // O terminal para onde aponta sumiu do PATH: segue pelo x-terminal-emulator.
    expect(followAlternative(picked, "/usr/bin/xfce4-terminal.wrapper", () => null)).toBe(picked);
  });

  it("os que não têm a opção abrem como antes", () => {
    for (const name of ["gnome-terminal", "ptyxis", "konsole", "alacritty", "wezterm", "foot", "meu-terminal"]) {
      expect(startMinimizedArgs(`/usr/bin/${name}`, `/usr/bin/${name}`)).toEqual([]);
    }
  });
});

describe("ambiente do terminal", () => {
  it("tira as variáveis do AppImage e as bibliotecas dele do LD_LIBRARY_PATH", () => {
    expect(
      terminalEnv({ APPDIR: "/tmp/.mount_X", APPIMAGE: "/a.AppImage", ARGV0: "w", OWD: "/", LD_LIBRARY_PATH: "/tmp/.mount_X/usr/lib:/opt/lib", HOME: "/home/u" }),
    ).toEqual({ LD_LIBRARY_PATH: "/opt/lib", HOME: "/home/u" });
  });
  it("LD_LIBRARY_PATH só com as do AppImage some", () => {
    expect(terminalEnv({ APPDIR: "/tmp/.mount_X", LD_LIBRARY_PATH: "/tmp/.mount_X/usr/lib" })).toEqual({});
  });
  it("fora do AppImage, nada muda", () => {
    expect(terminalEnv({ LD_LIBRARY_PATH: "/opt/lib", HOME: "/home/u" })).toEqual({ LD_LIBRARY_PATH: "/opt/lib", HOME: "/home/u" });
  });
});

describe.skipIf(process.platform === "win32")("o script do sh de verdade", () => {
  const run = (exit: number, input?: string) =>
    spawnSync("/bin/sh", ["-c", HOLD_SCRIPT, "x", "/tmp/wf-teste", "/bin/sh", "-c", `printf "%s" "$TMPDIR"; exit ${exit}`], {
      encoding: "utf8",
      ...(input !== undefined ? { input } : {}),
    });

  it("com erro, mostra o código e espera o Enter; o TMPDIR é o do app", () => {
    const result = run(3, "\n");
    expect(result.status).toBe(3);
    expect(result.stdout.startsWith("/tmp/wf-teste")).toBe(true);
    expect(result.stdout).toContain("exited with code 3");
    expect(result.stdout).toContain("Press Enter");
  });
  it("sem erro, sai direto", () => {
    const result = run(0);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("/tmp/wf-teste");
  });
});

describe("o terminal que morre logo depois de abrir (revisão do #16)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const child = () => Object.assign(new EventEmitter(), { unref: vi.fn() });

  it("vivo depois do prazo: abriu", async () => {
    vi.useFakeTimers();
    const terminal = child();
    const opened = watchTerminal(terminal, "/usr/bin/xterm");
    terminal.emit("spawn");
    await vi.advanceTimersByTimeAsync(TERMINAL_GRACE_MS);
    await expect(opened).resolves.toBeUndefined();
    expect(terminal.unref).toHaveBeenCalled();
  });

  it("saiu com 0 logo (o gnome-terminal pede a janela ao servidor e sai): abriu", async () => {
    const terminal = child();
    const opened = watchTerminal(terminal, "/usr/bin/gnome-terminal");
    terminal.emit("spawn");
    terminal.emit("exit", 0, null);
    await expect(opened).resolves.toBeUndefined();
  });

  it("saiu com erro ou por sinal antes do prazo: spawn-failed, sem esperar a resposta do agente", async () => {
    for (const [code, signal] of [[1, null], [null, "SIGSEGV"]] as const) {
      const terminal = child();
      const opened = watchTerminal(terminal, "/usr/bin/xterm");
      terminal.emit("spawn");
      terminal.emit("exit", code, signal);
      const error = await opened.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SpawnFailure);
      expect((error as SpawnFailure).reason).toBe("spawn-failed");
      expect((error as SpawnFailure).message).toContain("/usr/bin/xterm");
    }
  });

  it("terminal que não existe: no-linux-terminal; outro erro: spawn-failed", async () => {
    const missing = child();
    const a = watchTerminal(missing, "/x");
    missing.emit("error", Object.assign(new Error("nope"), { code: "ENOENT" }));
    await expect(a).rejects.toMatchObject({ reason: "no-linux-terminal" });
    const denied = child();
    const b = watchTerminal(denied, "/x");
    denied.emit("error", Object.assign(new Error("EACCES"), { code: "EACCES" }));
    await expect(b).rejects.toMatchObject({ reason: "spawn-failed" });
  });
});
