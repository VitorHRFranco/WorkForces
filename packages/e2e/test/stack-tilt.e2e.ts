import { expect, test, type Locator } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

/** O giro do post-it em graus (0 quando reto), lido da matriz de `transform`. */
const tilt = (button: Locator) =>
  button.evaluate((el) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI * 10) / 10;
  });

test("o botão da pilha em uso inclina e sobe; fora de uso volta reto (#81)", async () => {
  const page = await office.login(await office.account("ana"));
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  const agents = page.getByRole("button", { name: "Meus agentes", exact: true });

  await expect.poll(() => tilt(officeButton)).toBe(0);

  // Menu aberto: o post-it gira alguns graus.
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => Math.abs(await tilt(officeButton))).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => Math.abs(await tilt(officeButton))).toBeLessThanOrEqual(5);

  // Fechado: volta reto.
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => tilt(officeButton)).toBe(0);

  // "Meus agentes" aberto também conta como em uso.
  await agents.click();
  await expect(agents).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => Math.abs(await tilt(agents))).toBeGreaterThanOrEqual(2);
});

test("com reduzir movimento, o botão muda sem animação (#81)", async () => {
  const page = await office.login(await office.account("bia"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const officeButton = page.getByRole("button", { name: "Escritório", exact: true });
  await officeButton.click();
  await expect(officeButton).toHaveAttribute("aria-expanded", "true");
  expect(await officeButton.evaluate((el) => getComputedStyle(el).transitionDuration.split(",").every((d) => parseFloat(d) === 0))).toBe(true);
  expect(Math.abs(await tilt(officeButton))).toBeGreaterThanOrEqual(2);
});
