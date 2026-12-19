import { randomBytes } from "node:crypto";
import { preparePrivateDir, removeStaleSocket } from "../channel/server.js";
import { connect, createServer, type Server } from "node:net";
import { join } from "node:path";
import { channelDir } from "../channel/path.js";
import type { StatusLine } from "../quota/claude.js";

/** Variável de ambiente com o canal do hook: o `claude` a herda da ponte, e o comando do hook, do `claude` (#72). */
export const HOOK_ENV = "WORKFORCES_HOOK";
/** Quanto o comando do hook espera a ponte antes de desistir: ele nunca pode segurar o Claude. */
const HOOK_DEADLINE_MS = 800;

/** O que cada hook diz: Stop = terminou a vez; Notification de permissão ou ocioso = esperando você. */
const EVENTS: Record<string, "done" | "waiting"> = { stop: "done", notify: "waiting" };

/**
 * Caminho com barras normais (o Node no Windows aceita) entre aspas simples POSIX: o sh e o bash (o Claude roda os hooks
 * no bash, também no Windows) não expandem nada ali dentro, nem `$`, crase ou aspas do nome de uma pasta.
 */
function quoted(path: string, platform: NodeJS.Platform): string {
  const plain = platform === "win32" ? path.replace(/\\/g, "/") : path;
  return `'${plain.replace(/'/g, "'\\''")}'`;
}

/** O comando da ponte que o Claude roda: `node cli.js <o que fazer>`. */
export function selfCommand(nodePath: string, cliPath: string, what: string, platform: NodeJS.Platform = process.platform): string {
  return `${quoted(nodePath, platform)} ${quoted(cliPath, platform)} ${what}`;
}

/**
 * O `--settings` da ponte (#72): hooks, que se somam aos do usuário (os hooks se mesclam entre os níveis de
 * configuração), e a linha de status que lê a cota (#92). Os hooks são assíncronos, para nunca atrasar o Claude.
 */
export function hookSettings(nodePath: string, cliPath: string, platform: NodeJS.Platform = process.platform, statusLine: StatusLine | null = null): string {
  const command = (event: string) => ({ type: "command", command: selfCommand(nodePath, cliPath, `hook ${event}`, platform), async: true, timeout: 5 });
  return JSON.stringify({
    ...(statusLine ? { statusLine } : {}),
    hooks: {
      Stop: [{ hooks: [command("stop")] }],
      // Só quando ele para no meio da vez para perguntar (permissão, pergunta de um MCP). O "ocioso" vem sempre depois de um
      // Stop que ninguém respondeu: seria um segundo aviso do mesmo fim de vez.
      Notification: [{ matcher: "permission_prompt|elicitation_dialog", hooks: [command("notify")] }],
    },
  });
}

/** Um canal novo e aleatório para os hooks de uma sessão: named pipe no Windows, socket Unix na pasta dos canais. */
export function hookSocketPath(id: string = randomBytes(16).toString("hex"), platform: NodeJS.Platform = process.platform): string {
  const name = `workforces-hook-${id}`;
  return platform === "win32" ? channelDir(platform) + name : join(channelDir(platform), name);
}

/** A maior linha aceita: a da cota (#92), que leva um JSON pequeno. */
const MAX_LINE = 2048;

/**
 * Escuta os hooks desta sessão; cada conexão manda uma linha: a cota (`quota <json>`, #92) ou o evento (`stop` ou `notify`) e a hora em que o Claude
 * rodou o hook (ms desde 1970), que diz se o dono já digitou depois disso.
 */
export function startHookListener(path: string, onEvent: (kind: "done" | "waiting", startedAt?: number) => void, onQuota?: (json: string) => void): Promise<{ path: string; close(): void }> {
  if (process.platform !== "win32") {
    // A mesma pasta só deste usuário dos canais (0700, conferida): ninguém mais conecta nem troca o socket.
    preparePrivateDir(join(path, ".."));
    removeStaleSocket(path);
  }
  const server: Server = createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > MAX_LINE) socket.destroy();
    });
    socket.on("end", () => {
      if (text.startsWith("quota ")) return onQuota?.(text.slice("quota ".length));
      const [event = "", at] = text.trim().split(" ");
      const kind = EVENTS[event];
      const startedAt = Number(at);
      if (kind) onEvent(kind, Number.isFinite(startedAt) && at !== undefined ? startedAt : undefined);
    });
    socket.on("error", () => {});
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => {
      server.off("error", reject);
      resolve({ path, close: () => server.close() });
    });
  });
}

/**
 * O comando `workforces hook <evento>`, que o Claude roda: manda uma linha à ponte e sai. Sem a ponte (o `claude` rodando
 * fora do WorkForces) ou com ela morta, termina rápido e calado: um hook nunca atrapalha o Claude.
 */
export function runHookCommand(event: string, env: NodeJS.ProcessEnv, startedAt: number = Math.round(performance.timeOrigin)): Promise<void> {
  return tellBridge(`${event} ${startedAt}`, env);
}

/** Uma linha à ponte desta sessão, pelo canal dos hooks; sem ela, ou com ela travada, termina calado. */
export function tellBridge(line: string, env: NodeJS.ProcessEnv): Promise<void> {
  const path = env[HOOK_ENV];
  if (!path) return Promise.resolve();
  return new Promise((resolve) => {
    const socket = connect(path);
    const done = () => {
      clearTimeout(timer);
      socket.destroy();
      resolve();
    };
    const timer = setTimeout(done, HOOK_DEADLINE_MS);
    socket.on("error", done);
    socket.on("close", done);
    socket.on("connect", () => socket.end(`${line}\n`));
  });
}
