import { expect, test, type Page } from "@playwright/test";
import { startOffice, type Office } from "./support/office.js";

let office: Office;
test.beforeAll(async () => {
  office = await startOffice();
});
test.afterAll(async () => {
  await office?.stop();
});

type Hook = { __workforces: { robotPointsOf(name: string): { label: string; x: number; y: number }[] } };
const robots = (page: Page, name: string) => page.evaluate((owner) => (window as unknown as Hook).__workforces.robotPointsOf(owner), name);
const labels = async (page: Page, name: string) => (await robots(page, name)).map((robot) => robot.label);

test("botão direito no agente: renomear muda para todos, e excluir encerra (#83)", async () => {
  const ana = await office.account("ana");
  const bia = await office.account("bia");
  const page = await office.login(ana);
  const other = await office.login(bia);
  await office.startAgent(ana);
  await expect.poll(() => labels(page, "ana"), { timeout: 15_000 }).toEqual(["projeto-ana"]);
  await expect.poll(() => labels(other, "ana"), { timeout: 15_000 }).toEqual(["projeto-ana"]);

  // No robô de outra pessoa, nada abre.
  const seen = (await robots(other, "ana"))[0]!;
  await other.mouse.click(seen.x, seen.y, { button: "right" });
  await other.waitForTimeout(300);
  await expect(other.getByRole("group", { name: /Opções de/ })).toHaveCount(0);

  // O agente entra em "Meus agentes" quando o app o acha; o menu pergunta na hora.
  const robot = (await robots(page, "ana"))[0]!;
  await page.mouse.click(robot.x, robot.y, { button: "right" });
  const menu = page.getByRole("group", { name: "Opções de projeto-ana" });
  await expect(menu).toBeVisible();
  // O Esc fecha só o menu.
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Pausa" })).toHaveCount(0);

  await page.mouse.click(robot.x, robot.y, { button: "right" });
  await menu.getByRole("button", { name: "Renomear" }).click();
  await menu.getByRole("textbox", { name: "Nome do agente" }).fill("Vitrine da loja");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect.poll(() => labels(page, "ana")).toEqual(["Vitrine da loja"]);
  await expect.poll(() => labels(other, "ana")).toEqual(["Vitrine da loja"]);

  // A aba de "Meus agentes" mostra o nome novo e abre o mesmo menu.
  await page.getByRole("button", { name: "Meus agentes" }).click();
  const tab = page.getByRole("region", { name: "Meus agentes" }).getByRole("button", { name: /^Vitrine da loja,/ });
  await tab.click({ button: "right" });
  const renamed = page.getByRole("group", { name: "Opções de Vitrine da loja" });
  await renamed.getByRole("button", { name: "Excluir agente" }).click();
  await expect(renamed.getByText("Excluir mesmo?")).toBeVisible();
  await renamed.getByRole("button", { name: "Excluir agente" }).click();
  await expect(renamed).toHaveCount(0);
  await expect.poll(() => labels(page, "ana"), { timeout: 15_000 }).toEqual([]);
  await expect.poll(() => labels(other, "ana")).toEqual([]);
  await expect(tab).toHaveCount(0);
});
