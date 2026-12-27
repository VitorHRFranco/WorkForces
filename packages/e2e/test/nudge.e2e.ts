import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Marks = { __wfNotifications?: { title: string; click(): void }[] };
const notifications = (app: ElectronApplication) => app.evaluate(() => ((globalThis as unknown as Marks).__wfNotifications ?? []).map((n) => n.title));
const shown = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible());

type Hook = { __workforces: { personScreenPoint(name: string): { x: number; y: number } | null; hoverTip(): string | null; hoverTipRect(): { x0: number; y0: number; x1: number; y1: number } | null } };
/** A imagem do cursor no mapa, já aceita pelo navegador; null num cursor comum. */
const hand = (page: Page) => page.evaluate(() => /^url\("(data:image\/svg[^"]+)"\) \d+ \d+, pointer$/.exec(getComputedStyle(document.querySelector("canvas")!).cursor)?.[1] ?? null);
const tipRect = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTipRect());
const hoverTip = (page: Page) => page.evaluate(() => (window as unknown as Hook).__workforces.hoverTip());
async function pointAt(page: Page, name: string) {
  const point = (await page.evaluate((who) => (window as unknown as Hook).__workforces.personScreenPoint(who), name))!;
  await page.mouse.move(point.x, point.y);
  return point;
}

async function lineOf(page: Page, name: string) {
  const panel = page.getByRole("dialog", { name: "Quem está aqui" });
  if (!(await panel.isVisible())) await page.locator(".office-online").click();
  await expect(panel).toBeVisible();
  return panel.locator(".person-line", { hasText: name });
}

test("cutucar quem saiu da tela: notificação que traz o app de volta; Ocupado não dá para cutucar (#107)", async () => {
  const anaPage = await office.login(await office.account("ana"));
  const biaPage = await office.login(await office.account("bia"), undefined, { WF_E2E_NOTIFICATIONS: "1" });
  const biaApp = office.appFor(biaPage);
  await office.setWindowShown(biaPage, false);
  const nudge = (await lineOf(anaPage, "bia")).getByRole("button", { name: "Cutucar bia" });
  await expect((await lineOf(anaPage, "bia")).getByText("Ausente")).toHaveCount(1);

  await nudge.click();
  await expect(anaPage.locator(".wf-aviso")).toHaveText("Você cutucou bia");
  await expect.poll(() => notifications(biaApp)).toEqual(["ana cutucou você"]);
  await nudge.click();
  await expect(anaPage.locator(".wf-aviso")).toHaveText("Espere um pouco para cutucar bia de novo.");
  expect(await notifications(biaApp)).toEqual(["ana cutucou você"]);

  await biaApp.evaluate(() => (globalThis as unknown as Required<Marks>).__wfNotifications[0]!.click());
  await expect.poll(() => shown(biaApp)).toBe(true);

  // No mapa (#110): o mouse em ana oferece cutucar, e o clique cutuca.
  const point = await pointAt(biaPage, "ana");
  await expect.poll(() => hoverTip(biaPage)).toBe("Cutucar ana");
  // O cursor vira a mão que cutuca, e o nome anda ao lado dela (#152).
  await expect.poll(() => hand(biaPage)).not.toBeNull();
  const size = await biaPage.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [image.width, image.height];
  }, (await hand(biaPage))!);
  expect(size).toEqual([32, 32]);
  const pokes = new Set<string | null>();
  await expect.poll(async () => pokes.add(await hand(biaPage)).size, { intervals: [40] }).toBe(2);
  const beside = (await tipRect(biaPage))!;
  // Colado na mão, menor que ela e do mesmo tamanho em qualquer zoom.
  expect(beside.x0 - point.x).toBeGreaterThan(27);
  expect(beside.x0 - point.x).toBeLessThan(34);
  expect((beside.y0 + beside.y1) / 2).toBeCloseTo(point.y + 4, -1);
  const width = beside.x1 - beside.x0;
  expect(width).toBeLessThan(100);
  expect(beside.y1 - beside.y0).toBeLessThan(24);
  await biaPage.mouse.move(point.x + 4, point.y + 6);
  await expect.poll(async () => Math.round((await tipRect(biaPage))!.x0 - beside.x0)).toBe(4);
  expect(Math.round((await tipRect(biaPage))!.y0 - beside.y0)).toBe(6);
  await biaPage.mouse.wheel(0, 400);
  await expect.poll(async () => (await tipRect(biaPage)) && Math.abs((await tipRect(biaPage))!.x1 - (await tipRect(biaPage))!.x0 - width) < 1).toBe(true);
  await biaPage.mouse.click(point.x, point.y);
  await expect(biaPage.locator(".wf-aviso")).toHaveText("Você cutucou ana");

  // Ocupada, o botão some para os outros.
  await expect(nudge).toBeVisible();
  await biaPage.getByRole("button", { name: "Escritório", exact: true }).click();
  await biaPage.getByRole("button", { name: "Disponível", exact: true }).click();
  await expect(biaPage.getByRole("dialog", { name: "Você está no modo ocupado" })).toBeVisible();
  await expect(nudge).toHaveCount(0);
  // Nem no mapa.
  await anaPage.locator(".office-online").click();
  await pointAt(anaPage, "bia");
  await anaPage.waitForTimeout(300);
  expect(await hoverTip(anaPage)).toBeNull();
  expect(await hand(anaPage)).toBeNull();
});
