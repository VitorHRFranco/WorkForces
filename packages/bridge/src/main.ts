import { AiId, LIMITS, type AiQuota, type TerminalMouse } from "@workforces/protocol";
import { z } from "zod";
import { LocalChannel, channelPath, isChannelId } from "./channel/index.js";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIS } from "./ai/catalog.js";
import { OscStatus } from "./ai/osc-status.js";
import { Attention } from "./claude/attention.js";
import { HOOK_ENV, hookSettings, hookSocketPath, runHookCommand, selfCommand, startHookListener } from "./claude/hooks.js";
import { resolveProgram } from "./claude/resolve.js";
import { runDirect, shouldUsePty, startPty, type WrapperIO } from "./claude/wrapper.js";
import { configDir } from "./config.js";
import { withSessionGuard } from "./guard.js";
import { fileLogger } from "./log.js";
import { compileExtraPatterns } from "./masking/mask.js";
import { BUILTIN_PATTERNS } from "./masking/patterns.js";
import { AgentConnection, ServerUrlError, bridgeSocketUrl } from "./net/agent-connection.js";
import { findGitBash, parseClaudeQuota, statusLineFor, userStatusLine } from "./quota/claude.js";
import { readQuota } from "./quota/read.js";
import { RemoteShare } from "./share.js";

const USAGE = `usage: workforces claude|codex|gemini --agent-id <uuid> --channel <id> [--resume] [args…]
       workforces which claude|codex|gemini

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
  const ai = AiId.safeParse(command);
  if (ai.success) return runAgentCommand(ai.data, rest, ctx);
  // O app pergunta se a IA está instalada antes de abrir a janela (#9): só o código de saída responde.
  if (command === "which") {
    const asked = AiId.safeParse(rest[0]);
    if (!asked.success) return 2;
    const found = resolveProgram(asked.data, [], { env: ctx.env, platform: ctx.platform });
    return found && existsSync(found.file) ? 0 : 127;
  }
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

interface AgentArgs {
  agentId: string;
  channel: string;
  /** `--resume` logo depois do canal: volta à última conversa da pasta, do jeito de cada IA. */
  resume: boolean;
  /** O resto vai para a IA. */
  programArgs: string[];
}

/** `--agent-id <uuid> --channel <id>` no começo, em qualquer ordem; null se faltar, repetir ou for inválido. */
function parseAgentArgs(args: string[]): AgentArgs | null {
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
  const resume = args[i] === "--resume";
  return { agentId, channel, resume, programArgs: args.slice(resume ? i + 1 : i) };
}

async function runAgentCommand(ai: AiId, args: string[], ctx: MainContext): Promise<number> {
  const spec = AIS[ai];
  const parsed = parseAgentArgs(args);
  if (!parsed) {
    ctx.io.stderr.write(NEEDS_APP);
    return 2;
  }
  const { agentId } = parsed;
  const programArgs = parsed.resume ? [...spec.resumeArgs, ...parsed.programArgs] : parsed.programArgs;
  const sessionEnv = { ...spec.env, ...ctx.env };
  const notFound = `workforces: couldn't find \`${spec.program}\` on the PATH\n`;
  const log = fileLogger(configDir(ctx.env));

  if (!shouldUsePty(ctx.io)) {
    const direct = resolveProgram(ai, programArgs, { env: ctx.env, platform: ctx.platform });
    if (!direct) {
      ctx.io.stderr.write(notFound);
      return 127;
    }
    return runDirect(direct, ctx.cwd, sessionEnv);
  }

  // O aviso de terminou / esperando (#72): os hooks do Claude falam com a ponte por um canal só desta sessão;
  // o Codex e o Antigravity dizem o estado no próprio terminal (#9).
  let channel: LocalChannel | null = null;
  const attention = new Attention((kind) => channel?.send({ type: "attention", kind }));
  // A cota que o Claude contou por último (#92). Sem ela depois de uma vez inteira, a conta não tem cota (chave de API).
  let claudeQuota: AiQuota | null = null;
  /** Encerra uma leitura da cota que ainda esteja em andamento quando o agente fecha. */
  const sessionOver = new AbortController();
  let turnDone = false;
  const hooks = spec.hooks
    ? await setUpHooks(
        programArgs,
        ctx,
        (kind, startedAt) => {
          if (kind === "done") turnDone = true;
          attention.hook(kind, startedAt);
        },
        (json) => {
          // O Claude repete o último número ao redesenhar a linha: igual ao de antes, ele continua com a idade que tinha.
          const next = parseClaudeQuota(json, Date.now());
          if (next && JSON.stringify(next.groups) !== JSON.stringify(claudeQuota?.groups)) claudeQuota = next;
        },
        log,
      )
    : null;
  const env = hooks ? { ...sessionEnv, [HOOK_ENV]: hooks.listener.path } : sessionEnv;
  const resolved = resolveProgram(ai, hooks ? [...programArgs, "--settings", hooks.settingsFile] : programArgs, { env: ctx.env, platform: ctx.platform });
  if (!resolved) {
    hooks?.close();
    ctx.io.stderr.write(notFound);
    return 127;
  }

  // Durante a sessão, a ponte não escreve no terminal: os avisos vão para o log e aparecem depois que a IA sai.
  const warnings: string[] = [];
  const warn = (message: string) => {
    warnings.push(message);
    log(message);
  };
  const state = { fatal: null as string | null, stopped: false };

  const runSession = () => withSessionGuard(log, async () => {
    const oscStatus = spec.hooks
      ? null
      : new OscStatus((state) => {
          attention.report(state);
          session.setBusy(state === "working");
        });
    // Só os padrões embutidos até o app mandar os extras no `start`.
    const session = startPty({
      command: resolved,
      cwd: ctx.cwd,
      env,
      io: ctx.io,
      agentId,
      patterns: BUILTIN_PATTERNS,
      local: (message) => {
        // Nas outras IAs o "trabalhando" delas diz mais do que o movimento da tela.
        if (message.type === "status" && spec.hooks) attention.status(message.state);
        return channel?.send(message) ?? false;
      },
      log,
      onOwnerInput: () => attention.ownerInput(),
      ...(oscStatus ? { onOutput: (data: string) => oscStatus.push(data) } : {}),
    });

    let label: string | null = null;
    let office: string | null = null;
    let connection: AgentConnection | null = null;
    // O mouse do dono e o do colega liberado (#170): o clique que chega ao programa é responder ao agente, como digitar;
    // rolar, ou clicar só para pôr o foco no terminal, não.
    const mouse = (action: TerminalMouse): boolean => {
      const answered = session.mouse(action) && action.kind === "click";
      if (answered) attention.ownerInput();
      return answered;
    };
    // Quem o dono deixou digitar (#73): começa sem ninguém e confere cada remoteInput na hora de escrever.
    const share = new RemoteShare({
      label: () => label,
      write: (data) => {
        attention.ownerInput();
        session.input(data);
      },
      mouse,
      send: (message) => connection?.send(message) ?? false,
      log,
      onChange: (userId) => {
        session.setTypist(userId !== null);
        channel?.send({ type: "info", ...info() });
      },
      onUse: (usedBy) => channel?.send({ type: "info", ...info(), usedBy }),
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
        canMouse: true,
        canManage: true,
        // O Claude conta a cota pela linha de status do nosso --settings; sem ele, não há de onde ler.
        canQuota: !spec.hooks || hooks?.quota === true,
        ai,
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
              hello: { agentId, label: label ?? start.label, ai, ...size },
              log,
              handlers: {
                ...events,
                onOpen: () => {
                  // Conexão nova: o servidor começou sem ninguém liberado, e a ponte também.
                  share.reset();
                  events.onOpen();
                },
                onRemoteInput: (userId, data) => share.remoteInput(userId, data),
                onRemoteMouse: (userId, action) => share.remoteMouse(userId, action),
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
        onMouse: mouse,
        onWatch: (on) => session.watchLocal(on),
        onShare: (userId, name) => share.local(userId, name),
        onRename: (next) => {
          // Antes do `start` não há nome nem escritório para mudar.
          if (label === null) return;
          label = next;
          connection?.rename(next);
        },
        onReadQuota: () => {
          if (spec.hooks) {
            channel?.send({ type: "quota", quota: claudeQuota, pending: claudeQuota === null && !turnDone });
            return;
          }
          void readQuota(ai, { env: sessionEnv, cwd: ctx.cwd, platform: ctx.platform, log, signal: sessionOver.signal }).then((quota) => channel?.send({ type: "quota", quota, pending: false }));
        },
        onStop: () => {
          state.stopped = true;
          session.stop();
        },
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
      sessionOver.abort();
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
  // Encerrado pelo dono no app (#83): sai sem erro, para o terminal fechar a janela em vez de esperar.
  if (state.stopped) return 0;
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
  onQuota: (json: string) => void,
  log: (message: string) => void,
): Promise<{ listener: { path: string }; settingsFile: string; quota: boolean; close(): void } | null> {
  if (hasOwnSettings(claudeArgs)) return null;
  const self = ctx.self ?? { node: process.execPath, cli: process.argv[1] ?? "" };
  if (!self.cli) return null;
  let dir: string | null = null;
  try {
    const listener = await startHookListener(hookSocketPath(undefined, ctx.platform), onEvent, onQuota);
    dir = mkdtempSync(join(tmpdir(), "workforces-hooks-"));
    const settingsFile = join(dir, "settings.json");
    const statusLine = statusLineFor(selfCommand(self.node, self.cli, "statusline", ctx.platform), userStatusLine(ctx.cwd, ctx.env), ctx.platform === "win32" ? findGitBash(ctx.env) : "/bin/sh", ctx.platform);
    writeFileSync(settingsFile, hookSettings(self.node, self.cli, ctx.platform, statusLine), { mode: 0o600 });
    const owned = dir;
    return {
      listener,
      settingsFile,
      quota: statusLine !== null,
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
