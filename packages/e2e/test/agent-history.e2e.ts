import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator } from "@playwright/test";
import type { DayHistory } from "@workforces/protocol";
import { deskSpot, startOffice, walkTo, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

test("a aba Histórico mostra o apelido, a barra e o total do agente, e o dia anterior vazio (#74)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana);
  await office.startAgent(ana);

  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await expect(panel).toContainText("agente de brinquedo");

  // Digita no agente de brinquedo para produzir saída (estado working) e espera voltar a parado (idle).
  await panel.locator(".xterm").click();
  await page.keyboard.type("oi");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: oi");
  await expect(panel.locator(".panel-status")).toContainText("trabalhando", { timeout: 5_000 });
  await expect(panel.locator(".panel-status")).toContainText("parado", { timeout: 10_000 });

  await panel.getByRole("button", { name: "Histórico" }).click();
  await expect(panel).toContainText("projeto-ana");
  await expect(panel.getByRole("img", { name: /projeto-ana/ })).toBeVisible();
  await expect(panel).toContainText("trabalhando");
  await expect(panel).not.toContainText("0 min trabalhando");

  const workedMs = await page.evaluate(async () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const bridge = (window as unknown as { workforces: { history: { get(day: string): Promise<DayHistory> } } }).workforces;
    const day = await bridge.history.get(today);
    return day.agents.reduce(
      (sum, agent) => sum + agent.intervals.filter((interval) => interval.state === "working").reduce((acc, interval) => acc + (interval.to - interval.from), 0),
      0,
    );
  });
  expect(workedMs).toBeGreaterThan(0);

  // Dia anterior: sem agentes registrados.
  await panel.getByRole("button", { name: "Ontem" }).click();
  await expect(panel).toContainText("Nenhum agente neste dia.");
});

test("o histórico mostra as linhas mudadas e a colega que usou o agente; quem só assiste não aparece (#172)", async () => {
  test.setTimeout(180_000);
  // Um projeto de brinquedo com git, só nesta pasta temporária.
  const root = mkdtempSync(join(tmpdir(), "wf-e2e-historico-"));
  const project = join(root, "projeto-lia");
  mkdirSync(project);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Teste", "-c", "user.email=teste@example.com", "-c", "core.autocrlf=false", ...args], { cwd: project, stdio: "ignore" });
  git("init", "-q");
  writeFileSync(join(project, "vitrine.txt"), "um\ndois\ntrês\n");
  git("add", "-A");
  git("commit", "-q", "-m", "começo");

  // Um escritório próprio: a primeira a entrar fica com a primeira mesa.
  const own = await startOffice();
  try {
    const lia = await own.account("lia");
    const liaPage = await own.login(lia);
    const biaPage = await own.login(await own.account("bia"));
    const carlaPage = await own.login(await own.account("carla"));
    await own.startAgent(lia, undefined, { cwd: project });
    const biaPanel = biaPage.getByRole("region", { name: "Terminal da mesa" });
    for (const page of [biaPage, carlaPage]) {
      await walkTo(page, deskSpot(own.map, "mesa-1"));
      await expect(page.getByRole("region", { name: "Terminal da mesa" })).toContainText("agente de brinquedo");
    }

    await liaPage.getByRole("button", { name: "Meus agentes" }).click();
    const panel = liaPage.getByRole("region", { name: "Meus agentes" });
    const status = panel.locator(".panel-status");
    await expect(status).toContainText("parado", { timeout: 10_000 });
    await panel.locator(".xterm").click();
    await liaPage.keyboard.type("mudar");
    await liaPage.keyboard.press("Enter");
    await expect(panel).toContainText("mudei 2 arquivos", { timeout: 15_000 });
    await expect(status).toContainText("parado", { timeout: 10_000 });

    await panel.getByRole("button", { name: "Permitir uso de IA" }).click();
    await panel.getByRole("button", { name: "bia", exact: true }).click();
    await expect(biaPanel).toContainText("você digita aqui");
    await biaPanel.locator(".xterm").click();
    // Menos de 2 s parado, e o histórico juntaria os dois períodos num só (#74).
    await biaPage.waitForTimeout(3_000);
    await biaPage.keyboard.type("oi");
    await biaPage.keyboard.press("Enter");
    await expect(panel).toContainText("recebi: oi");
    await expect(status).toContainText("parado", { timeout: 10_000 });

    await expectHistory(panel);
    await liaPage.screenshot({ path: test.info().outputPath("historico.png") });

    // Fechar e abrir o app: o agente continua na janela dele, e o histórico no computador.
    const dataDir = own.dataDirFor(liaPage);
    await own.closeApp(own.appFor(liaPage));
    const { page: again } = await own.launchApp({ dataDir });
    await again.getByRole("button", { name: "Meus agentes" }).click();
    await expectHistory(again.getByRole("region", { name: "Meus agentes" }));
  } finally {
    await own.stop();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

/** Um período com +5 −1 e sem ninguém, outro com a Bia e sem número, e nada da Carla. */
async function expectHistory(panel: Locator): Promise<void> {
  await panel.getByRole("button", { name: "Histórico" }).click();
  const card = panel.locator(".history-card", { hasText: "projeto-lia" });
  await expect(card.locator(".history-agent-total")).toContainText("+5 \u22121");
  const worked = card.locator(".history-event.is-worked");
  const changed = worked.filter({ hasText: "+5" });
  await expect(changed).toHaveCount(1);
  await expect(changed.locator(".history-person")).toHaveCount(0);
  const used = worked.filter({ hasText: "bia" });
  await expect(used).toHaveCount(1);
  await expect(used.locator("canvas.person-thumb")).toBeVisible();
  await expect(used.locator(".history-lines")).toHaveCount(0);
  await expect(card).not.toContainText("carla");
}
