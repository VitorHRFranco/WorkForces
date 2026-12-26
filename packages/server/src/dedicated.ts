import { createInterface } from "node:readline";
import { configFromServerJson, loadServerJson, planTooSmallText, renameAdmin, updateServerJson } from "./dedicated-config.js";
import { runConsoleCommand } from "./dedicated-console.js";
import { PlanTooSmallError, startServer } from "./server.js";

/**
 * Escreve a mensagem e só sai depois de ela ir embora: no Linux, com a saída num pipe (systemd), `process.exit` logo depois
 * de um `console.log` pode perder a mensagem.
 */
function exitAfter(code: number, message: string, stream: NodeJS.WriteStream = code === 0 ? process.stdout : process.stderr): void {
  stream.write(message ? `${message}
` : "", () => process.exit(code));
}

/**
 * O WorkForces Server dedicado (#45): lê ou cria o `server.json` da pasta atual, sobe o escritório com HTTPS próprio em todas
 * as redes e atende os comandos digitados no console (op, deop, kick, password, stop, help).
 */
export async function main(dir: string = process.cwd()): Promise<void> {
  const loaded = loadServerJson(dir);
  if (!loaded.ok) return exitAfter(2, loaded.error);
  if (loaded.created) console.log("created server.json with the defaults; edit it and restart to change the name, port, password or admins");
  const json = loaded.json;
  const config = configFromServerJson(dir, json);
  let server;
  try {
    server = await startServer(config, {
      log: (message) => console.log(message),
      // O admin que troca de nome continua admin depois de reiniciar: o nome novo vai para o server.json.
      onAdminRenamed: (from, to) => {
        const admins = renameAdmin(json, from, to);
        if (admins === null) return;
        json.admins = admins;
        try {
          updateServerJson(dir, { admins });
        } catch (error) {
          console.error(`could not save server.json: ${(error as Error).message}`);
        }
      },
    });
  } catch (error) {
    if (error instanceof PlanTooSmallError) return exitAfter(2, planTooSmallText(json.plan, error));
    return exitAfter(1, (error as NodeJS.ErrnoException).code === "EADDRINUSE" ? `port ${config.port} is already in use` : (error as Error).message);
  }
  console.log("type help for the console commands");
  const running = server;
  const input = createInterface({ input: process.stdin });
  let stopping = false;
  const stop = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    input.close();
    await running.app.close().catch(() => {});
  };
  input.on("line", (line) => {
    void runConsoleCommand(line, { server: running, json, save: (patch) => updateServerJson(dir, patch), stop }).then((result) => {
      if (result.exit !== undefined) return exitAfter(result.exit, result.reply, process.stdout);
      if (result.reply) console.log(result.reply);
    });
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void stop().then(() => exitAfter(0, "")));
  }
}

if (import.meta.main) void main();
