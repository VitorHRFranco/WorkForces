import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { parsePrUrl, type CiEnd, type GhState, type LocalPullRequest, type PrActionResult, type PrCi } from "@workforces/protocol";

/** O PR como o `gh` o dá. `end`: null com algum teste ainda rodando (mesmo que outro já tenha falhado) ou sem CI. */
export interface ReadPullRequest extends LocalPullRequest {
  end: CiEnd | null;
}

/** O PR do ramo; "none": não há PR aberto; "error": não deu para saber (sem `gh`, sem conta, sem rede…). */
export type PrRead = ReadPullRequest | "none" | "error";

const READ_TIMEOUT_MS = 20_000;
const ACTION_TIMEOUT_MS = 60_000;
const STATE_TIMEOUT_MS = 5_000;
/** Sem rede, o `gh` também chama o login de inválido: só vale o "não há conta" dele, ou a recusa do próprio GitHub. */
const NO_LOGIN = /not logged in|not found among authenticated|status code: 401|HTTP 401/i;
const DETAIL_MAX = 300;
const TITLE_MAX = 200;

function runnable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    if (process.platform !== "win32") accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Um programa da pessoa, pelo caminho inteiro. Só vale pasta absoluta do PATH: pelo nome, o Windows procuraria antes na
 * pasta em que ele roda, que é a do projeto, e abriria um `gh.exe` posto lá.
 */
export function findProgram(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform, isFile: (path: string) => boolean = runnable): string | null {
  const windows = platform === "win32";
  const { isAbsolute, join } = windows ? win32 : posix;
  const key = Object.keys(env).find((other) => (windows ? other.toUpperCase() : other) === "PATH");
  const dirs = ((key && env[key]) ?? "").split(windows ? ";" : ":").filter(isAbsolute);
  return dirs.map((dir) => join(dir, windows ? `${name}.exe` : name)).find(isFile) ?? null;
}

export function findGh(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, isFile?: (path: string) => boolean): string | null {
  return findProgram("gh", env, platform, isFile);
}

interface Check {
  __typename?: string;
  name?: string;
  workflowName?: string;
  status?: string;
  conclusion?: string;
  startedAt?: string;
  context?: string;
  state?: string;
}

const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const PENDING = new Set(["PENDING", "EXPECTED", "STALE"]);

function checkCi(check: Check): PrCi {
  if (check.context === undefined && check.status !== "COMPLETED") return "running";
  const result = (check.context === undefined ? check.conclusion : check.state) ?? "";
  return PASSED.has(result) ? "passed" : PENDING.has(result) ? "running" : "failed";
}

/** Um teste refeito vale pelo mais novo. */
function latestChecks(checks: readonly Check[]): Check[] {
  const latest = new Map<string, Check>();
  for (const check of checks) {
    const key = check.context ?? `${check.workflowName ?? ""}/${check.name ?? ""}`;
    const other = latest.get(key);
    if (!other || (check.startedAt ?? "") >= (other.startedAt ?? "")) latest.set(key, check);
  }
  return [...latest.values()];
}

/** O resumo do CI, para a plaquinha: uma falha já aparece com o resto rodando; null sem teste nenhum. */
export function ciOf(checks: readonly Check[]): PrCi | null {
  const results = latestChecks(checks).map(checkCi);
  return (["failed", "running", "passed"] as const).find((ci) => results.includes(ci)) ?? null;
}

/** O resultado do CI, só com todos os testes terminados. */
export function ciEnd(checks: readonly Check[]): CiEnd | null {
  const latest = latestChecks(checks);
  if (latest.length === 0 || latest.some((check) => checkCi(check) === "running")) return null;
  const bad = latest.filter((check) => checkCi(check) === "failed");
  return bad.length === 0 ? "passed" : bad.every((check) => check.conclusion === "CANCELLED") ? "cancelled" : "failed";
}

/** Lê a resposta do `gh pr view --json`. */
export function parsePr(json: string): PrRead {
  try {
    const pr = JSON.parse(json) as Record<string, unknown>;
    if (pr.state !== "OPEN") return "none";
    const { number, url, title, headRefOid, isDraft, statusCheckRollup } = pr;
    if (typeof url !== "string" || parsePrUrl(url)?.number !== number || typeof headRefOid !== "string" || !/^[0-9a-f]{40,64}$/.test(headRefOid)) return "error";
    const checks = Array.isArray(statusCheckRollup) ? (statusCheckRollup as Check[]) : [];
    return { number: number as number, url, title: String(title ?? "").slice(0, TITLE_MAX), head: headRefOid, draft: isDraft === true, ci: ciOf(checks), end: ciEnd(checks) };
  } catch {
    return "error";
  }
}

interface Ran {
  ok: boolean;
  out: string;
  err: string;
}

/** O PR e o CI pelo `gh` da própria pessoa (#120): o login é o dele, e nada de senha ou token passa por aqui. */
export class Gh {
  constructor(private readonly find: () => string | null | Promise<string | null>) {}

  /** Sem certeza (sem rede, por exemplo), "ready": a pessoa não fica travada à toa. */
  async state(): Promise<GhState> {
    const ran = await this.run(["auth", "status", "--hostname", "github.com"], homedir(), STATE_TIMEOUT_MS);
    if (!ran) return "missing";
    return !ran.ok && NO_LOGIN.test(ran.err) ? "noLogin" : "ready";
  }

  /** O PR aberto do ramo em que a pasta está. */
  async read(folder: string): Promise<PrRead> {
    const ran = await this.run(["pr", "view", "--json", "number,url,state,isDraft,title,headRefOid,statusCheckRollup"], folder, READ_TIMEOUT_MS);
    if (ran?.ok) return parsePr(ran.out);
    return ran && /no pull requests found/i.test(ran.err) ? "none" : "error";
  }

  /** Junta com o método que a pessoa usa no repositório, e só se o PR ainda está no commit que ela viu. */
  async merge(url: string, head: string): Promise<PrActionResult> {
    const repo = parsePrUrl(url)?.repo;
    if (!repo) return { ok: false, reason: "failed" };
    const about = await this.act(["repo", "view", repo, "--json", "viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed"]);
    if (!("out" in about)) return about;
    const done = await this.act(["pr", "merge", url, mergeFlag(about.out), "--match-head-commit", head]);
    if (!("out" in done)) return done;
    // Num repositório com fila de merge, o `gh` também sai com 0 sem ter juntado.
    const after = await this.act(["pr", "view", url, "--json", "state"]);
    return { ok: true, outcome: "out" in after && /"MERGED"/.test(after.out) ? "merged" : "queued" };
  }

  async approve(url: string): Promise<PrActionResult> {
    if (!parsePrUrl(url)) return { ok: false, reason: "failed" };
    const done = await this.act(["pr", "review", url, "--approve"]);
    return "out" in done ? { ok: true, outcome: "approved" } : done;
  }

  private async act(args: string[]): Promise<Ran | Extract<PrActionResult, { ok: false }>> {
    const ran = await this.run(args, homedir(), ACTION_TIMEOUT_MS);
    if (!ran) return { ok: false, reason: "noGh" };
    if (ran.ok) return ran;
    const detail = ran.err.trim().slice(0, DETAIL_MAX);
    return { ok: false, reason: "failed", ...(detail ? { detail } : {}) };
  }

  /** null: não há `gh` neste computador. */
  private async run(args: string[], cwd: string, timeout: number): Promise<Ran | null> {
    const file = await this.find();
    if (file === null) return null;
    const { GH_REPO: _repo, ...env } = process.env; // a pasta diz o repositório
    return new Promise((resolve) => {
      execFile(
        file,
        args,
        { cwd, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: { ...env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" } },
        (error, out, err) => resolve({ ok: error === null, out, err }),
      );
    });
  }
}

/** O método padrão da pessoa no repositório ou, se ele está desligado lá, o primeiro ligado. */
export function mergeFlag(json: string): "--merge" | "--squash" | "--rebase" {
  const about = JSON.parse(json) as Record<string, unknown>;
  const allowed = [
    ["MERGE", "--merge", about.mergeCommitAllowed],
    ["SQUASH", "--squash", about.squashMergeAllowed],
    ["REBASE", "--rebase", about.rebaseMergeAllowed],
  ].filter(([, , on]) => on === true) as [string, "--merge" | "--squash" | "--rebase", true][];
  return (allowed.find(([name]) => name === about.viewerDefaultMergeMethod) ?? allowed[0])?.[1] ?? "--merge";
}
