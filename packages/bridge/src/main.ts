import { LIMITS } from "@workforces/protocol";
import { z } from "zod";
import { LocalChannel, channelPath, isChannelId } from "./channel/index.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Attention } from "./claude/attention.js";
import { HOOK_ENV, hookSettings, hookSocketPath, runHookCommand, startHookListener } from "./claude/hooks.js";
import { resolveClaude } from "./claude/resolve.js";
import { runDirect, shouldUsePty, startPty, type WrapperIO } from "./claude/wrapper.js";
import { configDir } from "./config.js";
import { withSessionGuard } from "./guard.js";
import { fileLogger } from "./log.js";
import { compileExtraPatterns } from "./masking/mask.js";
import { BUILTIN_PATTERNS } from "./masking/patterns.js";
import { AgentConnection, ServerUrlError, bridgeSocketUrl } from "./net/agent-connection.js";
import { RemoteShare } from "./share.js";

const USAGE = `usage: workforces claude --agent-id <uuid> --channel <id> [claude args…]

Internal command: the WorkForces app runs it when calling an agent.
The office address and the bridge token come through the local channel, never on the command line.
To open an agent, use "Call agent" in the app.
`;

const NEEDS_APP = 'workforces: open the agent from the WorkForces app ("Call agent")\n';

export interface MainContext {
  argv: string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
  io: WrapperIO;
  platform: NodeJS.Platform;
  /** O Node e o cli.js desta ponte: os hooks do Claude chamam `node cli.js hook <evento>` (#72). */
  self?: { node: string; cli: string };
}

export async function main(ctx: MainContext): Promise<number> {
  const [command, ...rest] = ctx.argv;
  if (command === "claude") return runClaudeCommand(rest, ctx);
  // Chamado pelos hooks do Claude (#72): sempre 0 e calado, com ou sem a ponte do outro lado.
  if (command === "hook") {
    await runHookCommand(rest[0] ?? "", ctx.env);
    return 0;
  }
  if (command === undefined || command === "--help" || command === "-h") {
    ctx.io.stdout.write(USAGE);
    return 0;
  }
  ctx.io.stderr.write(`workforces: unknown command: ${command}\n${USAGE}`);
  return 2;
}

interface ClaudeArgs {
  agentId: string;
  channel: string;
  /** O resto vai para o Claude. */
  claudeArgs: string[];
}

/** `--agent-id <uuid> --channel <id>` no começo, em qualquer ordem; null se faltar, repetir ou for inválido. */
function parseClaudeArgs(args: string[]): ClaudeArgs | null {
  const found = new Map<string, string>();
  let i = 0;
  while (args[i] === "--agent-id" || args[i] === "--channel") {
    const flag = args[i]!;
    const value = args[i + 1];
    if (value === undefined || found.has(flag)) return null;
    found.set(flag, value);
    i += 2;
  }
  const agentId = found.get("--agent-id");
  const channel = found.get("--channel");
  if (!agentId || !z.uuid().safeParse(agentId).success || !channel || !isChannelId(channel)) return null;
  return { agentId, channel, claudeArgs: args.slice(i) };
}

async function runClaudeCommand(args: string[], ctx: MainContext): Promise<number> {
  const parsed = parseClaudeArgs(args);
  if (!parsed) {
    ctx.io.stderr.write(NEEDS_APP);
    return 2;
  }
  const { agentId } = parsed;
  const log = fileLogger(configDir(ctx.env));

  if (!shouldUsePty(ctx.io)) {
    const direct = resolveClaude(parsed.claudeArgs, { env: ctx.env, platform: ctx.platform });
    if (!direct) {
      ctx.io.stderr.write("workforces: couldn't find `claude` on the PATH\n");
      return 127;
    }
    return runDirect(direct, ctx.cwd, ctx.env);
  }

  // O aviso de terminou / esperando (#72): os hooks do Claude falam com a ponte por um canal só desta sessão.
  let channel: LocalChannel | null = null;
  const attention = new Attention((kind) => channel?.send({ type: "attention", kind }));
  const hooks = await setUpHooks(parsed.claudeArgs, ctx, (kind, startedAt) => attention.hook(kind, startedAt), log);
  const env = hooks ? { ...ctx.env, [HOOK_ENV]: hooks.listener.path } : ctx.env;
  const resolved = resolveClaude(hooks ? [...parsed.claudeArgs, "--settings", hooks.settingsFile] : parsed.claudeArgs, { env: ctx.env, platform: ctx.platform });
  if (!resolved) {
    hooks?.close();
    ctx.io.stderr.write("workforces: couldn't find `claude` on the PATH\n");
    return 127;
  }

  // Durante a sessão, a ponte não escreve no terminal: os avisos vão para o log e aparecem depois que o Claude sai.
  const warnings: string[] = [];
  const warn = (message: string) => {
    warnings.push(message);
    log(message);
  };
  const state = { fatal: null as string | null };

  const runSession = () => withSessionGuard(log, async () => {
    // Só os padrões embutidos até o app mandar os extras no `start`.
    const session = startPty({
      command: resolved,
      cwd: ctx.cwd,
      env,
      io: ctx.io,
      agentId,
      patterns: BUILTIN_PATTERNS,
      local: (message) => {
        if (message.type === "status") attention.status(message.state);
        return channel?.send(message) ?? false;
      },
      log,
      onOwnerInput: () => attention.ownerInput(),
    });

    let label: string | null = null;
    let office: string | null = null;
    let connection: AgentConnection | null = null;
    // Quem o dono deixou digitar (#73): começa sem ninguém e confere cada remoteInput na hora de escrever.
    const share = new RemoteShare({
      label: () => label,
      write: (data) => {
        attention.ownerInput();
        session.input(data);
      },
      send: (message) => connection?.send(message) ?? false,
      log,
      onChange: () => channel?.send({ type: "info", ...info() }),
    });
    // O que o app vê deste agente; vai de novo a cada mudança da trava (#73).
    const info = () => {
      const size = session.size();
      return {
        agentId,
        label,
        office,
        cols: Math.max(1, Math.min(size.cols, LIMITS.maxCols)),
        rows: Math.max(1, Math.min(size.rows, LIMITS.maxRows)),
        state: session.state(),
        attention: attention.kind,
        canShare: true,
        sharedWith: share.current,
      };
    };
    const candidate = new LocalChannel(
      channelPath(parsed.channel),
      {
        // As credenciais do escritório só chegam por aqui (nunca pela linha de comando nem por arquivo).
        onStart: (start) => {
          label = start.label;
          office = start.server;
          // Os padrões extras valem para a tela local mesmo sem escritório (endereço inválido): entram antes de tudo.
          session.addPatterns(compileExtraPatterns(start.secretPatterns, warn));
          let url: string;
          try {
            url = bridgeSocketUrl(start.server);
          } catch (err) {
            if (!(err instanceof ServerUrlError)) throw err;
            warn(`${err.message}; running without mirroring`);
            return;
          }
          session.connect((size, events) => {
            const current = new AgentConnection({
              url,
              token: start.token,
              anchor: start.anchor ?? null,
              hello: { agentId, label: start.label, ...size },
              log,
              handlers: {
                ...events,
                onOpen: () => {
                  // Conexão nova: o servidor começou sem ninguém liberado, e a ponte também.
                  share.reset();
                  events.onOpen();
                },
                onRemoteInput: (userId, data) => share.remoteInput(userId, data),
                onShareRevoked: () => share.revoked(),
                onFatal: (message) => {
                  state.fatal = message;
                  log(message);
                },
              },
            });
            connection = current;
            current.start();
            return current;
          }, []);
        },
        onSeen: () => attention.seen(),
        onInput: (data, paste) => {
          attention.ownerInput();
          session.input(data, paste);
        },
        onWatch: (on) => session.watchLocal(on),
        onShare: (userId, name) => share.local(userId, name),
        info,
      },
      log,
    );
    try {
      await candidate.listen();
      channel = candidate;
    } catch (err) {
      warn(`couldn't open the channel with the app (${err instanceof Error ? err.message : String(err)}); running without mirroring`);
    }

    try {
      return await session.exit;
    } finally {
      await channel?.close();
    }
  });
  // Os hooks saem com a sessão, também se o Claude nem chegar a abrir (o arquivo e o socket não sobram).
  let code: number;
  try {
    code = await runSession();
  } finally {
    hooks?.close();
  }
  // No Windows o ConPTY limpa a tela ao iniciar: os avisos só aparecem ao sair.
  for (const warning of warnings) ctx.io.stderr.write(`workforces: ${warning}\n`);
  if (state.fatal) ctx.io.stderr.write(`workforces: ${state.fatal}\n`);
  return code;
}

/** Quem passa o próprio `--settings` ao Claude fica sem os avisos: o nosso não deve competir com o dele. */
function hasOwnSettings(args: readonly string[]): boolean {
  return args.some((arg) => arg === "--settings" || arg.startsWith("--settings="));
}

/**
 * Prepara os hooks do aviso (#72): o canal que os escuta e o arquivo do `--settings`. Qualquer falha só deixa a sessão
 * sem avisos, nunca sem o Claude.
 */
async function setUpHooks(
  claudeArgs: readonly string[],
  ctx: MainContext,
  onEvent: (kind: "done" | "waiting", startedAt?: number) => void,
  log: (message: string) => void,
): Promise<{ listener: { path: string }; settingsFile: string; close(): void } | null> {
  if (hasOwnSettings(claudeArgs)) return null;
  const self = ctx.self ?? { node: process.execPath, cli: process.argv[1] ?? "" };
  if (!self.cli) return null;
  let dir: string | null = null;
  try {
    const listener = await startHookListener(hookSocketPath(undefined, ctx.platform), onEvent);
    dir = mkdtempSync(join(tmpdir(), "workforces-hooks-"));
    const settingsFile = join(dir, "settings.json");
    writeFileSync(settingsFile, hookSettings(self.node, self.cli, ctx.platform), { mode: 0o600 });
    const owned = dir;
    return {
      listener,
      settingsFile,
      close: () => {
        listener.close();
        rmSync(owned, { recursive: true, force: true });
      },
    };
  } catch (err) {
    if (dir) rmSync(dir, { recursive: true, force: true });
    log(`couldn't set up the agent alerts (${err instanceof Error ? err.message : String(err)}); running without them`);
    return null;
  }
}
