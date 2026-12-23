import { expect, test, type Page } from "@playwright/test";
import { positionOf, startOffice, stays, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

const people = (page: Page) => page.getByRole("dialog", { name: "Quem está aqui" });
const focused = (page: Page) => page.evaluate(() => document.activeElement?.tagName);

test("Tab abre e fecha a lista de quem está online, sem passar entre os botões (#117)", async () => {
  const page = await office.login(await office.account("ana"));
  await page.keyboard.press("Tab");
  await expect(people(page)).toBeVisible();
  expect(await focused(page)).toBe("BODY");

  // Com a lista aberta, o boneco continua andando.
  const before = await positionOf(page, "ana");
  expect(before).not.toBeNull();
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(300);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(600);
  await page.keyboard.up("ArrowRight");
  await expect.poll(() => positionOf(page, "ana")).not.toEqual(before);
  await expect(people(page)).toBeVisible();

  await page.keyboard.press("Shift+Tab");
  await stays(() => people(page).count(), 1, 300);
  await page.keyboard.press("Tab");
  await expect(people(page)).toHaveCount(0);
  expect(await focused(page)).toBe("BODY");

  // Segurar a tecla repete o keydown: só o primeiro vale.
  for (let i = 0; i < 4; i++) await page.keyboard.down("Tab");
  await page.keyboard.up("Tab");
  await stays(() => people(page).count(), 1, 300);

  // Abrir um menu fecha a lista; com a Pausa na frente, o Tab não a abre por trás.
  await page.getByRole("button", { name: "Escritório", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Menu (Esc)", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toBeVisible();
  await page.keyboard.press("Tab");
  await stays(() => page.locator(".people-panel").count(), 0, 300);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pausa" })).toHaveCount(0);

  // Um menu do canto dá lugar à lista.
  await page.getByRole("button", { name: "Escritório", exact: true }).click();
  await expect(page.getByRole("button", { name: "Menu (Esc)", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(people(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Menu (Esc)", exact: true })).toHaveCount(0);
});

test("no chat, o Tab completa a menção; sem menção, mostra quem está online e o texto fica (#117)", async () => {
  await office.login(await office.account("bia"));
  const page = await office.login(await office.account("caio"));
  await page.keyboard.press("Enter");
  const field = page.locator("section.chat input");
  await expect(field).toBeFocused();
  await field.pressSequentially("@bi");
  await page.keyboard.press("Tab");
  await expect(field).toHaveValue(/^@bia\s?$/);
  await expect(people(page)).toHaveCount(0);

  await field.fill("oi");
  await page.keyboard.press("Tab");
  await expect(people(page)).toBeVisible();
  await expect(field).toHaveValue("oi");
  await expect(field).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(people(page)).toHaveCount(0);
});

test("no terminal do agente, o Tab é do agente (#117)", async () => {
  const duda = await office.account("duda");
  const page = await office.login(duda);
  await office.startAgent(duda);
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const panel = page.getByRole("region", { name: "Meus agentes" });
  await panel.locator(".xterm").click();
  await expect.poll(() => focused(page)).toBe("TEXTAREA");
  await page.keyboard.press("Tab");
  await stays(() => people(page).count(), 0, 300);
  expect(await focused(page)).toBe("TEXTAREA");
});
