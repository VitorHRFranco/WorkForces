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
/** O aviso de cada agente como o app o guarda (o que a página relê ao abrir). */
const appAttention = (page: Page) =>
  page.evaluate(async () => {
    const bridge = (window as unknown as { workforces: { agents: { list(): Promise<{ attention?: string | null }[]> } } }).workforces;
    return (await bridge.agents.list()).map((agent) => agent.attention ?? null);
  });
const notifications = (app: ElectronApplication) =>
  app.evaluate(() => ((globalThis as unknown as { __wfNotifications?: { title: string }[] }).__wfNotifications ?? []).map((n) => n.title));

/** Digita "avisar" no agente pelo painel e fecha o painel: o agente de brinquedo roda o hook de Stop de verdade da ponte. */
async function finishTurn(page: Page, line = "avisar") {
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await page.keyboard.type(line);
  await page.keyboard.press("Enter");
  await expect(panel).toContainText(`recebi: ${line}`);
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
  // Visto vale no app também: reabrir a página não traz o "!" de volta.
  await expect.poll(() => appAttention(page)).toEqual([null]);
});

test("com \"Avisos dos agentes\" desligado em Esc → Configurações, nem \"!\" nem notificação (#72)", async () => {
  const bia = await office.account("bia");
  const page = await office.login(bia, undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const app = office.appFor(page);
  await page.keyboard.press("Escape");
  const pause = page.getByRole("dialog", { name: "Pausa" });
  await expect(pause).toBeVisible();
  await pause.getByRole("button", { name: "Configurações" }).click();
  const settings = page.getByRole("dialog", { name: "Configurações" });
  const option = settings.getByRole("checkbox", { name: /Avisos dos agentes/ });
  await expect(option).toBeChecked();
  await option.uncheck();
  await settings.getByRole("button", { name: "Voltar" }).click();
  await pause.getByRole("button", { name: "Continuar" }).click();
  await expect(pause).toHaveCount(0);

  await office.startAgent(bia);
  await finishTurn(page);
  // O aviso chegou ao app (o hook rodou), e mesmo assim nada aparece.
  await expect.poll(() => appAttention(page), { timeout: 15_000 }).toEqual(["done"]);
  await page.waitForTimeout(500);
  expect(await notifications(app)).toEqual([]);
  expect(await alerts(page)).toEqual([]);
});

for (const ai of ["codex", "gemini"] as const) {
  test(`${ai}: os outros veem qual IA é, e terminar a vez avisa o dono (#9)`, async () => {
    const owner = await office.account(`dono-${ai}`);
    const other = await office.account(`colega-${ai}`);
    const page = await office.login(owner);
    const otherPage = await office.login(other);
    await office.startAgent(owner, undefined, { ai });
    const aisSeen = () => otherPage.evaluate((name) => (window as unknown as { __workforces: { robotAisOf(name: string): string[] } }).__workforces.robotAisOf(name), owner.name);
    await expect.poll(aisSeen, { timeout: 15_000 }).toEqual([ai]);
    await finishTurn(page);
    await expect.poll(() => alerts(page), { timeout: 15_000 }).toHaveLength(1);
    expect(await alerts(otherPage)).toEqual([]);
  });
}

test("o agente pede permissão: o app diz \"está esperando você\" por conta própria, e o clique abre o agente (#9)", async () => {
  const caio = await office.account("caio");
  const page = await office.login(caio);
  await office.startAgent(caio, undefined, { ai: "codex" });
  await finishTurn(page, "perguntar");
  const notice = page.getByRole("button", { name: "projeto-caio está esperando você" });
  await expect(notice).toBeVisible({ timeout: 15_000 });
  await notice.click();
  await expect(page.getByRole("region", { name: "Meus agentes" })).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(await alerts(page)).toEqual([]);
});
