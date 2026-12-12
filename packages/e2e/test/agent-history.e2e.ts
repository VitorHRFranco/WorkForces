import { expect, test } from "@playwright/test";
import type { DayHistory } from "@workforces/protocol";
import { startOffice, type Office } from "./support/office.js";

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
