import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { choosing(): boolean; myDeskId(): string | null; deskScreenPoint(id: string): { x: number; y: number } | null } };

/** O que o processo principal manda à página quando o electron-updater baixa uma versão, ou quando o reinício falha. */
const send = (app: ElectronApplication, channel: "app:update" | "app:updateFailed", ...args: string[]) =>
  app.evaluate(({ BrowserWindow }, [name, rest]) => BrowserWindow.getAllWindows()[0]!.webContents.send(name, ...rest), [channel, args] as const);

const banner = (page: Page) => page.locator(".update-banner");
const bottom = async (page: Page, selector: string) => page.locator(selector).evaluate((element) => element.getBoundingClientRect().bottom);

test("a faixa de versão nova aparece em cima de qualquer tela, fecha no X e não cobre o escritório (#102)", async () => {
  const page = await office.login(await office.account("ana"), undefined, undefined, { pickDesk: false });
  const app = office.appFor(page);
  await expect(banner(page)).toHaveCount(0);

  // Dentro do escritório: ocupa o topo e empurra o resto, sem sobra embaixo.
  await send(app, "app:update", "9.9.9");
  await expect(banner(page)).toContainText("O app está desatualizado. A versão 9.9.9 já foi baixada.");
  const height = await page.evaluate(() => window.innerHeight);
  const faixa = await bottom(page, ".update-banner");
  expect(await page.locator(".office").evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(faixa, 0);
  expect(await bottom(page, ".office")).toBeCloseTo(height, 0);
  await page.screenshot({ path: "test-results/faixa-escritorio.png" });

  // O mapa desceu junto: o clique ainda acerta a mesa.
  await expect.poll(() => page.locator("canvas").first().evaluate((canvas) => canvas.getBoundingClientRect().bottom)).toBeLessThanOrEqual(height + 1);
  const point = (await page.evaluate(() => (window as unknown as Hook).__workforces.deskScreenPoint("mesa-3")))!;
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hook).__workforces.myDeskId())).toBe("mesa-3");

  // As janelas abrem embaixo da faixa, que continua à mão.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
  expect(await page.locator(".modal-backdrop").evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(faixa, 0);
  await page.screenshot({ path: "test-results/faixa-pausa.png" });
  await page.keyboard.press("Escape");

  // Fechada, some e devolve o espaço; a mesma versão não volta ao trocar de tela, e outra versão volta.
  await banner(page).getByRole("button", { name: "Fechar" }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await page.locator(".office").evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Sair/ }).first().click();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await send(app, "app:update", "9.9.10");
  await expect(banner(page)).toContainText("9.9.10");
  // A tela inicial, que cabe na janela, não ganha rolagem por causa da faixa.
  const leftover = () => page.evaluate(() => (window.innerWidth === 1060 ? document.documentElement.scrollHeight - window.innerHeight : null));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1060, 800));
  await expect.poll(leftover).toBe(0);
  await page.screenshot({ path: "test-results/faixa-inicial.png" });
});

test("Atualizar trava o botão enquanto reinicia; se falhar, a faixa diz o que fazer (#102)", async () => {
  const { app, page } = await office.launchApp();
  await expect(page.getByRole("heading", { name: "WorkForces" })).toBeVisible();
  await send(app, "app:update", "9.9.9");
  await banner(page).getByRole("button", { name: "Atualizar", exact: true }).click();
  await expect(banner(page).getByRole("button", { name: "Atualizando…" })).toBeDisabled();
  await send(app, "app:updateFailed");
  await expect(banner(page).getByRole("alert")).toHaveText("Não consegui reiniciar para atualizar. Feche o WorkForces pela bandeja e abra de novo.");
  await banner(page).getByRole("button", { name: "Fechar" }).click();
  await expect(banner(page)).toHaveCount(0);
});

test("na primeira vez, a faixa aparece também no Personalizar e continua no topo ao rolar (#102)", async () => {
  const { app, page } = await office.launchApp({ profile: null, size: { width: 800, height: 560 } });
  await expect(page.locator(".customize-first")).toBeVisible();
  await send(app, "app:update", "9.9.9");
  await expect(banner(page)).toBeVisible();
  await page.mouse.move(400, 400);
  await page.evaluate(() => window.scrollTo(0, 300));
  expect(await banner(page).evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
  await page.screenshot({ path: "test-results/faixa-personalizar.png" });
});
