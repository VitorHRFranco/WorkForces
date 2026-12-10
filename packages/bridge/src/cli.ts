#!/usr/bin/env node
import { fileURLToPath } from "node:url";

// O `hook` roda a cada fim de vez do Claude (#72): só o módulo dele, sem carregar a ponte inteira (PTY, xterm, ws).
if (process.argv[2] === "hook") {
  const { runHookCommand } = await import("./claude/hooks.js");
  await runHookCommand(process.argv[3] ?? "", process.env);
  process.exit(0);
}

const { main } = await import("./main.js");

// process.exit explícito: no Windows o node-pty mantém o processo vivo depois que o filho sai.
main({ argv: process.argv.slice(2), env: process.env, cwd: process.cwd(), io: process, platform: process.platform, self: { node: process.execPath, cli: fileURLToPath(import.meta.url) } }).then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`workforces: unexpected error: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  },
);
