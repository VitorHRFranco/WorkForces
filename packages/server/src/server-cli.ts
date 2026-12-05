import { existsSync } from "node:fs";
import { join } from "node:path";
import { createAccountServices, disableUser } from "./accounts/index.js";
import { ServerConfigError, loadServerConfig, type ServerConfig } from "./config.js";
import { openDb } from "./db.js";
import { startServer } from "./server.js";

export interface CliOutput {
  log(message: string): void;
  error(message: string): void;
}

const USAGE = `usage: workforces-server <command>

commands:
  start                 starts the office (configured through the WF_* variables)
  user disable <name>   disables an account and drops its connections
`;

/** Devolve o código de saída, ou null quando o servidor fica rodando. */
export async function runServerCli(args: string[], env: NodeJS.ProcessEnv, out: CliOutput): Promise<number | null> {
  const [command, ...rest] = args;
  const isStart = command === "start" && rest.length === 0;
  const isDisable = command === "user" && rest[0] === "disable" && rest.length === 2;
  if (!isStart && !isDisable) {
    if (command && command !== "help" && command !== "--help" && command !== "-h") {
      out.error(USAGE);
      return 2;
    }
    out.log(USAGE);
    return 0;
  }

  let config: ServerConfig;
  try {
    config = loadServerConfig(env);
  } catch (error) {
    if (!(error instanceof ServerConfigError)) throw error;
    out.error(`workforces-server: ${error.message}`);
    return 2;
  }

  if (isStart) {
    let server: Awaited<ReturnType<typeof startServer>>;
    try {
      server = await startServer(config, { log: (message) => out.log(`[workforces] ${message}`) });
    } catch (error) {
      if (error instanceof ServerConfigError) {
        out.error(`workforces-server: ${error.message}`);
        return 2;
      }
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
      out.error(`workforces-server: port ${config.port} is already in use (WF_PORT)`);
      return 1;
    }
    const stop = () => void server.app.close().then(() => process.exit(0), () => process.exit(1));
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return null;
  }
  return disableByName(join(config.dataDir, "workforces.db"), rest[1]!, out);
}

function disableByName(dbFile: string, name: string, out: CliOutput): number {
  if (!existsSync(dbFile)) {
    out.error(`workforces-server: database not found at ${dbFile}`);
    return 1;
  }
  const db = openDb(dbFile);
  try {
    const accounts = createAccountServices(db, Date.now);
    const user = accounts.users.byNameIncludingDisabled(name);
    if (!user) {
      out.error(`workforces-server: account not found: ${name}`);
      return 1;
    }
    disableUser(accounts, user.id);
    out.log(`account ${user.name} disabled; open connections drop within 30 s`);
    return 0;
  } finally {
    db.close();
  }
}
