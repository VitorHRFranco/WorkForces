import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { join } from "node:path";
import { channelDir } from "../channel/path.js";

/** Variável de ambiente com o canal do hook: o `claude` a herda da ponte, e o comando do hook, do `claude` (#72). */
export const HOOK_ENV = "WORKFORCES_HOOK";
/** Quanto o comando do hook espera a ponte antes de desistir: ele nunca pode segurar o Claude. */
const HOOK_DEADLINE_MS = 800;

/** O que cada hook diz: Stop = terminou a vez; Notification de permissão ou ocioso = esperando você. */
const EVENTS: Record<string, "done" | "waiting"> = { stop: "done", notify: "waiting" };

/** Caminho com barras normais (o Node no Windows aceita), entre aspas: vale no bash que o Claude usa para os hooks. */
function quoted(path: string, platform: NodeJS.Platform): string {
  return `"${platform === "win32" ? path.replace(/\\/g, "/") : path}"`;
}

/**
 * O `--settings` da ponte (#72): só hooks, que se somam aos do usuário (os hooks se mesclam entre os níveis de
 * configuração). Assíncronos, para nunca atrasar o Claude.
 */
export function hookSettings(nodePath: string, cliPath: string, platform: NodeJS.Platform = process.platform): string {
  const command = (event: string) => ({ type: "command", command: `${quoted(nodePath, platform)} ${quoted(cliPath, platform)} hook ${event}`, async: true, timeout: 5 });
  return JSON.stringify({
    hooks: {
      Stop: [{ hooks: [command("stop")] }],
      Notification: [{ matcher: "permission_prompt|idle_prompt", hooks: [command("notify")] }],
    },
  });
}

/** Um canal novo e aleatório para os hooks de uma sessão: named pipe no Windows, socket Unix na pasta dos canais. */
export function hookSocketPath(id: string = randomBytes(16).toString("hex"), platform: NodeJS.Platform = process.platform): string {
  const name = `workforces-hook-${id}`;
  return platform === "win32" ? channelDir(platform) + name : join(channelDir(platform), name);
}

/** Escuta os hooks desta sessão; cada conexão manda uma linha (`stop` ou `notify`). */
export function startHookListener(path: string, onEvent: (kind: "done" | "waiting") => void): Promise<{ path: string; close(): void }> {
  if (process.platform !== "win32") {
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
    rmSync(path, { force: true });
  }
  const server: Server = createServer((socket) => {
    let text = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > 64) socket.destroy();
    });
    socket.on("end", () => {
      const kind = EVENTS[text.trim()];
      if (kind) onEvent(kind);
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
export function runHookCommand(event: string, env: NodeJS.ProcessEnv): Promise<void> {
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
    socket.on("connect", () => socket.end(`${event}\n`));
  });
}
