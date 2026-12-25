import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Gh, ciEnd, ciOf, findGh, mergeFlag, parsePr } from "../src/agents/gh.js";

const HEAD = "a".repeat(40);
const URL = "https://github.com/ana/loja/pull/12";
const run = (name: string, conclusion: string, extra = {}) => ({ __typename: "CheckRun", name, workflowName: "CI", status: conclusion ? "COMPLETED" : "IN_PROGRESS", conclusion, startedAt: "2026-12-25T10:00:00Z", ...extra });
const open = { number: 12, url: URL, state: "OPEN", isDraft: false, title: "Vitrine", headRefOid: HEAD, statusCheckRollup: [run("testes", "SUCCESS")] };

describe("achar o gh (#120)", () => {
  it("só em pasta absoluta do PATH: nunca na do projeto", () => {
    const seen: string[] = [];
    const look = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform, there: string) => findGh(env, platform, (path) => (seen.push(path), path === there));
    expect(look({ Path: ".;bin;C:\\Windows;C:\\gh" }, "win32", "C:\\gh\\gh.exe")).toBe("C:\\gh\\gh.exe");
    expect(seen).toEqual(["C:\\Windows\\gh.exe", "C:\\gh\\gh.exe"]);
    expect(look({ PATH: ":.:/usr/bin" }, "linux", "/usr/bin/gh")).toBe("/usr/bin/gh");
    expect(look({}, "linux", "/usr/bin/gh")).toBeNull();
  });

  it("sem ele, o estado é \"missing\"", async () => {
    expect(await new Gh(() => null).state()).toBe("missing");
  });
});

describe("o CI do PR (#120)", () => {
  it("uma falha vale mais que tudo; senão, o que ainda roda; sem teste, nada", () => {
    expect(ciOf([])).toBeNull();
    expect(ciOf([run("a", "SUCCESS"), run("b", "SKIPPED"), run("c", "NEUTRAL")])).toBe("passed");
    expect(ciOf([run("a", "SUCCESS"), run("b", "")])).toBe("running");
    expect(ciOf([run("a", ""), run("b", "TIMED_OUT")])).toBe("failed");
    expect(ciOf([{ context: "deploy", state: "PENDING" }])).toBe("running");
    expect(ciOf([{ context: "deploy", state: "ERROR" }])).toBe("failed");
    expect(ciOf([{ context: "deploy", state: "SUCCESS" }])).toBe("passed");
  });

  it("só acaba com todos os testes terminados, mesmo que um já tenha falhado", () => {
    expect(ciEnd([])).toBeNull();
    expect(ciEnd([run("a", "FAILURE"), run("b", "")])).toBeNull();
    expect(ciEnd([run("a", "FAILURE"), run("b", "SUCCESS"), run("c", "CANCELLED")])).toBe("failed");
    expect(ciEnd([run("a", "SUCCESS"), run("b", "CANCELLED")])).toBe("cancelled");
    expect(ciEnd([run("a", "SUCCESS"), run("b", "SKIPPED"), { context: "deploy", state: "SUCCESS" }])).toBe("passed");
  });

  it("um teste refeito vale pelo mais novo, em qualquer ordem", () => {
    const old = run("testes", "FAILURE");
    const again = run("testes", "SUCCESS", { startedAt: "2026-12-25T11:00:00Z" });
    expect([ciOf([old, again]), ciOf([again, old])]).toEqual(["passed", "passed"]);
    expect(ciOf([old, { ...again, workflowName: "Outro" }])).toBe("failed");
  });
});

describe("a resposta do gh (#120)", () => {
  it("só um PR aberto do GitHub conta", () => {
    expect(parsePr(JSON.stringify(open))).toEqual({ number: 12, url: URL, title: "Vitrine", head: HEAD, draft: false, ci: "passed", end: "passed" });
    expect(parsePr(JSON.stringify({ ...open, state: "MERGED" }))).toBe("none");
    expect(parsePr(JSON.stringify({ ...open, url: "https://mal.com/ana/loja/pull/12" }))).toBe("error");
    expect(parsePr(JSON.stringify({ ...open, headRefOid: "--admin" }))).toBe("error");
    expect(parsePr("ops")).toBe("error");
  });

  it("junta com o método da pessoa ou, desligado no repositório, com um ligado", () => {
    const about = { viewerDefaultMergeMethod: "SQUASH", mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true };
    expect(mergeFlag(JSON.stringify(about))).toBe("--squash");
    expect(mergeFlag(JSON.stringify({ ...about, squashMergeAllowed: false }))).toBe("--merge");
  });
});

// O `gh` de mentira é um script: no Windows, o app só abre um gh.exe.
describe.skipIf(process.platform === "win32")("rodar o gh (#120)", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "wf-gh-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function fake(body: string): Gh {
    const file = join(dir, "gh");
    writeFileSync(file, `#!/bin/sh\necho "$PWD|$GH_PROMPT_DISABLED|$*" >> "${dir}/calls"\n${body}\n`);
    chmodSync(file, 0o755);
    return new Gh(() => file);
  }
  const calls = () => readFileSync(join(dir, "calls"), "utf8").trim().split("\n");

  it("lê na pasta do agente, sem nunca perguntar nada", async () => {
    const gh = fake(`echo '${JSON.stringify(open)}'`);
    expect(await gh.read(dir)).toMatchObject({ number: 12, ci: "passed" });
    expect(calls()[0]).toMatch(new RegExp(`${dir.split("/").at(-1)}\\|1\\|pr view --json `));
  });

  it("sem PR é sem PR; sem login, sem pasta ou sem gh, não dá para saber", async () => {
    expect(await fake(`echo 'no pull requests found for branch "x"' >&2; exit 1`).read(dir)).toBe("none");
    expect(await fake("echo 'gh auth login' >&2; exit 4").read(dir)).toBe("error");
    expect(await fake("exit 0").read(join(dir, "sumiu"))).toBe("error");
    expect(await new Gh(() => null).read(dir)).toBe("error");
  });

  it("sem conta, ou com uma que o GitHub recusa, é \"noLogin\"; sem rede não dá para saber, e não trava", async () => {
    const answer = (text: string) => fake(`echo '${text}' >&2; exit 1`).state();
    expect(await answer("You are not logged into any GitHub hosts. To log in, run: gh auth login")).toBe("noLogin");
    expect(await answer("  - The token in keyring is invalid.\n  - Error: non-200 OK status code: 401 Unauthorized")).toBe("noLogin");
    // Sem rede, o `gh` também diz que o login é inválido.
    expect(await answer("  - The token in keyring is invalid.\n  - Error: Get \"https://api.github.com/\": dial tcp: no such host")).toBe("ready");
    expect(await fake("exit 0").state()).toBe("ready");
    expect(calls()[0]).toMatch(/\|auth status --hostname github\.com$/);
  });

  it("junta só o commit visto, sem apagar o ramo nem passar por cima das regras, e confere se juntou", async () => {
    const about = JSON.stringify({ viewerDefaultMergeMethod: "SQUASH", squashMergeAllowed: true });
    const gh = (state: string) => fake(`case "$1 $2" in "repo view") echo '${about}';; "pr view") echo '{"state":"${state}"}';; esac`);
    expect(await gh("MERGED").merge(URL, HEAD)).toEqual({ ok: true, outcome: "merged" });
    expect(calls()[1]).toContain(`|pr merge ${URL} --squash --match-head-commit ${HEAD}`);
    expect(calls().join()).not.toMatch(/--admin|--delete-branch|--auto/);
    expect(await gh("OPEN").merge(URL, HEAD)).toEqual({ ok: true, outcome: "queued" });
  });

  it("a recusa do GitHub chega com o motivo", async () => {
    expect(await fake("echo 'Can not approve your own pull request' >&2; exit 1").approve(URL)).toEqual({ ok: false, reason: "failed", detail: "Can not approve your own pull request" });
    expect(await new Gh(() => null).approve(URL)).toEqual({ ok: false, reason: "noGh" });
    expect(await fake("").approve(URL)).toEqual({ ok: true, outcome: "approved" });
    expect(await fake("").approve("--help")).toMatchObject({ ok: false });
  });
});
