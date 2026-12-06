import { createInterface } from "node:readline";
import { configFromServerJson, loadServerJson, updateServerJson } from "./dedicated-config.js";
import { runConsoleCommand } from "./dedicated-console.js";
import { startServer } from "./server.js";

/**
 * O WorkForces Server dedicado (#45): lê ou cria o `server.json` da pasta atual, sobe o escritório com HTTPS próprio em todas
 * as redes e atende os comandos digitados no console (op, deop, kick, password, stop, help).
 */
export async function main(dir: string = process.cwd()): Promise<void> {
  const loaded = loadServerJson(dir);
  if (!loaded.ok) {
    console.error(loaded.error);
    process.exit(2);
  }
  if (loaded.created) console.log("created server.json with the defaults; edit it and restart to change the name, port, password or admins");
  const json = loaded.json;
  const config = configFromServerJson(dir, json);
  let server;
  try {
    server = await startServer(config, { log: (message) => console.log(message) });
  } catch (error) {
    console.error((error as NodeJS.ErrnoException).code === "EADDRINUSE" ? `port ${config.port} is already in use` : (error as Error).message);
    process.exit(1);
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
      if (result.reply) console.log(result.reply);
      if (result.exit !== undefined) process.exit(result.exit);
    });
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void stop().then(() => process.exit(0)));
  }
}

if (import.meta.main) void main();
