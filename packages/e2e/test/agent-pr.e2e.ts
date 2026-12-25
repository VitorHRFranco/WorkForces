import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

// O PR e o CI em cima da mesa (#120), com um `gh` de mentira no PATH: nada aqui fala com o GitHub.
test.skip(process.platform === "win32", "no Windows o app só abre um gh.exe, e o de mentira é um script");

const URL = "https://github.com/ana/loja/pull/12";
let office: Office;
let dir: string;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "wf-e2e-gh-"));
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
  rmSync(dir, { recursive: true, force: true });
});

interface Badge {
  label: string;
  number: number;
  ci: string | null;
  x: number;
  y: number;
}
type Hook = { __workforces: { prBadgesOf(name: string): Badge[]; robotPointsOf(name: string): { x: number; y: number }[]; hoverTip(): string | null } };
const badges = (page: Page, name: string) => page.evaluate((owner) => (window as unknown as Hook).__workforces.prBadgesOf(owner), name);
const states = async (page: Page, name: string) => (await badges(page, name)).map(({ number, ci }) => `#${number} ${ci}`);
const robot = async (page: Page, name: string) => (await page.evaluate((owner) => (window as unknown as Hook).__workforces.robotPointsOf(owner), name))[0]!;

/** Um `gh` por pessoa: responde com o que o teste deixou em `pr.json` e anota o que pediram. */
function fakeGh(name: string) {
  const home = join(dir, name);
  mkdirSync(home);
  const show = (pr: object | null) => writeFileSync(join(home, "pr.json"), pr === null ? "" : JSON.stringify(pr));
  show(null);
  writeFileSync(join(home, "calls"), "");
  writeFileSync(
    join(home, "gh"),
    `#!/bin/sh
cd "${home}"
echo "$*" >> calls
case "$1 $2" in
  "auth status") [ -f logout ] && { echo "You are not logged into any GitHub hosts. To log in, run: gh auth login" >&2; exit 1; }; exit 0 ;;
  "repo view") echo '{"viewerDefaultMergeMethod":"SQUASH","squashMergeAllowed":true}' ;;
  "pr merge") [ -f refuse ] && { echo "Pull request is not mergeable" >&2; exit 1; }; echo '{"state":"MERGED"}' > pr.json ;;
  "pr review") ;;
  *) [ -s pr.json ] && cat pr.json || { echo 'no pull requests found for branch "x"' >&2; exit 1; } ;;
esac
`,
  );
  chmodSync(join(home, "gh"), 0o755);
  return {
    show,
    refuse: (on: boolean) => (on ? writeFileSync(join(home, "refuse"), "") : rmSync(join(home, "refuse"))),
    logout: () => writeFileSync(join(home, "logout"), ""),
    login: () => rmSync(join(home, "logout")),
    calls: () => readFileSync(join(home, "calls"), "utf8").split("\n"),
    env: { PATH: `${home}:${process.env.PATH}`, WF_E2E_PR_MS: "300" },
  };
}
const pr = (check: object, extra = {}) => ({ number: 12, url: URL, state: "OPEN", isDraft: false, title: "Vitrine nova", headRefOid: "a".repeat(40), statusCheckRollup: [{ name: "testes", workflowName: "CI", ...check }], ...extra });
const running = { status: "IN_PROGRESS" };
const failed = { status: "COMPLETED", conclusion: "FAILURE" };
const passed = { status: "COMPLETED", conclusion: "SUCCESS" };

/** Troca o que abre o navegador por uma lista. */
async function openedLinks(page: Page): Promise<() => Promise<string[]>> {
  const app = office.appFor(page);
  await app.evaluate(({ shell }) => {
    const opened: string[] = ((globalThis as unknown as { opened: string[] }).opened = []);
    shell.openExternal = async (url: string) => void opened.push(url);
  });
  return () => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
}

test("o PR e o CI aparecem em cima do robô; o dono abre e junta, e o colega só vê e aprova se o dono deixar (#120)", async () => {
  const gh = fakeGh("ana");
  const theirs = fakeGh("bia");
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const page = await office.login(ana, undefined, gh.env);
  const other = await office.login(bia, undefined, theirs.env);
  await office.startAgent(ana);
  await expect.poll(async () => (await robot(page, "ana")) !== undefined, { timeout: 15_000 }).toBe(true);
  // O app acha o agente pelo registro quando a página pergunta: abrir "Meus agentes" faz isso.
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect.poll(() => gh.calls().filter((call) => call.startsWith("pr view")).length, { timeout: 15_000 }).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Meus agentes" }).click();
  expect(await badges(page, "ana")).toEqual([]);

  gh.show(pr(running));
  await expect.poll(() => states(page, "ana")).toEqual(["#12 running"]);
  gh.show(pr(failed));
  await expect.poll(() => states(page, "ana")).toEqual(["#12 failed"]);

  // A mesa da ana começa debaixo do nome dela, no canto da tela: anda até ela sair de lá.
  await page.keyboard.down("ArrowLeft");
  await expect.poll(async () => (await badges(page, "ana"))[0]!.x).toBeGreaterThan(230);
  await page.keyboard.up("ArrowLeft");
  await page.waitForTimeout(300);

  // Um clique abre no navegador.
  const links = await openedLinks(page);
  let badge = (await badges(page, "ana"))[0]!;
  await page.mouse.move(badge.x, badge.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip())).toBe("PR #12: Vitrine nova\nCI falhou · clique para abrir");
  await page.mouse.click(badge.x, badge.y);
  await expect.poll(links).toEqual([URL]);

  // Ninguém mais vê até o dono deixar; o título nunca sai.
  expect(await badges(other, "ana")).toEqual([]);
  const settings = async () => {
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Configurações" }).click();
    return page.getByRole("checkbox", { name: /Mostrar meus PRs/ });
  };
  const share = await settings();
  await expect(share).toBeEnabled();
  await expect(page.getByRole("button", { name: /^gh / })).toHaveCount(0);
  await expect(share).not.toBeChecked();
  await share.click();
  await expect.poll(() => states(other, "ana")).toEqual(["#12 failed"]);
  expect((await other.evaluate(() => (window as unknown as { __e2eMessages: string[] }).__e2eMessages)).join("")).not.toContain("Vitrine nova");

  // O colega aprova pelo gh dele, depois de confirmar.
  const at = await robot(other, "ana");
  await other.mouse.click(at.x, at.y, { button: "right" });
  const theirMenu = other.getByRole("group", { name: "Opções de projeto-ana" });
  await expect(theirMenu.getByRole("button", { name: "Renomear" })).toHaveCount(0);
  await expect(theirMenu.getByRole("button", { name: /Juntar/ })).toHaveCount(0);
  await theirMenu.getByRole("button", { name: "Aprovar PR #12…" }).click();
  await expect(theirMenu).toContainText("Aprovar o PR #12 de ana/loja?");
  expect(theirs.calls().join()).not.toContain("review");
  await theirMenu.getByRole("button", { name: "Aprovar" }).click();
  await expect(other.getByText("PR #12 aprovado.")).toBeVisible();
  expect(theirs.calls()).toContain(`pr review ${URL} --approve`);

  await share.click();
  await expect.poll(() => badges(other, "ana")).toEqual([]);
  await expect.poll(() => states(page, "ana")).toEqual(["#12 failed"]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(share).toHaveCount(0);

  // Juntar: avisa do CI, mostra a recusa do GitHub e, quando dá certo, a plaquinha some.
  gh.refuse(true);
  const mine = await robot(page, "ana");
  await page.mouse.click(mine.x, mine.y, { button: "right" });
  const menu = page.getByRole("group", { name: "Opções de projeto-ana" });
  // Um clique duplo, ou um Enter a mais, para na pergunta.
  await menu.getByRole("button", { name: "Juntar PR #12…" }).dblclick();
  await expect(menu.getByRole("button", { name: "Cancelar" })).toBeFocused();
  expect(gh.calls().join()).not.toContain("pr merge");
  await expect(menu).toContainText("Juntar o PR #12 de ana/loja?");
  await expect(menu).toContainText("O CI falhou.");
  await menu.getByRole("button", { name: "Juntar", exact: true }).click();
  await expect(menu.getByRole("alert")).toContainText("Pull request is not mergeable");
  gh.refuse(false);
  gh.show(pr(passed));
  await expect.poll(() => states(page, "ana")).toEqual(["#12 passed"]);
  await menu.getByRole("button", { name: "Juntar", exact: true }).click();
  await expect(page.getByText("PR #12 juntado.")).toBeVisible();
  expect(gh.calls()).toContain(`pr merge ${URL} --squash --match-head-commit ${"a".repeat(40)}`);
  await expect.poll(() => badges(page, "ana")).toEqual([]);

  // Um rascunho aparece, mas não dá para juntar.
  gh.show(pr(passed, { isDraft: true }));
  await expect.poll(() => states(page, "ana")).toEqual(["#12 passed"]);
  await page.mouse.click(mine.x, mine.y, { button: "right" });
  await expect(menu.getByRole("button", { name: "Juntar PR #12…" })).toBeDisabled();
  await page.keyboard.press("Escape");

  // Recarregar a página não perde o PR.
  await page.reload();
  await page.waitForFunction(() => "__workforces" in window);
  await expect.poll(() => states(page, "ana"), { timeout: 15_000 }).toEqual(["#12 passed"]);
  badge = (await badges(page, "ana"))[0]!;
  expect(badge.label).toBe("projeto-ana");
});

test("o CI inteiro termina: uma notificação só, e o resultado aparece no app (#120)", async () => {
  type Marks = { __wfNotifications?: { title: string; click(): void }[] };
  const gh = fakeGh("fabi");
  gh.show(pr(running));
  const fabi = await office.account("fabi");
  const page = await office.login(fabi, undefined, { ...gh.env, WF_E2E_NOTIFICATIONS: "1" });
  const app = office.appFor(page);
  const notifications = () => app.evaluate(() => ((globalThis as unknown as Marks).__wfNotifications ?? []).map((one) => one.title));
  await office.startAgent(fabi);
  await expect.poll(async () => (await robot(page, "fabi")) !== undefined, { timeout: 15_000 }).toBe(true);
  await page.getByRole("button", { name: "Meus agentes" }).click();
  await expect.poll(() => states(page, "fabi"), { timeout: 15_000 }).toEqual(["#12 running"]);

  // De longe (#138), o nome do dono da mesa cresce, e a plaquinha sobe para não o cobrir.
  const overDesk = () =>
    page.evaluate(() => {
      const hook = (window as unknown as { __workforces: Hook["__workforces"] & { myDeskId(): string; deskScreenZone(id: string): { y0: number } } }).__workforces;
      return hook.deskScreenZone(hook.myDeskId()).y0 - hook.prBadgesOf("fabi")[0]!.y;
    });
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const near = await overDesk();
  await page.keyboard.press("-");
  // Em 1×, o nome ocupa 24 pixels a partir de 2 acima da mesa, e a plaquinha tem 18 de altura.
  await expect.poll(overDesk).toBeGreaterThanOrEqual(2 + 24 + 9 - 1);
  await page.keyboard.press("0");
  await expect.poll(overDesk).toBeCloseTo(near, 0);

  // Um teste falhou, mas o outro ainda roda.
  const other = { name: "e2e", workflowName: "CI" };
  gh.show(pr(failed, { statusCheckRollup: [{ name: "testes", workflowName: "CI", ...failed }, { ...other, ...running }] }));
  await expect.poll(() => states(page, "fabi")).toEqual(["#12 failed"]);
  await page.waitForTimeout(1_500);
  expect(await notifications()).toEqual([]);
  gh.show(pr(failed, { statusCheckRollup: [{ name: "testes", workflowName: "CI", ...failed }, { ...other, ...passed }] }));
  await expect.poll(notifications).toEqual(["O CI do PR #12 terminou"]);
  await expect(page.getByText("PR #12: o CI falhou")).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(await notifications()).toHaveLength(1);

  // O commit seguinte tem o CI dele. Com o app escondido, o resultado espera a pessoa entrar pela notificação.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
  gh.show(pr(passed, { headRefOid: "b".repeat(40) }));
  await expect.poll(async () => (await notifications()).length).toBe(2);
  await page.waitForTimeout(500);
  await expect(page.getByText("PR #12: o CI passou")).toHaveCount(0);
  await app.evaluate(() => (globalThis as unknown as Required<Marks>).__wfNotifications[1]!.click());
  await expect(page.getByText("PR #12: o CI passou")).toBeVisible();
});

test("sem o gh, a opção de mostrar os PRs fica travada, com o aviso ao lado; o colega vê sem precisar dele (#120)", async () => {
  const empty = join(dir, "sem-gh");
  mkdirSync(empty);
  const gh = fakeGh("caio");
  gh.show(pr(passed));
  const caio = await office.account("caio");
  const owner = await office.login(caio, undefined, gh.env);
  const page = await office.login(await office.account("duda"), undefined, { PATH: empty });
  // A lista de agentes pode chegar depois do aviso do PR, que é mais novo. Aqui ela atrasa sempre.
  await office.appFor(owner).evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => Promise<unknown>> })._invokeHandlers;
    const list = handlers.get("agents:list")!;
    handlers.set("agents:list", async (...args) => {
      const answer = await list(...args);
      await new Promise((resolve) => setTimeout(resolve, 700));
      return answer;
    });
  });
  await office.startAgent(caio);
  await expect.poll(async () => (await robot(owner, "caio")) !== undefined, { timeout: 15_000 }).toBe(true);
  await owner.getByRole("button", { name: "Meus agentes" }).click();
  await expect.poll(() => states(owner, "caio"), { timeout: 15_000 }).toEqual(["#12 passed"]);
  await owner.getByRole("button", { name: "Meus agentes" }).click();
  await owner.keyboard.press("Escape");
  await owner.getByRole("button", { name: "Configurações" }).click();
  await owner.getByRole("checkbox", { name: /Mostrar meus PRs/ }).click();
  await expect.poll(() => states(page, "caio")).toEqual(["#12 passed"]);

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Configurações" }).click();
  await expect(page.getByRole("checkbox", { name: /Mostrar meus PRs/ })).toBeDisabled();
  const help = page.getByRole("button", { name: "gh não instalado" });
  const balloon = help.locator(".pause-gh-balao");
  await expect(balloon).toBeHidden();
  await help.hover();
  await expect(balloon).toBeVisible();
  await expect(balloon).toHaveText("gh não instalado");
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/pr-sem-gh.png" });
  const links = await openedLinks(page);
  await help.click();
  await expect.poll(links).toEqual(["https://cli.github.com/"]);
});

test("com o gh sem login, a opção de mostrar os PRs também fica travada, e o aviso diz isso (#120)", async () => {
  const gh = fakeGh("edu");
  gh.logout();
  const page = await office.login(await office.account("edu"), undefined, gh.env);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Configurações" }).click();
  const help = page.getByRole("button", { name: "gh sem login" });
  await help.hover();
  await expect(help.locator(".pause-gh-balao")).toHaveText("gh sem login");
  await expect(help.locator(".pause-gh-balao")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Mostrar meus PRs/ })).toBeDisabled();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/pr-sem-login.png" });
  const links = await openedLinks(page);
  await help.click();
  await expect.poll(links).toEqual(["https://cli.github.com/manual/gh_auth_login"]);

  // Depois de entrar na conta, basta abrir as Configurações de novo.
  gh.login();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Configurações" }).click();
  await expect(page.getByRole("checkbox", { name: /Mostrar meus PRs/ })).toBeEnabled();
  await expect(help).toHaveCount(0);
});
