import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { AiId, AiQuota, QuotaGroup, QuotaWindow } from "@workforces/protocol";
import { cmdArguments, comspec, resolveProgram } from "../claude/resolve.js";

/** Quanto a leitura da cota (#92) pode levar; depois, o programa é encerrado. */
const READ_TIMEOUT_MS = 15_000;
/** Quanto esperar o programa encerrado sair. */
const EXIT_WAIT_MS = 2_000;
/** Bem acima de qualquer resposta de verdade: um programa que despeja texto sem parar é encerrado. */
const MAX_OUTPUT = 1024 * 1024;

export interface ReadContext {
  env: NodeJS.ProcessEnv;
  cwd: string;
  platform: NodeJS.Platform;
  log?: (message: string) => void;
  timeoutMs?: number;
  /** Desistir da leitura e encerrar o programa. */
  signal?: AbortSignal;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
const percent = (value: number): number => Math.min(100, Math.max(0, value));

/** A resposta de `account/rateLimits/read` do Codex: até duas janelas, com a duração que a conta tiver. */
export function parseCodexQuota(result: unknown, now: number): AiQuota | null {
  const limits = record(record(result).rateLimits);
  const windows: QuotaWindow[] = [];
  for (const name of ["primary", "secondary"]) {
    const { usedPercent, windowDurationMins, resetsAt } = record(limits[name]);
    if (typeof usedPercent !== "number" || typeof windowDurationMins !== "number" || windowDurationMins < 1) continue;
    windows.push({ minutes: Math.round(windowDurationMins), left: percent(100 - usedPercent), resetsAt: typeof resetsAt === "number" && resetsAt > 0 ? Math.round(resetsAt * 1000) : null });
  }
  return windows.length === 0 ? null : { groups: [{ name: null, windows }], readAt: now };
}

const AGY_WINDOWS: Record<string, number> = { "5h": 300, weekly: 10_080 };
const AGY_GROUPS = [
  ["gemini-", "gemini"],
  ["3p-", "third-party"],
] as const;

/** A saída de `agy usage --json`: um grupo para os modelos Gemini e outro para os de fora (Claude e GPT). */
export function parseGeminiQuota(output: unknown, now: number): AiQuota | null {
  const found = record(record(record(output).command).data).groups;
  const groups: QuotaGroup[] = [];
  for (const entry of Array.isArray(found) ? found : []) {
    const buckets = record(entry).buckets;
    const windows: QuotaWindow[] = [];
    let name: QuotaGroup["name"] | undefined;
    for (const bucket of Array.isArray(buckets) ? buckets : []) {
      const { id, window, remaining_fraction: left, reset_time: reset } = record(bucket);
      const minutes = AGY_WINDOWS[String(window)];
      const group = AGY_GROUPS.find(([prefix]) => String(id).startsWith(prefix))?.[1];
      if (minutes === undefined || group === undefined || typeof left !== "number") continue;
      name = group;
      const at = typeof reset === "string" ? Date.parse(reset) : Number.NaN;
      windows.push({ minutes, left: percent(left * 100), resetsAt: at > 0 ? at : null });
    }
    // A janela curta primeiro, como nas outras IAs.
    if (name !== undefined && windows.length > 0) groups.push({ name, windows: windows.sort((a, b) => a.minutes - b.minutes).slice(0, 4) });
  }
  return groups.length === 0 ? null : { groups: groups.slice(0, 4), readAt: now };
}

/** Encerra o programa e os filhos dele (o `.cmd` do npm, por exemplo, é um cmd.exe com o programa dentro). */
function killTree(child: ChildProcessWithoutNullStreams, platform: NodeJS.Platform): void {
  if (child.pid === undefined) return;
  if (platform === "win32") {
    execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // Já saiu.
  }
}

/**
 * Roda o programa da IA sem janela e entrega cada pedaço da saída a `onOutput`, com tudo o que já chegou; o primeiro valor
 * que ele devolver (fora `undefined`) é a resposta, e o programa é encerrado. Saiu, travou ou não abriu: null.
 */
function ask(ai: AiId, args: string[], context: ReadContext, onOutput: (text: string, write: (line: string) => void, ended: boolean) => unknown, first?: string): Promise<unknown> {
  const { env, platform } = context;
  const command = resolveProgram(ai, args, { env, platform });
  if (!command || context.signal?.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const options = { cwd: context.cwd, env, windowsHide: true, detached: platform !== "win32" };
    let child: ChildProcessWithoutNullStreams;
    try {
      child = command.viaCmd ? spawn(comspec(env), [cmdArguments(command)], { ...options, windowsVerbatimArguments: true }) : spawn(command.file, command.args, options);
    } catch {
      return resolve(null);
    }
    let text = "";
    let settled = false;
    const finish = (answer: unknown, exited = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      context.signal?.removeEventListener("abort", abort);
      if (exited) return resolve(answer);
      // A resposta espera o programa sair, para nada ficar rodando; um que não saia não a segura.
      child.once("close", () => resolve(answer));
      setTimeout(() => resolve(answer), EXIT_WAIT_MS).unref();
      killTree(child, platform);
    };
    const timer = setTimeout(() => {
      context.log?.(`reading the ${ai} quota took too long; gave up`);
      finish(null);
    }, context.timeoutMs ?? READ_TIMEOUT_MS);
    const abort = () => finish(null);
    context.signal?.addEventListener("abort", abort);
    const write = (line: string) => child.stdin.write(`${line}\n`);
    child.stdin.on("error", () => {});
    child.stderr.resume();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > MAX_OUTPUT) return finish(null);
      const answer = onOutput(text, write, false);
      if (answer !== undefined) finish(answer);
    });
    child.on("error", () => finish(null, true));
    child.on("close", () => finish(onOutput(text, write, true) ?? null, true));
    if (first === undefined) child.stdin.end();
    else write(first);
  });
}

function readCodex(context: ReadContext): Promise<unknown> {
  const initialize = JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "workforces", title: "WorkForces", version: "1" } } });
  let asked = false;
  return ask(
    "codex",
    ["app-server"],
    context,
    (text, write) => {
      // Uma mensagem por linha; a última pode estar pela metade.
      for (const line of text.split("\n").slice(0, -1)) {
        const message = record(json(line));
        if (message.id === 1 && !asked) {
          asked = true;
          if (message.result === undefined) return null;
          write(JSON.stringify({ method: "initialized" }));
          write(JSON.stringify({ id: 2, method: "account/rateLimits/read" }));
        }
        if (message.id === 2) return message.result ?? null;
      }
      return undefined;
    },
    initialize,
  );
}

/** A cota da IA pelo programa dela (#92), sem gastar cota; null quando não há o que ler. Nunca rejeita. */
export async function readQuota(ai: AiId, context: ReadContext): Promise<AiQuota | null> {
  if (ai === "codex") return parseCodexQuota(await readCodex(context), Date.now());
  if (ai === "gemini") return parseGeminiQuota(await ask(ai, ["usage", "--json"], context, (text, _write, ended) => (ended ? json(text) : undefined)), Date.now());
  return null;
}
