import type { AiId } from "@workforces/protocol";
import { posix, win32 } from "node:path";

/** O que muda de uma IA para outra; o resto da ponte (PTY, espelho, máscara, canal, quem digita) é o mesmo. */
export interface AiSpec {
  /** O programa procurado no PATH. */
  program: string;
  /** A variável que o troca por outro (testes). */
  binEnv: string;
  /** Onde o instalador dele o põe quando o PATH do app não tem a pasta: caminhos sem a extensão. */
  fallbacks(value: (name: string) => string | undefined, windows: boolean): string[];
  /** O que faz o programa voltar à última conversa da pasta (o `--resume` da ponte). */
  resumeArgs: string[];
  /** Variáveis só desta sessão; a que a pessoa já definiu fica como está. */
  env: Record<string, string>;
  /** O aviso vem dos hooks do Claude (#72); nas outras, do estado que o programa diz no terminal. */
  hooks: boolean;
}

/** As pastas de dentro de `base`; nada se ela não for um caminho absoluto. */
const under = (base: string | undefined, windows: boolean, ...paths: string[][]): string[] => {
  const path = windows ? win32 : posix;
  return base && path.isAbsolute(base) ? paths.map((parts) => path.join(base, ...parts)) : [];
};

export const AIS: Record<AiId, AiSpec> = {
  claude: {
    program: "claude",
    binEnv: "WORKFORCES_CLAUDE_BIN",
    // No Linux, o instalador põe o `claude` em ~/.local/bin (ou, nos antigos, em ~/.claude/local), e a sessão gráfica nem
    // sempre tem essas pastas no PATH (#16).
    fallbacks: (value, windows) => (windows ? [] : under(value("HOME"), false, [".local", "bin", "claude"], [".claude", "local", "claude"])),
    resumeArgs: ["--continue"],
    env: {},
    hooks: true,
  },
  codex: {
    program: "codex",
    binEnv: "WORKFORCES_CODEX_BIN",
    fallbacks: (value, windows) =>
      windows
        ? // O instalador oficial e o npm.
          [...under(value("LOCALAPPDATA"), true, ["Programs", "OpenAI", "Codex", "bin", "codex"]), ...under(value("APPDATA"), true, ["npm", "codex"])]
        : under(value("HOME"), false, [".local", "bin", "codex"], [".npm-global", "bin", "codex"]),
    // Sem conversa na pasta, ele abre uma nova.
    resumeArgs: ["resume", "--last"],
    env: {},
    hooks: false,
  },
  // O Gemini CLI virou o Antigravity: o programa é o `agy`.
  gemini: {
    program: "agy",
    binEnv: "WORKFORCES_GEMINI_BIN",
    fallbacks: (value, windows) => (windows ? under(value("LOCALAPPDATA"), true, ["agy", "bin", "agy"]) : under(value("HOME"), false, [".local", "bin", "agy"])),
    resumeArgs: ["--continue"],
    // Ele só diz o estado a um terminal que responde que o entende: aqui quem lê é a ponte. `brief` encurta a mensagem,
    // que a ponte ignora de todo modo.
    env: { AGY_CLI_OSC7501: "on", AGY_CLI_OSC7501_MESSAGES: "brief" },
    hooks: false,
  },
};
