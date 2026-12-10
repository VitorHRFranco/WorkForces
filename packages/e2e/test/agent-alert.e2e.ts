import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { robotAlerts(): string[] } };
const alerts = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.robotAlerts());
const notifications = (app: ElectronApplication) =>
  app.evaluate(() => ((globalThis as unknown as { __wfNotifications?: { title: string }[] }).__wfNotifications ?? []).map((n) => n.title));

/** Digita "avisar" no agente pelo painel e fecha o painel: o agente de brinquedo roda o hook de Stop de verdade da ponte. */
async function finishTurn(page: Page) {
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await page.keyboard.type("avisar");
  await page.keyboard.press("Enter");
  await expect(panel).toContainText("recebi: avisar");
  await panel.getByRole("button", { name: "Fechar" }).click();
  await expect(panel).toHaveCount(0);
}

test("o agente termina: \"!\" no robô do dono e notificação; clicar nela abre o agente e apaga o aviso (#72)", async () => {
  const ana = await office.account("ana");
  const page = await office.login(ana, undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const app = office.appFor(page);
  await office.startAgent(ana);
  await finishTurn(page);
  await expect.poll(() => notifications(app), { timeout: 15_000 }).toEqual(["projeto-ana terminou"]);
  await expect.poll(() => alerts(page)).toHaveLength(1);

  await app.evaluate(() => (globalThis as unknown as { __wfNotifications: { click(): void }[] }).__wfNotifications[0]!.click());
  await expect(page.getByRole("region", { name: "Meus agentes" })).toBeVisible();
  await expect.poll(() => alerts(page)).toEqual([]);
});

test("com \"Avisos dos agentes\" desligado em Personalizar → Preferências, nem \"!\" nem notificação (#72)", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia, undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const app = office.appFor(page);
  await page.getByRole("button", { name: "Personalizar" }).click();
  const dialog = page.getByRole("dialog", { name: "Personalizar" });
  await dialog.getByRole("button", { name: "Preferências" }).click();
  const option = dialog.getByRole("checkbox", { name: /Avisos dos agentes/ });
  await expect(option).toBeChecked();
  await option.uncheck();
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  await office.startAgent(bia);
  await finishTurn(page);
  await page.waitForTimeout(3_000);
  expect(await notifications(app)).toEqual([]);
  expect(await alerts(page)).toEqual([]);
});
